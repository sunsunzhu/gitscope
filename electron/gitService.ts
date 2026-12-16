import { spawn } from 'child_process';
import fs from 'fs/promises';
import path from 'path';

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'dist-electron',
  'build',
  'out',
  'target',
  'vendor',
  '.venv',
  'venv',
  '__pycache__',
  '.vs',
  '.vscode',
  '.idea',
  'bin',
  'obj',
  '.next',
  '.nuxt',
  'coverage',
]);

const SAFE_GIT_CONFIG = [
  '-c',
  'core.quotepath=false',
  '-c',
  'color.ui=false',
  '-c',
  'core.fsmonitor=false',
  '-c',
  'protocol.ext.allow=never',
];

const SAFE_GIT_ENV: NodeJS.ProcessEnv = {
  ...process.env,
  LC_ALL: 'C',
  LANG: 'C',
  GIT_TERMINAL_PROMPT: '0',
};

const QUICK_TIMEOUT_MS = 30_000;
const LONG_TIMEOUT_MS = 120_000;
const HOOK_SAFETY_TIMEOUT_MS = 600_000; // 10-minute safety ceiling for hookable write ops
const MAX_GIT_OUTPUT_BYTES = 50 * 1024 * 1024;
const MAX_DIFF_BYTES = 512 * 1024; // 512 KB safeguard
const MAX_BLAME_BYTES = 4 * 1024 * 1024; // 4 MB safeguard for blame stream
const MAX_BLAME_LINES = 5000;
const SCAN_CONCURRENCY = 6;

export const WORKTREE_BLAME_SENTINEL = '::WORKTREE::';

export type InProgressOp = 'merge' | 'cherry-pick' | 'rebase' | 'revert';

export interface ExecGitResult {
  stdout: string;
  stderr: string;
}

export interface RunGitOptions {
  timeoutMs?: number;
  extraEnv?: NodeJS.ProcessEnv;
}

// Short-lived remote-name cache per repoPath to avoid redundant `git remote` calls
const remoteNamesCache = new Map<string, { names: Set<string>; expiresAt: number }>();
const REMOTE_CACHE_TTL_MS = 15_000;

export function invalidateRepoCache(repoPath: string) {
  remoteNamesCache.delete(path.resolve(repoPath));
}

export async function runGit(
  cwd: string,
  args: string[],
  options?: RunGitOptions
): Promise<ExecGitResult> {
  const timeoutMs = options?.timeoutMs ?? QUICK_TIMEOUT_MS;
  const env = options?.extraEnv ? { ...SAFE_GIT_ENV, ...options.extraEnv } : SAFE_GIT_ENV;

  return new Promise((resolve, reject) => {
    // Always set stdin to 'ignore' so hooks/helpers waiting for stdin get immediate EOF instead of hanging
    const child = spawn('git', [...SAFE_GIT_CONFIG, ...args], {
      cwd,
      windowsHide: true,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let timedOut = false;
    let overflowed = false;

    const timer =
      timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            child.kill();
          }, timeoutMs)
        : null;

    child.stdout.on('data', (chunk: Buffer) => {
      if (overflowed) return;
      stdoutBytes += chunk.length;
      if (stdoutBytes > MAX_GIT_OUTPUT_BYTES) {
        overflowed = true;
        child.kill();
        return;
      }
      stdoutChunks.push(chunk);
    });

    child.stderr.on('data', (chunk: Buffer) => {
      if (stderrBytes < 1024 * 1024) {
        stderrChunks.push(chunk);
        stderrBytes += chunk.length;
      }
    });

    child.on('error', (err) => {
      if (timer) clearTimeout(timer);
      reject(err);
    });

    child.on('close', (code) => {
      if (timer) clearTimeout(timer);
      const stdout = Buffer.concat(stdoutChunks).toString('utf8');
      const stderr = Buffer.concat(stderrChunks).toString('utf8');

      if (timedOut) {
        reject(new Error('Git 命令执行超时，已自动中止（请检查网络、钩子脚本或认证凭据）'));
        return;
      }
      if (overflowed) {
        reject(new Error('Git 命令输出超过 50MB 上限，已中止'));
        return;
      }
      if (code !== 0) {
        const msg = stderr.trim() || stdout.trim() || `Git command exited with code ${code}`;
        reject(new Error(msg));
        return;
      }
      resolve({ stdout, stderr });
    });
  });
}

/**
 * Runs a git command while capping collected stdout to `maxBytes`.
 * Prevents maxBuffer crashes and OOM on huge diffs or huge blame files.
 */
async function runGitCapped(
  cwd: string,
  args: string[],
  maxBytes: number,
  timeoutMs = QUICK_TIMEOUT_MS
): Promise<{ buffer: Buffer; truncated: boolean; stderr: string; exitCode: number | null }> {
  return new Promise((resolve, reject) => {
    const child = spawn('git', [...SAFE_GIT_CONFIG, ...args], {
      cwd,
      windowsHide: true,
      env: SAFE_GIT_ENV,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const chunks: Buffer[] = [];
    let collected = 0;
    let truncated = false;
    let stderr = '';
    let timedOut = false;

    const timer =
      timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            child.kill();
          }, timeoutMs)
        : null;

    child.stdout.on('data', (chunk: Buffer) => {
      if (truncated) return;
      const remaining = maxBytes - collected;
      if (chunk.length <= remaining) {
        chunks.push(chunk);
        collected += chunk.length;
      } else {
        if (remaining > 0) {
          chunks.push(chunk.subarray(0, remaining));
          collected += remaining;
        }
        truncated = true;
        child.kill();
      }
    });

    child.stderr.on('data', (chunk: Buffer) => {
      if (stderr.length < 16_384) {
        stderr += chunk.toString('utf8');
      }
    });

    child.on('error', (err) => {
      if (timer) clearTimeout(timer);
      reject(err);
    });

    child.on('close', (code) => {
      if (timer) clearTimeout(timer);
      if (timedOut) {
        reject(new Error('Git 命令执行超时，已自动中止'));
        return;
      }
      resolve({
        buffer: Buffer.concat(chunks, collected),
        truncated,
        stderr: stderr.trim(),
        exitCode: code,
      });
    });
  });
}

function truncateUtf8OnLineBoundary(buf: Buffer, maxBytes: number, alreadyTruncated: boolean): {
  text: string;
  isTruncated: boolean;
} {
  if (!alreadyTruncated && buf.length <= maxBytes) {
    return { text: buf.toString('utf8'), isTruncated: false };
  }
  const sliced = buf.length > maxBytes ? buf.subarray(0, maxBytes) : buf;
  let text = sliced.toString('utf8');
  const lastNewline = text.lastIndexOf('\n');
  if (lastNewline > 0) {
    text = text.slice(0, lastNewline);
  }
  return { text, isTruncated: true };
}

function hasNullByte(buf: Buffer, inspectBytes = 8192): boolean {
  const len = Math.min(buf.length, inspectBytes);
  for (let i = 0; i < len; i++) {
    if (buf[i] === 0) return true;
  }
  return false;
}

// ============================================================================
// Input Validation & Helpers
// ============================================================================

function assertNotFlag(value: string, label: string): string {
  const trimmed = value.trim();
  if (!trimmed || trimmed.startsWith('-') || trimmed.includes('\0')) {
    throw new Error(`非法的${label}: "${value}"`);
  }
  return trimmed;
}

function assertValidHash(hash: string): string {
  const trimmed = hash.trim();
  if (!/^[0-9a-f]{4,64}$/i.test(trimmed)) {
    throw new Error(`非法的 Commit Hash: "${hash}"`);
  }
  return trimmed;
}

function assertValidStashRef(stashRef: string): string {
  const trimmed = stashRef.trim();
  if (!/^stash@\{\d+\}$/.test(trimmed)) {
    throw new Error(`非法的 Stash 引用: "${stashRef}"`);
  }
  return trimmed;
}

async function assertValidBranchName(repoPath: string, branchName: string): Promise<string> {
  const trimmed = assertNotFlag(branchName, '分支名称');
  try {
    await runGit(repoPath, ['check-ref-format', '--branch', trimmed]);
  } catch {
    throw new Error(`非法的 Git 分支名称: "${branchName}"`);
  }
  return trimmed;
}

async function getRemoteNames(repoPath: string, forceRefresh = false): Promise<Set<string>> {
  const key = path.resolve(repoPath);
  const cached = remoteNamesCache.get(key);
  if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
    return cached.names;
  }

  const names = new Set<string>();
  try {
    const { stdout } = await runGit(repoPath, ['remote']);
    for (const r of stdout.split(/\r?\n/)) {
      if (r.trim()) names.add(r.trim());
    }
  } catch {
    // ignore
  }
  remoteNamesCache.set(key, { names, expiresAt: Date.now() + REMOTE_CACHE_TTL_MS });
  return names;
}

async function assertValidRemote(repoPath: string, remote: string): Promise<string> {
  const trimmed = assertNotFlag(remote, '远程仓库名称');
  const names = await getRemoteNames(repoPath, true);
  if (!names.has(trimmed)) {
    throw new Error(`远程仓库 "${trimmed}" 不存在于当前仓库配置中`);
  }
  return trimmed;
}

async function resolveSafeRepoFilePath(repoPath: string, relFilePath: string): Promise<string> {
  if (!relFilePath || relFilePath.includes('\0')) {
    throw new Error('非法的文件路径');
  }
  const repoRoot = await fs.realpath(path.resolve(repoPath));
  const candidate = path.resolve(repoRoot, relFilePath);

  const isInside = (target: string): boolean => {
    const rootPrefix = repoRoot.endsWith(path.sep) ? repoRoot : repoRoot + path.sep;
    const cmpTarget = process.platform === 'win32' ? target.toLowerCase() : target;
    const cmpRoot = process.platform === 'win32' ? repoRoot.toLowerCase() : repoRoot;
    const cmpPrefix = process.platform === 'win32' ? rootPrefix.toLowerCase() : rootPrefix;
    return cmpTarget === cmpRoot || cmpTarget.startsWith(cmpPrefix);
  };

  if (!isInside(candidate)) {
    throw new Error('拒绝访问仓库目录之外的文件路径');
  }

  // Also resolve parent directory via realpath to block traversal through symlinked/junction directories
  const parentDir = path.dirname(candidate);
  const realParent = await fs.realpath(parentDir);
  if (!isInside(realParent)) {
    throw new Error('拒绝通过符号链接/联接目录访问仓库外部路径');
  }

  return path.join(realParent, path.basename(candidate));
}

async function executeGitAction(
  fn: () => Promise<string | void>
): Promise<{ ok: boolean; message?: string; error?: string }> {
  try {
    const message = await fn();
    return message ? { ok: true, message } : { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || '操作失败' };
  }
}

async function exists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIdx = 0;

  async function runWorker() {
    while (nextIdx < items.length) {
      const idx = nextIdx++;
      results[idx] = await worker(items[idx]);
    }
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, () => runWorker());
  await Promise.all(workers);
  return results;
}

// ============================================================================
// Repository Scanning & Metadata
// ============================================================================

async function getRepoQuickSummary(repoPath: string, rootPath: string) {
  let currentBranch = 'HEAD';
  let isDetached = false;
  let dirtyCount = 0;

  const [branchRes, statusRes] = await Promise.allSettled([
    runGit(repoPath, ['symbolic-ref', '--short', 'HEAD']),
    runGit(repoPath, ['status', '--porcelain=v1', '--untracked-files=normal']),
  ]);

  if (branchRes.status === 'fulfilled' && branchRes.value.stdout.trim()) {
    currentBranch = branchRes.value.stdout.trim();
  } else {
    isDetached = true;
    try {
      const { stdout } = await runGit(repoPath, ['rev-parse', '--short', 'HEAD']);
      currentBranch = stdout.trim() || '(empty)';
    } catch {
      currentBranch = '(empty)';
    }
  }

  if (statusRes.status === 'fulfilled') {
    dirtyCount = statusRes.value.stdout.split(/\r?\n/).filter((l) => l.length > 0).length;
  }

  const relativePath = path.relative(rootPath, repoPath) || '.';
  return {
    name: path.basename(repoPath),
    path: repoPath,
    relativePath,
    currentBranch,
    isDetached,
    dirtyCount,
  };
}

export async function scanDirectory(dirPath: string) {
  const resolved = path.resolve(dirPath);

  // 1. Check if the chosen directory itself is a git repository
  if (await exists(path.join(resolved, '.git'))) {
    const summary = await getRepoQuickSummary(resolved, resolved);
    return {
      rootPath: resolved,
      mode: 'single' as const,
      repos: [summary],
    };
  }

  // 2. Recursively scan subdirectories (max depth 3) for git repositories
  const foundPaths: string[] = [];

  async function walk(currentDir: string, depth: number) {
    if (depth > 3 || foundPaths.length >= 100) return;
    let entries;
    try {
      entries = await fs.readdir(currentDir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (SKIP_DIRS.has(entry.name) || entry.name.startsWith('.')) continue;

      const subPath = path.join(currentDir, entry.name);
      if (await exists(path.join(subPath, '.git'))) {
        foundPaths.push(subPath);
      } else if (depth < 3) {
        await walk(subPath, depth + 1);
      }
    }
  }

  await walk(resolved, 1);

  if (foundPaths.length > 0) {
    foundPaths.sort((a, b) => a.localeCompare(b));
    const repos = await mapWithConcurrency(foundPaths, SCAN_CONCURRENCY, (p) =>
      getRepoQuickSummary(p, resolved)
    );
    return {
      rootPath: resolved,
      mode: repos.length === 1 ? ('single' as const) : ('multi' as const),
      repos,
    };
  }

  // 3. Fallback: check if chosen directory is a subfolder inside an existing git repo
  try {
    const { stdout } = await runGit(resolved, ['rev-parse', '--show-toplevel']);
    const topLevel = path.resolve(stdout.trim());
    if (topLevel && (await exists(path.join(topLevel, '.git')))) {
      const summary = await getRepoQuickSummary(topLevel, topLevel);
      return {
        rootPath: topLevel,
        mode: 'single' as const,
        repos: [summary],
      };
    }
  } catch {
    // Not inside a git repo
  }

  return {
    rootPath: resolved,
    mode: 'empty' as const,
    repos: [],
  };
}

function parseTrackCounts(track: string): { ahead: number; behind: number } {
  let ahead = 0;
  let behind = 0;
  if (!track) return { ahead, behind };
  const aheadMatch = track.match(/ahead\s+(\d+)/);
  const behindMatch = track.match(/behind\s+(\d+)/);
  if (aheadMatch) ahead = parseInt(aheadMatch[1], 10);
  if (behindMatch) behind = parseInt(behindMatch[1], 10);
  return { ahead, behind };
}

async function detectInProgressOp(repoPath: string): Promise<InProgressOp | null> {
  try {
    const { stdout } = await runGit(repoPath, ['rev-parse', '--git-dir']);
    const gitDir = path.resolve(repoPath, stdout.trim());
    const [hasCherryPick, hasMerge, hasRevert, hasRebaseMerge, hasRebaseApply] = await Promise.all([
      exists(path.join(gitDir, 'CHERRY_PICK_HEAD')),
      exists(path.join(gitDir, 'MERGE_HEAD')),
      exists(path.join(gitDir, 'REVERT_HEAD')),
      exists(path.join(gitDir, 'rebase-merge')),
      exists(path.join(gitDir, 'rebase-apply')),
    ]);
    if (hasRebaseMerge || hasRebaseApply) return 'rebase';
    if (hasCherryPick) return 'cherry-pick';
    if (hasMerge) return 'merge';
    if (hasRevert) return 'revert';
  } catch {
    // ignore
  }
  return null;
}

export async function getRepoInfo(repoPath: string) {
  const [
    symRefRes,
    headHashRes,
    localRes,
    remoteRefRes,
    tagsRes,
    remotesRes,
    workingStatus,
    stashes,
    inProgressOp,
  ] = await Promise.all([
    runGit(repoPath, ['symbolic-ref', '--short', 'HEAD']).catch(() => null),
    runGit(repoPath, ['rev-parse', 'HEAD']).catch(() => null),
    runGit(repoPath, [
      'for-each-ref',
      '--sort=-committerdate',
      '--format=%(HEAD)%1f%(refname:short)%1f%(refname)%1f%(objectname)%1f%(upstream:short)%1f%(upstream:track,nobracket)%1f%(committerdate:iso8601)%1f%(subject)',
      'refs/heads',
    ]).catch(() => null),
    runGit(repoPath, [
      'for-each-ref',
      '--sort=-committerdate',
      '--format=%(refname:short)%1f%(refname)%1f%(objectname)%1f%(committerdate:iso8601)%1f%(subject)',
      'refs/remotes',
    ]).catch(() => null),
    runGit(repoPath, [
      'for-each-ref',
      '--sort=-creatordate',
      '--format=%(refname:short)%1f%(objectname)%1f%(*objectname)%1f%(creatordate:iso8601)%1f%(subject)',
      'refs/tags',
    ]).catch(() => null),
    runGit(repoPath, ['remote', '-v']).catch(() => null),
    getWorkingStatus(repoPath).catch(() => ({ staged: [], unstaged: [] })),
    getStashes(repoPath),
    detectInProgressOp(repoPath),
  ]);

  let currentBranch = symRefRes?.stdout.trim() || '';
  const isDetached = !currentBranch;
  const headHash = headHashRes?.stdout.trim() || '';
  if (isDetached) {
    currentBranch = headHash ? headHash.slice(0, 7) : '(no commits)';
  }

  const localBranches: Array<{
    name: string;
    fullName: string;
    hash: string;
    isCurrent: boolean;
    isRemote: boolean;
    upstream?: string;
    ahead: number;
    behind: number;
    lastCommitDate: string;
    lastCommitSubject: string;
  }> = [];

  if (localRes) {
    for (const line of localRes.stdout.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const [headMark, name, fullName, hash, upstream, track, date, subject] = line.split('\x1f');
      const { ahead, behind } = parseTrackCounts(track || '');
      localBranches.push({
        name,
        fullName,
        hash,
        isCurrent: headMark === '*',
        isRemote: false,
        upstream: upstream || undefined,
        ahead,
        behind,
        lastCommitDate: date || '',
        lastCommitSubject: subject || '',
      });
    }
  }

  const remoteBranches: Array<{
    name: string;
    fullName: string;
    hash: string;
    isCurrent: boolean;
    isRemote: boolean;
    remoteName: string;
    ahead: number;
    behind: number;
    lastCommitDate: string;
    lastCommitSubject: string;
  }> = [];

  if (remoteRefRes) {
    for (const line of remoteRefRes.stdout.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const [name, fullName, hash, date, subject] = line.split('\x1f');
      if (!name || name.endsWith('/HEAD') || fullName.endsWith('/HEAD')) continue;
      const slashIdx = name.indexOf('/');
      const remoteName = slashIdx > 0 ? name.slice(0, slashIdx) : 'origin';
      remoteBranches.push({
        name,
        fullName,
        hash,
        isCurrent: false,
        isRemote: true,
        remoteName,
        ahead: 0,
        behind: 0,
        lastCommitDate: date || '',
        lastCommitSubject: subject || '',
      });
    }
  }

  const tags: Array<{
    name: string;
    hash: string;
    commitHash: string;
    date: string;
    subject: string;
  }> = [];

  if (tagsRes) {
    for (const line of tagsRes.stdout.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const [name, objHash, derefHash, date, subject] = line.split('\x1f');
      tags.push({
        name,
        hash: objHash,
        commitHash: derefHash || objHash,
        date: date || '',
        subject: subject || '',
      });
    }
  }

  const remotes: Array<{ name: string; url: string }> = [];
  const remoteNameSet = new Set<string>();
  if (remotesRes) {
    for (const line of remotesRes.stdout.split(/\r?\n/)) {
      const m = line.trim().match(/^(\S+)\s+(\S+)\s+\((push|fetch)\)$/);
      if (m && !remoteNameSet.has(m[1])) {
        remoteNameSet.add(m[1]);
        remotes.push({ name: m[1], url: m[2] });
      }
    }
  }
  remoteNamesCache.set(path.resolve(repoPath), {
    names: remoteNameSet,
    expiresAt: Date.now() + REMOTE_CACHE_TTL_MS,
  });

  return {
    path: repoPath,
    name: path.basename(repoPath),
    currentBranch,
    headHash,
    isDetached,
    localBranches,
    remoteBranches,
    remotes,
    tags,
    stagedCount: workingStatus.staged.length,
    unstagedCount: workingStatus.unstaged.filter((f) => !f.isUntracked).length,
    untrackedCount: workingStatus.unstaged.filter((f) => f.isUntracked).length,
    stashCount: stashes.length,
    inProgressOp,
  };
}

// ============================================================================
// Commits & Diffs
// ============================================================================

function parseDecorations(raw: string, remoteNames: Set<string>) {
  if (!raw || !raw.trim()) return [];
  const refs: Array<{
    name: string;
    type: 'head' | 'local' | 'remote' | 'tag';
    isCurrentHead?: boolean;
  }> = [];
  const parts = raw
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  for (const part of parts) {
    if (part.startsWith('HEAD -> ')) {
      const branchName = part.slice('HEAD -> '.length).trim();
      refs.push({ name: branchName, type: 'local', isCurrentHead: true });
    } else if (part === 'HEAD') {
      refs.push({ name: 'HEAD', type: 'head', isCurrentHead: true });
    } else if (part.startsWith('tag: ')) {
      refs.push({ name: part.slice('tag: '.length).trim(), type: 'tag' });
    } else if (part.includes('/')) {
      const firstSeg = part.split('/')[0];
      if (part.endsWith('/HEAD')) continue;
      if (remoteNames.has(firstSeg)) {
        refs.push({ name: part, type: 'remote' });
      } else {
        refs.push({ name: part, type: 'local' });
      }
    } else {
      refs.push({ name: part, type: 'local' });
    }
  }
  return refs;
}

export async function getCommits(
  repoPath: string,
  options: {
    branch?: string;
    viewAll: boolean;
    searchQuery?: string;
    searchMode?: 'all' | 'message' | 'author' | 'hash' | 'path';
    limit?: number;
    skip?: number;
  }
) {
  const limit = Math.max(1, Math.min(1000, options.limit ?? 200));
  const skip = Math.max(0, options.skip ?? 0);
  const remoteNames = await getRemoteNames(repoPath);

  const format = '%x1e%H%x1f%h%x1f%P%x1f%an%x1f%ae%x1f%aI%x1f%cn%x1f%ce%x1f%cI%x1f%D%x1f%s%x1f%b';
  const query = options.searchQuery?.trim() || '';
  const searchMode = options.searchMode || 'all';

  const baseArgs: string[] = [
    'log',
    '--topo-order',
    `--format=${format}`,
    `--max-count=${limit + 1}`,
    `--skip=${skip}`,
  ];

  // Direct commit lookup by hash prefix
  if (searchMode === 'hash' && query) {
    if (!/^[0-9a-f]{4,64}$/i.test(query)) {
      return { commits: [], hasMore: false };
    }
    try {
      const { stdout: resolvedHash } = await runGit(repoPath, [
        'rev-parse',
        '--verify',
        '--end-of-options',
        `${query}^{commit}`,
      ]);
      const fullHash = assertValidHash(resolvedHash);
      const res = await runGit(repoPath, [
        'log',
        '-n',
        '1',
        `--format=${format}`,
        '--end-of-options',
        fullHash,
      ]);
      return { commits: parseCommitOutput(res.stdout, remoteNames), hasMore: false };
    } catch {
      return { commits: [], hasMore: false };
    }
  }

  // Smart hash detection for searchMode === 'all'
  if (searchMode === 'all' && query && skip === 0 && /^[0-9a-f]{4,64}$/i.test(query)) {
    try {
      const { stdout: resolvedHash } = await runGit(repoPath, [
        'rev-parse',
        '--verify',
        '--end-of-options',
        `${query}^{commit}`,
      ]);
      const fullHash = assertValidHash(resolvedHash);
      const hashRes = await runGit(repoPath, [
        'log',
        '-n',
        '1',
        `--format=${format}`,
        '--end-of-options',
        fullHash,
      ]);
      const parsedHashCommits = parseCommitOutput(hashRes.stdout, remoteNames);
      if (parsedHashCommits.length > 0) {
        return { commits: parsedHashCommits, hasMore: false };
      }
    } catch {
      // Fall through to message/author search
    }
  }

  const buildLogArgs = (filterArgs: string[], pathFilter?: string): string[] => {
    const args = pathFilter ? ['--literal-pathspecs', ...baseArgs, ...filterArgs] : [...baseArgs, ...filterArgs];
    if (options.viewAll) {
      args.push('--all');
    } else if (options.branch) {
      const safeBranch = assertNotFlag(options.branch, '分支或标签名');
      args.push('--end-of-options', safeBranch);
    } else {
      args.push('HEAD');
    }
    if (pathFilter) {
      args.push('--', pathFilter);
    }
    return args;
  };

  let filterArgs: string[] = [];
  let pathFilter: string | undefined;

  if (query) {
    if (searchMode === 'message' || searchMode === 'all') {
      filterArgs = [`--grep=${query}`, '--regexp-ignore-case', '--fixed-strings'];
    } else if (searchMode === 'author') {
      filterArgs = [`--author=${query}`, '--regexp-ignore-case', '--fixed-strings'];
    } else if (searchMode === 'path') {
      pathFilter = query;
    }
  }

  let stdout = '';
  try {
    const res = await runGit(repoPath, buildLogArgs(filterArgs, pathFilter), {
      timeoutMs: LONG_TIMEOUT_MS,
    });
    stdout = res.stdout;
  } catch (err: any) {
    if (
      err.message?.includes('does not have any commits') ||
      err.message?.includes('bad default revision')
    ) {
      return { commits: [], hasMore: false };
    }
    throw err;
  }

  let commits = parseCommitOutput(stdout, remoteNames);

  // If searchMode === 'all' returned empty with --grep, also try matching --author (with --fixed-strings)
  if (query && searchMode === 'all' && commits.length === 0) {
    try {
      const authorFilter = [`--author=${query}`, '--regexp-ignore-case', '--fixed-strings'];
      const res = await runGit(repoPath, buildLogArgs(authorFilter), {
        timeoutMs: LONG_TIMEOUT_MS,
      });
      commits = parseCommitOutput(res.stdout, remoteNames);
    } catch {
      // ignore
    }
  }

  const hasMore = commits.length > limit;
  if (hasMore) {
    commits = commits.slice(0, limit);
  }

  return { commits, hasMore };
}

function parseCommitOutput(stdout: string, remoteNames: Set<string>) {
  const records = stdout.split('\x1e').filter((r) => r.trim().length > 0);
  const commits = [];

  for (const rec of records) {
    const fields = rec.split('\x1f');
    if (fields.length < 11) continue;
    const [
      hash,
      shortHash,
      parentsRaw,
      authorName,
      authorEmail,
      authorDate,
      committerName,
      committerEmail,
      committerDate,
      refsRaw,
      subject,
      ...bodyParts
    ] = fields;

    commits.push({
      hash: hash.trim(),
      shortHash: shortHash.trim(),
      parents: parentsRaw.trim() ? parentsRaw.trim().split(' ') : [],
      authorName,
      authorEmail,
      authorDate,
      committerName,
      committerEmail,
      committerDate,
      refs: parseDecorations(refsRaw, remoteNames),
      subject: subject || '',
      body: bodyParts.join('\x1f').trim(),
    });
  }

  return commits;
}

function parseDiffTreeOutput(statusOut: string, numstatOut: string) {
  const statusTokens = statusOut.split('\0');
  const fileMap = new Map<
    string,
    {
      path: string;
      oldPath?: string;
      status: any;
      additions: number;
      deletions: number;
      isBinary: boolean;
    }
  >();

  let i = 0;
  while (i < statusTokens.length) {
    const tok = statusTokens[i];
    if (!tok) {
      i++;
      continue;
    }
    const statusCode = tok[0] as any;
    if (statusCode === 'R' || statusCode === 'C') {
      const oldPath = statusTokens[i + 1] || '';
      const newPath = statusTokens[i + 2] || '';
      if (newPath) {
        fileMap.set(newPath, {
          path: newPath,
          oldPath,
          status: statusCode,
          additions: 0,
          deletions: 0,
          isBinary: false,
        });
      }
      i += 3;
    } else {
      const filePath = statusTokens[i + 1] || '';
      if (filePath) {
        fileMap.set(filePath, {
          path: filePath,
          status: statusCode || 'M',
          additions: 0,
          deletions: 0,
          isBinary: false,
        });
      }
      i += 2;
    }
  }

  const numTokens = numstatOut.split('\0');
  let j = 0;
  let totalAdditions = 0;
  let totalDeletions = 0;

  while (j < numTokens.length) {
    const tok = numTokens[j];
    if (!tok) {
      j++;
      continue;
    }
    const tabParts = tok.split('\t');
    if (tabParts.length >= 3) {
      const addStr = tabParts[0];
      const delStr = tabParts[1];
      let targetPath = tabParts[2];

      if (targetPath === '') {
        // Rename format in -z numstat: "add\tdel\t\0oldPath\0newPath\0"
        targetPath = numTokens[j + 2] || '';
        j += 3;
      } else {
        j += 1;
      }

      const isBinary = addStr === '-' && delStr === '-';
      const additions = isBinary ? 0 : parseInt(addStr, 10) || 0;
      const deletions = isBinary ? 0 : parseInt(delStr, 10) || 0;
      totalAdditions += additions;
      totalDeletions += deletions;

      const existing = fileMap.get(targetPath);
      if (existing) {
        existing.additions = additions;
        existing.deletions = deletions;
        existing.isBinary = isBinary;
      } else if (targetPath) {
        fileMap.set(targetPath, {
          path: targetPath,
          status: 'M',
          additions,
          deletions,
          isBinary,
        });
      }
    } else {
      j++;
    }
  }

  return {
    files: Array.from(fileMap.values()),
    totalAdditions,
    totalDeletions,
  };
}

export async function getCommitDetail(repoPath: string, hash: string) {
  const safeHash = assertValidHash(hash);
  const format = '%x1e%H%x1f%h%x1f%P%x1f%an%x1f%ae%x1f%aI%x1f%cn%x1f%ce%x1f%cI%x1f%D%x1f%s%x1f%b';

  const [remoteNames, metaRes, statusRes, numstatRes] = await Promise.all([
    getRemoteNames(repoPath),
    runGit(repoPath, ['show', '--no-patch', `--format=${format}`, '--end-of-options', safeHash]),
    runGit(repoPath, [
      'diff-tree',
      '--no-commit-id',
      '-r',
      '--name-status',
      '--find-renames',
      '--root',
      '-m',
      '--first-parent',
      '-z',
      '--end-of-options',
      safeHash,
    ]),
    runGit(repoPath, [
      'diff-tree',
      '--no-commit-id',
      '-r',
      '--numstat',
      '--find-renames',
      '--root',
      '-m',
      '--first-parent',
      '-z',
      '--end-of-options',
      safeHash,
    ]),
  ]);

  const [commit] = parseCommitOutput(metaRes.stdout, remoteNames);
  if (!commit) {
    throw new Error(`Commit ${safeHash} not found`);
  }

  const { files, totalAdditions, totalDeletions } = parseDiffTreeOutput(
    statusRes.stdout,
    numstatRes.stdout
  );

  return {
    commit,
    files,
    totalAdditions,
    totalDeletions,
  };
}

export async function getFileDiff(
  repoPath: string,
  hash: string,
  filePath: string,
  oldPath?: string
) {
  const safeHash = assertValidHash(hash);
  const paths = oldPath && oldPath !== filePath ? [oldPath, filePath] : [filePath];

  const { buffer, truncated, exitCode, stderr } = await runGitCapped(
    repoPath,
    [
      '--literal-pathspecs',
      'show',
      '--no-ext-diff',
      '--no-textconv',
      '--format=',
      '-m',
      '--first-parent',
      '--root',
      '--find-renames',
      '-U3',
      '--end-of-options',
      safeHash,
      '--',
      ...paths,
    ],
    MAX_DIFF_BYTES + 4096
  );

  if (!truncated && exitCode !== 0 && stderr) {
    throw new Error(stderr);
  }

  const { text: diffText, isTruncated } = truncateUtf8OnLineBoundary(
    buffer,
    MAX_DIFF_BYTES,
    truncated
  );
  const isBinary = diffText.includes('Binary files ') && diffText.includes(' differ');

  return {
    filePath,
    diffText,
    isBinary,
    isTruncated,
  };
}

// ============================================================================
// Working Tree Operations
// ============================================================================

export async function getWorkingStatus(repoPath: string) {
  const staged: Array<{
    path: string;
    oldPath?: string;
    status: string;
    staged: boolean;
    isUntracked: boolean;
  }> = [];
  const unstaged: Array<{
    path: string;
    oldPath?: string;
    status: string;
    staged: boolean;
    isUntracked: boolean;
  }> = [];

  const { stdout } = await runGit(repoPath, ['status', '--porcelain=v1', '-z', '-uall'], {
    timeoutMs: LONG_TIMEOUT_MS,
  });
  const tokens = stdout.split('\0');
  let i = 0;

  while (i < tokens.length) {
    const entry = tokens[i];
    if (!entry || entry.length < 3) {
      i++;
      continue;
    }

    const x = entry[0];
    const y = entry[1];
    const filePath = entry.slice(3);
    let oldPath: string | undefined;

    if (x === 'R' || x === 'C' || y === 'R' || y === 'C') {
      oldPath = tokens[i + 1];
      i += 2;
    } else {
      i += 1;
    }

    if (x === '?' && y === '?') {
      unstaged.push({
        path: filePath,
        status: '?',
        staged: false,
        isUntracked: true,
      });
      continue;
    }

    if (x !== ' ' && x !== '?') {
      staged.push({
        path: filePath,
        oldPath,
        status: x,
        staged: true,
        isUntracked: false,
      });
    }

    if (y !== ' ' && y !== '?') {
      unstaged.push({
        path: filePath,
        oldPath,
        status: y,
        staged: false,
        isUntracked: false,
      });
    }
  }

  return { staged, unstaged };
}

export async function getWorkingFileDiff(
  repoPath: string,
  filePath: string,
  staged: boolean,
  isUntracked: boolean,
  oldPath?: string
) {
  if (isUntracked) {
    const fullPath = await resolveSafeRepoFilePath(repoPath, filePath);
    let fh: fs.FileHandle | null = null;
    try {
      // Use lstat so symlinks are NOT followed outside the repository
      const stat = await fs.lstat(fullPath);
      if (stat.isSymbolicLink()) {
        const target = await fs.readlink(fullPath);
        const diffText = [
          `diff --git a/${filePath} b/${filePath}`,
          'new file mode 120000',
          '--- /dev/null',
          `+++ b/${filePath}`,
          '@@ -0,0 +1 @@',
          `+${target}`,
          '\\ No newline at end of file',
        ].join('\n');
        return {
          filePath,
          diffText,
          isBinary: false,
          isTruncated: false,
        };
      }

      const isTruncated = stat.size > MAX_DIFF_BYTES;
      const toRead = Math.min(stat.size, MAX_DIFF_BYTES);
      const buf = Buffer.alloc(toRead);
      if (toRead > 0) {
        fh = await fs.open(fullPath, 'r');
        await fh.read(buf, 0, toRead, 0);
      }

      if (hasNullByte(buf)) {
        return {
          filePath,
          diffText: `Binary file ${filePath} (untracked)`,
          isBinary: true,
          isTruncated: false,
        };
      }

      const { text: content } = truncateUtf8OnLineBoundary(buf, MAX_DIFF_BYTES, isTruncated);
      const lines = content.split(/\r?\n/);
      const header = [
        `diff --git a/${filePath} b/${filePath}`,
        'new file mode 100644',
        '--- /dev/null',
        `+++ b/${filePath}`,
        `@@ -0,0 +1,${lines.length} @@`,
      ];
      return {
        filePath,
        diffText: [...header, ...lines.map((l) => `+${l}`)].join('\n'),
        isBinary: false,
        isTruncated,
      };
    } catch (err: any) {
      return {
        filePath,
        diffText: `Unable to read file: ${err?.message || 'unknown error'}`,
        isBinary: false,
        isTruncated: false,
      };
    } finally {
      if (fh) await fh.close();
    }
  }

  const paths = oldPath && oldPath !== filePath ? [oldPath, filePath] : [filePath];
  const args = staged
    ? ['--literal-pathspecs', 'diff', '--no-ext-diff', '--no-textconv', '--cached', '--find-renames', '-U3', '--', ...paths]
    : ['--literal-pathspecs', 'diff', '--no-ext-diff', '--no-textconv', '--find-renames', '-U3', '--', ...paths];

  const { buffer, truncated, exitCode, stderr } = await runGitCapped(
    repoPath,
    args,
    MAX_DIFF_BYTES + 4096
  );

  if (!truncated && exitCode !== 0 && stderr) {
    throw new Error(stderr);
  }

  const { text: diffText, isTruncated } = truncateUtf8OnLineBoundary(
    buffer,
    MAX_DIFF_BYTES,
    truncated
  );
  const isBinary = diffText.includes('Binary files ') && diffText.includes(' differ');

  return {
    filePath,
    diffText,
    isBinary,
    isTruncated,
  };
}

// ============================================================================
// Branch, Remote, & Working-Tree Write Operations
// ============================================================================

export async function checkoutBranch(repoPath: string, branchName: string, isRemote: boolean) {
  return executeGitAction(async () => {
    const safeName = assertNotFlag(branchName, '分支名称');
    if (isRemote) {
      const slashIdx = safeName.indexOf('/');
      const localName = slashIdx > 0 ? safeName.slice(slashIdx + 1) : safeName;
      await assertValidBranchName(repoPath, localName);

      // Check local branch existence separately so real checkout errors aren't masked
      let localExists = false;
      try {
        await runGit(repoPath, ['show-ref', '--verify', '--quiet', `refs/heads/${localName}`]);
        localExists = true;
      } catch {
        localExists = false;
      }

      if (localExists) {
        await runGit(repoPath, ['checkout', localName, '--'], { timeoutMs: HOOK_SAFETY_TIMEOUT_MS });
        return `已切换到本地分支 ${localName}`;
      }
      await runGit(repoPath, ['checkout', '-b', localName, '--track', safeName], {
        timeoutMs: HOOK_SAFETY_TIMEOUT_MS,
      });
      return `已检出并跟踪远程分支 ${safeName}`;
    } else {
      await assertValidBranchName(repoPath, safeName);
      await runGit(repoPath, ['checkout', safeName, '--'], { timeoutMs: HOOK_SAFETY_TIMEOUT_MS });
      return `已切换到分支 ${safeName}`;
    }
  });
}

export async function checkoutCommit(repoPath: string, hash: string) {
  return executeGitAction(async () => {
    const safeHash = assertValidHash(hash);
    await runGit(repoPath, ['checkout', '--detach', safeHash], { timeoutMs: HOOK_SAFETY_TIMEOUT_MS });
    return `已分离检出提交 ${safeHash.slice(0, 7)}`;
  });
}

export async function createBranch(
  repoPath: string,
  branchName: string,
  startPoint?: string,
  checkoutAfter = true
) {
  return executeGitAction(async () => {
    const safeName = await assertValidBranchName(repoPath, branchName);
    const args = checkoutAfter ? ['checkout', '-b', safeName] : ['branch', safeName];
    if (startPoint && startPoint.trim()) {
      args.push(assertNotFlag(startPoint, '起点引用'));
    }
    await runGit(repoPath, args, { timeoutMs: HOOK_SAFETY_TIMEOUT_MS });
    return checkoutAfter ? `已创建并切换到分支 ${safeName}` : `已创建分支 ${safeName}`;
  });
}

export async function deleteBranch(repoPath: string, branchName: string, force = false) {
  return executeGitAction(async () => {
    const safeName = await assertValidBranchName(repoPath, branchName);
    await runGit(repoPath, ['branch', force ? '-D' : '-d', safeName], { timeoutMs: HOOK_SAFETY_TIMEOUT_MS });
    return `已删除分支 ${safeName}`;
  });
}

export async function fetchRepo(repoPath: string) {
  return executeGitAction(async () => {
    invalidateRepoCache(repoPath);
    await runGit(repoPath, ['fetch', '--all', '--prune'], { timeoutMs: LONG_TIMEOUT_MS });
    return 'Fetch 完成';
  });
}

export async function pushBranch(
  repoPath: string,
  branchName: string,
  options?: {
    remote?: string;
    remoteBranch?: string;
    setUpstream?: boolean;
    forceWithLease?: boolean;
  }
) {
  return executeGitAction(async () => {
    const safeLocalBranch = await assertValidBranchName(repoPath, branchName);
    const safeRemote = await assertValidRemote(repoPath, options?.remote || 'origin');
    const safeRemoteBranch = options?.remoteBranch?.trim()
      ? await assertValidBranchName(repoPath, options.remoteBranch)
      : safeLocalBranch;
    const setUpstream = Boolean(options?.setUpstream);
    const forceWithLease = Boolean(options?.forceWithLease);

    const args = ['push'];
    if (setUpstream) args.push('-u');
    if (forceWithLease) args.push('--force-with-lease');

    const refspec =
      safeRemoteBranch !== safeLocalBranch
        ? `refs/heads/${safeLocalBranch}:refs/heads/${safeRemoteBranch}`
        : `refs/heads/${safeLocalBranch}`;
    args.push('--', safeRemote, refspec);

    await runGit(repoPath, args, { timeoutMs: LONG_TIMEOUT_MS });
    const targetDisplay = `${safeRemote}/${safeRemoteBranch}`;
    return setUpstream
      ? `已推送分支并关联上游 ${targetDisplay}`
      : `已推送分支 ${safeLocalBranch} 到 ${targetDisplay}`;
  });
}

export async function pullBranch(repoPath: string, options?: { rebase?: boolean }) {
  return executeGitAction(async () => {
    const args = ['pull'];
    if (options?.rebase) args.push('--rebase');
    try {
      await runGit(repoPath, args, { timeoutMs: LONG_TIMEOUT_MS });
      return options?.rebase ? 'Pull (--rebase) 完成' : 'Pull 完成';
    } catch (err: any) {
      const msg = String(err?.message || 'Pull 失败');
      if (msg.includes('There is no tracking information')) {
        throw new Error('当前分支尚未关联远程上游分支，请先发布/推送分支');
      }
      throw err;
    }
  });
}

export async function stageFile(repoPath: string, filePath: string) {
  return executeGitAction(async () => {
    await runGit(repoPath, ['--literal-pathspecs', 'add', '--', filePath], {
      timeoutMs: HOOK_SAFETY_TIMEOUT_MS,
    });
  });
}

export async function unstageFile(repoPath: string, filePath: string) {
  return executeGitAction(async () => {
    try {
      await runGit(repoPath, ['--literal-pathspecs', 'reset', 'HEAD', '--', filePath], {
        timeoutMs: HOOK_SAFETY_TIMEOUT_MS,
      });
    } catch {
      await runGit(repoPath, ['--literal-pathspecs', 'rm', '--cached', '--', filePath], {
        timeoutMs: HOOK_SAFETY_TIMEOUT_MS,
      });
    }
  });
}

export async function stageAll(repoPath: string) {
  return executeGitAction(async () => {
    await runGit(repoPath, ['add', '-A'], { timeoutMs: HOOK_SAFETY_TIMEOUT_MS });
  });
}

export async function unstageAll(repoPath: string) {
  return executeGitAction(async () => {
    try {
      await runGit(repoPath, ['reset', 'HEAD'], { timeoutMs: HOOK_SAFETY_TIMEOUT_MS });
    } catch {
      await runGit(repoPath, ['rm', '-r', '--cached', '.'], { timeoutMs: HOOK_SAFETY_TIMEOUT_MS });
    }
  });
}

export async function discardFile(repoPath: string, filePath: string, isUntracked: boolean) {
  return executeGitAction(async () => {
    if (isUntracked) {
      const fullPath = await resolveSafeRepoFilePath(repoPath, filePath);
      await fs.rm(fullPath, { recursive: true, force: true });
    } else {
      await runGit(repoPath, ['--literal-pathspecs', 'checkout', '--', filePath], {
        timeoutMs: HOOK_SAFETY_TIMEOUT_MS,
      });
    }
    return `已撤销 ${filePath} 的修改`;
  });
}

export async function commitChanges(repoPath: string, message: string) {
  return executeGitAction(async () => {
    if (!message.trim()) {
      throw new Error('提交信息不能为空');
    }
    await runGit(repoPath, ['commit', '-m', message.trim()], { timeoutMs: HOOK_SAFETY_TIMEOUT_MS });
    return '提交成功';
  });
}

export async function cherryPick(repoPath: string, hash: string) {
  return executeGitAction(async () => {
    const safeHash = assertValidHash(hash);
    await runGit(repoPath, ['cherry-pick', '--end-of-options', safeHash], {
      timeoutMs: HOOK_SAFETY_TIMEOUT_MS,
    });
    return `已 Cherry-pick ${safeHash.slice(0, 7)}`;
  });
}

export async function resetBranch(repoPath: string, hash: string, mode: 'soft' | 'mixed') {
  return executeGitAction(async () => {
    const safeHash = assertValidHash(hash);
    const flag = mode === 'soft' ? '--soft' : '--mixed';
    await runGit(repoPath, ['reset', flag, '--end-of-options', safeHash], {
      timeoutMs: HOOK_SAFETY_TIMEOUT_MS,
    });
    return `已 Reset (${mode}) 到 ${safeHash.slice(0, 7)}`;
  });
}

export async function continueOperation(repoPath: string, op: InProgressOp) {
  return executeGitAction(async () => {
    const validOps: InProgressOp[] = ['merge', 'cherry-pick', 'rebase', 'revert'];
    if (!validOps.includes(op)) {
      throw new Error(`不支持的操作类型: ${op}`);
    }
    await runGit(repoPath, [op, '--continue'], {
      timeoutMs: HOOK_SAFETY_TIMEOUT_MS,
      extraEnv: { GIT_EDITOR: 'true' },
    });
    return `已完成 ${op} 操作`;
  });
}

export async function abortOperation(repoPath: string, op: InProgressOp) {
  return executeGitAction(async () => {
    const validOps: InProgressOp[] = ['merge', 'cherry-pick', 'rebase', 'revert'];
    if (!validOps.includes(op)) {
      throw new Error(`不支持的操作类型: ${op}`);
    }
    await runGit(repoPath, [op, '--abort'], { timeoutMs: HOOK_SAFETY_TIMEOUT_MS });
    return `已中止 ${op} 操作`;
  });
}

// ============================================================================
// Stash Operations
// ============================================================================

export async function getStashes(repoPath: string) {
  try {
    const { stdout } = await runGit(repoPath, [
      'stash',
      'list',
      '--format=%gd%x1f%H%x1f%h%x1f%aI%x1f%gs',
    ]);
    const stashes = [];
    for (const line of stdout.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const [ref, hash, shortHash, date, ...msgParts] = line.split('\x1f');
      const idxMatch = ref?.match(/\{(\d+)\}/);
      stashes.push({
        ref: ref || '',
        index: idxMatch ? parseInt(idxMatch[1], 10) : stashes.length,
        hash: hash || '',
        shortHash: shortHash || '',
        date: date || '',
        message: msgParts.join('\x1f') || ref,
      });
    }
    return stashes;
  } catch {
    return [];
  }
}

export async function getStashDetail(repoPath: string, stashRef: string) {
  const safeRef = assertValidStashRef(stashRef);
  const stashes = await getStashes(repoPath);
  const stash = stashes.find((s) => s.ref === safeRef) || {
    ref: safeRef,
    index: 0,
    hash: '',
    shortHash: '',
    date: '',
    message: safeRef,
  };

  // Tracked changes: NUL-delimited diff-tree between stash^1 and stash (works across all git versions, handles tabs/quotes/spaces)
  const [statusRes, numstatRes] = await Promise.all([
    runGit(repoPath, [
      'diff-tree',
      '--no-commit-id',
      '-r',
      '--name-status',
      '--find-renames',
      '-z',
      '--end-of-options',
      `${safeRef}^1`,
      safeRef,
    ]),
    runGit(repoPath, [
      'diff-tree',
      '--no-commit-id',
      '-r',
      '--numstat',
      '--find-renames',
      '-z',
      '--end-of-options',
      `${safeRef}^1`,
      safeRef,
    ]),
  ]);

  const parsed = parseDiffTreeOutput(statusRes.stdout, numstatRes.stdout);
  const existingPaths = new Set(parsed.files.map((f) => f.path));

  // Untracked files (stored in 3rd parent commit stash^3 when created with -u)
  try {
    const { stdout: untrackedOut } = await runGit(repoPath, [
      'ls-tree',
      '-r',
      '--name-only',
      '-z',
      '--end-of-options',
      `${safeRef}^3`,
    ]);
    for (const filePath of untrackedOut.split('\0')) {
      if (!filePath || existingPaths.has(filePath)) continue;
      parsed.files.push({
        path: filePath,
        status: 'A',
        additions: 0,
        deletions: 0,
        isBinary: false,
      });
    }
  } catch {
    // No 3rd parent (stash was created without -u) — expected
  }

  return {
    stash,
    files: parsed.files,
    totalAdditions: parsed.totalAdditions,
    totalDeletions: parsed.totalDeletions,
  };
}

export async function getStashFileDiff(repoPath: string, stashRef: string, filePath: string) {
  const safeRef = assertValidStashRef(stashRef);

  const trackedRes = await runGitCapped(
    repoPath,
    [
      '--literal-pathspecs',
      'diff',
      '--no-ext-diff',
      '--no-textconv',
      '--find-renames',
      '-U3',
      '--end-of-options',
      `${safeRef}^1`,
      safeRef,
      '--',
      filePath,
    ],
    MAX_DIFF_BYTES + 4096
  );

  if (trackedRes.buffer.length > 0) {
    const { text: diffText, isTruncated } = truncateUtf8OnLineBoundary(
      trackedRes.buffer,
      MAX_DIFF_BYTES,
      trackedRes.truncated
    );
    const isBinary = diffText.includes('Binary files ') && diffText.includes(' differ');
    return {
      filePath,
      diffText,
      isBinary,
      isTruncated,
    };
  }

  // Fallback for untracked files stored in the 3rd parent commit (stashRef^3)
  const untrackedRes = await runGitCapped(
    repoPath,
    ['show', '--no-ext-diff', '--no-textconv', '--end-of-options', `${safeRef}^3:${filePath}`],
    MAX_DIFF_BYTES + 4096
  );

  if (untrackedRes.buffer.length > 0 || untrackedRes.exitCode === 0) {
    if (hasNullByte(untrackedRes.buffer)) {
      return {
        filePath,
        diffText: `Binary file ${filePath} (stashed untracked)`,
        isBinary: true,
        isTruncated: false,
      };
    }
    const { text: content, isTruncated } = truncateUtf8OnLineBoundary(
      untrackedRes.buffer,
      MAX_DIFF_BYTES,
      untrackedRes.truncated
    );
    const lines = content.split(/\r?\n/);
    const header = [
      `diff --git a/${filePath} b/${filePath}`,
      'new file mode 100644',
      '--- /dev/null',
      `+++ b/${filePath}`,
      `@@ -0,0 +1,${lines.length} @@`,
    ];
    return {
      filePath,
      diffText: [...header, ...lines.map((l) => `+${l}`)].join('\n'),
      isBinary: false,
      isTruncated,
    };
  }

  return {
    filePath,
    diffText: '',
    isBinary: false,
    isTruncated: false,
  };
}

export async function createStash(repoPath: string, message?: string, includeUntracked = true) {
  return executeGitAction(async () => {
    const args = ['stash', 'push'];
    if (includeUntracked) args.push('-u');
    if (message && message.trim()) {
      args.push('-m', message.trim());
    }
    const { stdout } = await runGit(repoPath, args, { timeoutMs: HOOK_SAFETY_TIMEOUT_MS });
    if (stdout.includes('No local changes to save')) {
      throw new Error('当前工作区没有可贮藏的修改');
    }
    return '已创建 Stash 贮藏';
  });
}

export async function applyStash(repoPath: string, stashRef: string) {
  return executeGitAction(async () => {
    const safeRef = assertValidStashRef(stashRef);
    await runGit(repoPath, ['stash', 'apply', safeRef], { timeoutMs: HOOK_SAFETY_TIMEOUT_MS });
    return `已应用 ${safeRef}`;
  });
}

export async function popStash(repoPath: string, stashRef: string) {
  return executeGitAction(async () => {
    const safeRef = assertValidStashRef(stashRef);
    await runGit(repoPath, ['stash', 'pop', safeRef], { timeoutMs: HOOK_SAFETY_TIMEOUT_MS });
    return `已弹出并应用 ${safeRef}`;
  });
}

export async function dropStash(repoPath: string, stashRef: string) {
  return executeGitAction(async () => {
    const safeRef = assertValidStashRef(stashRef);
    await runGit(repoPath, ['stash', 'drop', safeRef], { timeoutMs: HOOK_SAFETY_TIMEOUT_MS });
    return `已删除 ${safeRef}`;
  });
}

export async function clearStashes(repoPath: string) {
  return executeGitAction(async () => {
    await runGit(repoPath, ['stash', 'clear'], { timeoutMs: HOOK_SAFETY_TIMEOUT_MS });
    return '已清空全部 Stash';
  });
}

// ============================================================================
// Blame & Repository File Listing
// ============================================================================

export async function listFilesAtRef(repoPath: string, ref?: string) {
  try {
    const rawRef = ref && ref.trim() && ref !== WORKTREE_BLAME_SENTINEL ? ref.trim() : 'HEAD';
    const targetRef = assertNotFlag(rawRef, '引用名称');
    const { stdout: resolvedTree } = await runGit(repoPath, [
      'rev-parse',
      '--verify',
      '--end-of-options',
      `${targetRef}^{tree}`,
    ]);
    const treeHash = assertValidHash(resolvedTree);
    const { stdout } = await runGit(repoPath, ['ls-tree', '-r', '--name-only', '-z', treeHash]);
    return stdout
      .split('\0')
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b));
  } catch {
    try {
      const { stdout } = await runGit(repoPath, ['ls-files', '-z']);
      return stdout
        .split('\0')
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b));
    } catch {
      return [];
    }
  }
}

export async function getFileBlame(repoPath: string, filePath: string, ref?: string) {
  const isWorktree = ref === WORKTREE_BLAME_SENTINEL;
  const targetRef = isWorktree
    ? WORKTREE_BLAME_SENTINEL
    : ref && ref.trim()
    ? assertNotFlag(ref.trim(), '引用名称')
    : 'HEAD';

  const args = ['--literal-pathspecs', 'blame', '--no-textconv', '--line-porcelain'];
  if (!isWorktree) {
    // Resolve ref safely via rev-parse --end-of-options so only a verified commit SHA reaches git blame
    const { stdout: resolved } = await runGit(repoPath, [
      'rev-parse',
      '--verify',
      '--end-of-options',
      `${targetRef}^{commit}`,
    ]);
    args.push(assertValidHash(resolved));
  }
  args.push('--', filePath);

  const { buffer, truncated, exitCode, stderr } = await runGitCapped(
    repoPath,
    args,
    MAX_BLAME_BYTES,
    LONG_TIMEOUT_MS
  );

  if (!truncated && exitCode !== 0 && stderr) {
    throw new Error(stderr);
  }

  // Binary check directly on blame stream output (avoids extra full-file `git show`)
  if (hasNullByte(buffer, 16_384)) {
    return {
      filePath,
      ref: targetRef,
      lines: [],
      isBinary: true,
      isTruncated: false,
      minTime: 0,
      maxTime: 0,
    };
  }

  const rawLines = buffer.toString('utf8').split(/\r?\n/);

  const lines: Array<{
    lineNumber: number;
    hash: string;
    shortHash: string;
    author: string;
    authorMail: string;
    authorTime: number;
    authorDate: string;
    summary: string;
    content: string;
    isUncommitted: boolean;
  }> = [];

  let curHash = '';
  let curLineNum = 0;
  let curAuthor = '';
  let curMail = '';
  let curTime = 0;
  let curSummary = '';
  let minTime = Infinity;
  let maxTime = 0;
  let isTruncated = truncated;

  // Supports both SHA-1 (40 hex) and SHA-256 (64 hex) Git repositories
  const headerRegex = /^([0-9a-f]{40}|[0-9a-f]{64})\s+\d+\s+(\d+)/;

  for (let i = 0; i < rawLines.length; i++) {
    const raw = rawLines[i];
    if (raw.startsWith('\t')) {
      if (lines.length >= MAX_BLAME_LINES) {
        isTruncated = true;
        break;
      }
      const isUncommitted = /^0{40,64}$/.test(curHash);
      const authorDate = curTime > 0 ? new Date(curTime * 1000).toISOString() : '';
      if (!isUncommitted && curTime > 0) {
        if (curTime < minTime) minTime = curTime;
        if (curTime > maxTime) maxTime = curTime;
      }
      lines.push({
        lineNumber: curLineNum || lines.length + 1,
        hash: curHash,
        shortHash: isUncommitted ? '未提交' : curHash.slice(0, 7),
        author: curAuthor,
        authorMail: curMail.replace(/^<|>$/g, ''),
        authorTime: curTime,
        authorDate,
        summary: curSummary,
        content: raw.slice(1),
        isUncommitted,
      });
      continue;
    }

    const hm = raw.match(headerRegex);
    if (hm) {
      curHash = hm[1];
      curLineNum = parseInt(hm[2], 10);
      curAuthor = '';
      curMail = '';
      curTime = 0;
      curSummary = '';
    } else if (raw.startsWith('author ')) {
      curAuthor = raw.slice('author '.length);
    } else if (raw.startsWith('author-mail ')) {
      curMail = raw.slice('author-mail '.length);
    } else if (raw.startsWith('author-time ')) {
      curTime = parseInt(raw.slice('author-time '.length), 10) || 0;
    } else if (raw.startsWith('summary ')) {
      curSummary = raw.slice('summary '.length);
    }
  }

  return {
    filePath,
    ref: targetRef,
    lines,
    isBinary: false,
    isTruncated,
    minTime: minTime === Infinity ? 0 : minTime,
    maxTime,
  };
}
