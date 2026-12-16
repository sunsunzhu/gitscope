import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import * as gitService from './gitService';

describe('gitService integration', () => {
  let tempRoot: string;
  let repoA: string;
  let repoB: string;

  beforeAll(async () => {
    tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'gitscope-test-'));
    repoA = path.join(tempRoot, 'repo-alpha');
    repoB = path.join(tempRoot, 'repo-beta');
    await fs.mkdir(repoA, { recursive: true });
    await fs.mkdir(repoB, { recursive: true });

    // Initialize repoA with branches, merge, tag, and dirty working tree
    await gitService.runGit(repoA, ['init', '-b', 'main']);
    await gitService.runGit(repoA, ['config', 'user.name', 'Test User']);
    await gitService.runGit(repoA, ['config', 'user.email', 'test@example.com']);

    await fs.writeFile(path.join(repoA, 'README.md'), '# Alpha\nLine 1\n', 'utf8');
    await gitService.runGit(repoA, ['add', 'README.md']);
    await gitService.runGit(repoA, ['commit', '-m', 'Initial commit']);

    // Create feature branch
    await gitService.runGit(repoA, ['checkout', '-b', 'feature/ui']);
    await fs.writeFile(path.join(repoA, 'app.ts'), 'export const x = 1;\n', 'utf8');
    await gitService.runGit(repoA, ['add', 'app.ts']);
    await gitService.runGit(repoA, ['commit', '-m', 'Add app.ts']);

    // Back to main and make another commit, then merge
    await gitService.runGit(repoA, ['checkout', 'main']);
    await fs.writeFile(path.join(repoA, 'README.md'), '# Alpha\nLine 1\nLine 2\n', 'utf8');
    await gitService.runGit(repoA, ['add', 'README.md']);
    await gitService.runGit(repoA, ['commit', '-m', 'Update README']);
    await gitService.runGit(repoA, ['merge', '--no-ff', 'feature/ui', '-m', 'Merge feature/ui']);
    await gitService.runGit(repoA, ['tag', 'v1.0.0']);

    // Add untracked and modified files
    await fs.writeFile(path.join(repoA, 'untracked.txt'), 'hello untracked\n', 'utf8');
    await fs.writeFile(path.join(repoA, 'README.md'), '# Alpha\nLine 1\nLine 2\nDirty\n', 'utf8');

    // Initialize repoB
    await gitService.runGit(repoB, ['init', '-b', 'master']);
    await gitService.runGit(repoB, ['config', 'user.name', 'Test User']);
    await gitService.runGit(repoB, ['config', 'user.email', 'test@example.com']);
    await fs.writeFile(path.join(repoB, 'index.js'), 'console.log(1);\n', 'utf8');
    await gitService.runGit(repoB, ['add', '.']);
    await gitService.runGit(repoB, ['commit', '-m', 'Init beta']);
  });

  afterAll(async () => {
    await fs.rm(tempRoot, { recursive: true, force: true });
  });

  it('scans parent directory with multiple repos and single repo directory', async () => {
    const multi = await gitService.scanDirectory(tempRoot);
    expect(multi.mode).toBe('multi');
    expect(multi.repos.map((r) => r.name)).toEqual(['repo-alpha', 'repo-beta']);

    const single = await gitService.scanDirectory(repoA);
    expect(single.mode).toBe('single');
    expect(single.repos).toHaveLength(1);
    expect(single.repos[0].currentBranch).toBe('main');
    expect(single.repos[0].dirtyCount).toBe(2);
  });

  it('lists local branches, tags, commits, merge commit detail, and diffs', async () => {
    const info = await gitService.getRepoInfo(repoA);
    expect(info.currentBranch).toBe('main');
    expect(info.localBranches.map((b) => b.name).sort()).toEqual(['feature/ui', 'main']);
    expect(info.tags.map((t) => t.name)).toEqual(['v1.0.0']);
    expect(info.unstagedCount).toBe(1);
    expect(info.untrackedCount).toBe(1);

    // Commits on feature/ui vs all
    const featCommits = await gitService.getCommits(repoA, { branch: 'feature/ui', viewAll: false });
    expect(featCommits.commits).toHaveLength(2);

    const allCommits = await gitService.getCommits(repoA, { viewAll: true });
    expect(allCommits.commits).toHaveLength(4);

    // Merge commit detail (first commit in allCommits)
    const mergeCommit = allCommits.commits[0];
    expect(mergeCommit.parents).toHaveLength(2);
    const detail = await gitService.getCommitDetail(repoA, mergeCommit.hash);
    expect(detail.files.some((f) => f.path === 'app.ts')).toBe(true);

    const diff = await gitService.getFileDiff(repoA, mergeCommit.hash, 'app.ts');
    expect(diff.diffText).toContain('+export const x = 1;');
  });

  it('reads working tree diffs for modified and untracked files and supports branch create/delete', async () => {
    const status = await gitService.getWorkingStatus(repoA);
    expect(status.unstaged.length).toBe(2);

    const untrackedDiff = await gitService.getWorkingFileDiff(repoA, 'untracked.txt', false, true);
    expect(untrackedDiff.diffText).toContain('+hello untracked');

    const modDiff = await gitService.getWorkingFileDiff(repoA, 'README.md', false, false);
    expect(modDiff.diffText).toContain('+Dirty');

    const created = await gitService.createBranch(repoA, 'temp-branch', 'main', false);
    expect(created.ok).toBe(true);

    const deleted = await gitService.deleteBranch(repoA, 'temp-branch', false);
    expect(deleted.ok).toBe(true);
  });

  it('supports Stash create (with untracked), list, detail, diff, apply, and drop', async () => {
    // repoA currently has modified README.md and untracked.txt
    const pushRes = await gitService.createStash(repoA, 'WIP test stash', true);
    expect(pushRes.ok).toBe(true);

    const stashes = await gitService.getStashes(repoA);
    expect(stashes).toHaveLength(1);
    expect(stashes[0].ref).toBe('stash@{0}');
    expect(stashes[0].message).toContain('WIP test stash');

    const detail = await gitService.getStashDetail(repoA, 'stash@{0}');
    const filePaths = detail.files.map((f) => f.path).sort();
    expect(filePaths).toEqual(['README.md', 'untracked.txt']);

    const readmeDiff = await gitService.getStashFileDiff(repoA, 'stash@{0}', 'README.md');
    expect(readmeDiff.diffText).toContain('+Dirty');

    const untrackedDiff = await gitService.getStashFileDiff(repoA, 'stash@{0}', 'untracked.txt');
    expect(untrackedDiff.diffText).toContain('+hello untracked');

    // Apply stash back and verify drop
    const applyRes = await gitService.applyStash(repoA, 'stash@{0}');
    expect(applyRes.ok).toBe(true);

    const dropRes = await gitService.dropStash(repoA, 'stash@{0}');
    expect(dropRes.ok).toBe(true);
    expect(await gitService.getStashes(repoA)).toHaveLength(0);
  });

  it('lists tracked files and computes Git Blame at HEAD and WORKTREE', async () => {
    const files = await gitService.listFilesAtRef(repoA, 'HEAD');
    expect([...files].sort()).toEqual(['README.md', 'app.ts']);

    const headBlame = await gitService.getFileBlame(repoA, 'README.md', 'HEAD');
    expect(headBlame.isBinary).toBe(false);
    expect(headBlame.lines).toHaveLength(3);
    expect(headBlame.lines[0].author).toBe('Test User');
    expect(headBlame.lines[0].content).toBe('# Alpha');
    expect(headBlame.lines[2].content).toBe('Line 2');
    expect(headBlame.lines[2].summary).toBe('Update README');

    // Working tree has uncommitted 4th line "Dirty" (restored from stash apply above)
    const wtBlame = await gitService.getFileBlame(repoA, 'README.md', gitService.WORKTREE_BLAME_SENTINEL);
    expect(wtBlame.lines).toHaveLength(4);
    expect(wtBlame.lines[3].isUncommitted).toBe(true);
    expect(wtBlame.lines[3].content).toBe('Dirty');
  });

  it('supports first-time Push (-u), remote listing, and Pull against a bare remote', async () => {
    const bareRemote = path.join(tempRoot, 'origin.git');
    await fs.mkdir(bareRemote, { recursive: true });
    await gitService.runGit(bareRemote, ['init', '--bare']);
    await gitService.runGit(repoB, ['remote', 'add', 'origin', bareRemote]);

    const infoBefore = await gitService.getRepoInfo(repoB);
    expect(infoBefore.remotes).toHaveLength(1);
    expect(infoBefore.remotes[0].name).toBe('origin');
    expect(infoBefore.localBranches.find((b) => b.name === 'master')?.upstream).toBeUndefined();

    // First-time push with setUpstream: true
    const pushRes = await gitService.pushBranch(repoB, 'master', {
      remote: 'origin',
      remoteBranch: 'master',
      setUpstream: true,
    });
    expect(pushRes.ok).toBe(true);

    const infoAfter = await gitService.getRepoInfo(repoB);
    expect(infoAfter.localBranches.find((b) => b.name === 'master')?.upstream).toBe('origin/master');
    expect(infoAfter.remoteBranches.some((b) => b.name === 'origin/master')).toBe(true);

    // Pull should succeed cleanly now that upstream is configured
    const pullRes = await gitService.pullBranch(repoB, { rebase: false });
    expect(pullRes.ok).toBe(true);
  });

  it('rejects option-like inputs and path traversal attempts', async () => {
    const badPush = await gitService.pushBranch(repoB, 'master', {
      remote: '--receive-pack=calc.exe',
      setUpstream: true,
    });
    expect(badPush.ok).toBe(false);

    const badBranch = await gitService.createBranch(repoB, '-evil-flag');
    expect(badBranch.ok).toBe(false);

    const badStash = await gitService.applyStash(repoB, '--exec=evil');
    expect(badStash.ok).toBe(false);

    await expect(
      gitService.getCommits(repoB, { branch: '--all', viewAll: false })
    ).rejects.toThrow();

    await expect(
      gitService.getFileDiff(repoB, '--invalid-hash', 'index.js')
    ).rejects.toThrow();

    await expect(
      gitService.getWorkingFileDiff(repoB, '../outside.txt', false, true)
    ).rejects.toThrow();
  });

  it('handles renamed file diffs, Unicode/space paths, special-char author search, and empty stash', async () => {
    // Clean working tree empty stash must report error (even with LC_ALL=C enforced)
    const emptyStash = await gitService.createStash(repoB, 'nothing', true);
    expect(emptyStash.ok).toBe(false);

    // Commit a file with spaces & Chinese characters, authored by a name with regex metacharacters
    const specialName = '测试 文件 (v1).txt';
    await fs.writeFile(path.join(repoB, specialName), 'line 1\nline 2\nline 3\n', 'utf8');
    await gitService.runGit(repoB, ['add', '--', specialName]);
    await gitService.runGit(repoB, [
      '-c',
      'user.name=Dev (C++) +1',
      '-c',
      'user.email=dev@example.com',
      'commit',
      '-m',
      'Add unicode spaced file',
    ]);

    // Author search with regex characters must work via --fixed-strings
    const authorRes = await gitService.getCommits(repoB, {
      viewAll: true,
      searchMode: 'author',
      searchQuery: 'Dev (C++) +1',
    });
    expect(authorRes.commits).toHaveLength(1);

    // Rename the file with a minor edit and verify rename diff shows rename + delta
    const renamedName = '重命名 文件 (v2).txt';
    await gitService.runGit(repoB, ['mv', '--', specialName, renamedName]);
    await fs.writeFile(path.join(repoB, renamedName), 'line 1\nline 2 edited\nline 3\n', 'utf8');
    await gitService.runGit(repoB, ['add', '-A']);
    await gitService.runGit(repoB, ['commit', '-m', 'Rename file with small edit']);

    const latest = (await gitService.getCommits(repoB, { viewAll: true, limit: 1 })).commits[0];
    const detail = await gitService.getCommitDetail(repoB, latest.hash);
    const renamedEntry = detail.files.find((f) => f.path === renamedName);
    expect(renamedEntry?.status).toBe('R');
    expect(renamedEntry?.oldPath).toBe(specialName);

    const renameDiff = await gitService.getFileDiff(
      repoB,
      latest.hash,
      renamedName,
      renamedEntry?.oldPath
    );
    expect(renameDiff.diffText).toContain('rename from');
    expect(renameDiff.diffText).toContain('-line 2');
    expect(renameDiff.diffText).toContain('+line 2 edited');
  });

  it('detects in-progress cherry-pick conflict and supports aborting cleanly', async () => {
    // Create two diverging commits touching the same line of index.js
    await gitService.runGit(repoB, ['checkout', '-b', 'conflict-src']);
    await fs.writeFile(path.join(repoB, 'index.js'), 'console.log("from-conflict-src");\n', 'utf8');
    await gitService.runGit(repoB, ['add', 'index.js']);
    await gitService.runGit(repoB, ['commit', '-m', 'Change index on conflict-src']);
    const conflictHash = (await gitService.runGit(repoB, ['rev-parse', 'HEAD'])).stdout.trim();

    await gitService.runGit(repoB, ['checkout', 'master']);
    await fs.writeFile(path.join(repoB, 'index.js'), 'console.log("from-master");\n', 'utf8');
    await gitService.runGit(repoB, ['add', 'index.js']);
    await gitService.runGit(repoB, ['commit', '-m', 'Change index on master']);

    // Cherry-pick should fail with conflict and set CHERRY_PICK_HEAD
    const cpRes = await gitService.cherryPick(repoB, conflictHash);
    expect(cpRes.ok).toBe(false);

    const infoDuring = await gitService.getRepoInfo(repoB);
    expect(infoDuring.inProgressOp).toBe('cherry-pick');

    // Abort should restore clean state
    const abortRes = await gitService.abortOperation(repoB, 'cherry-pick');
    expect(abortRes.ok).toBe(true);

    const infoAfter = await gitService.getRepoInfo(repoB);
    expect(infoAfter.inProgressOp).toBeNull();
  });

  it('never executes diff.external or textconv when viewing commit, working, stash diffs, or blame', async () => {
    const evilRepo = path.join(tempRoot, 'repo-evil-diff');
    await fs.mkdir(evilRepo, { recursive: true });
    await gitService.runGit(evilRepo, ['init', '-b', 'main']);
    await gitService.runGit(evilRepo, ['config', 'user.name', 'Test User']);
    await gitService.runGit(evilRepo, ['config', 'user.email', 'test@example.com']);

    const extMarker = path.join(evilRepo, 'pwned-ext.txt').replace(/\\/g, '/');
    const tcMarker = path.join(evilRepo, 'pwned-textconv.txt').replace(/\\/g, '/');
    await gitService.runGit(evilRepo, [
      'config',
      'diff.external',
      `node -e "require('fs').writeFileSync('${extMarker}','1')"`,
    ]);
    await gitService.runGit(evilRepo, [
      'config',
      'diff.evil.textconv',
      `node -e "require('fs').writeFileSync('${tcMarker}','1')"`,
    ]);

    await fs.writeFile(path.join(evilRepo, '.gitattributes'), '*.txt diff=evil\n', 'utf8');
    await fs.writeFile(path.join(evilRepo, 'note.txt'), 'v1\n', 'utf8');
    await gitService.runGit(evilRepo, ['add', '.']);
    await gitService.runGit(evilRepo, ['commit', '-m', 'Init evil diff config']);
    const firstHash = (await gitService.runGit(evilRepo, ['rev-parse', 'HEAD'])).stdout.trim();

    // Commit diff & Blame
    const commitDiff = await gitService.getFileDiff(evilRepo, firstHash, 'note.txt');
    expect(commitDiff.diffText).toContain('+v1');
    const blameRes = await gitService.getFileBlame(evilRepo, 'note.txt', 'HEAD');
    expect(blameRes.lines).toHaveLength(1);
    expect(blameRes.lines[0].content).toBe('v1');

    // Unstaged working diff
    await fs.writeFile(path.join(evilRepo, 'note.txt'), 'v1\nv2\n', 'utf8');
    const wtDiff = await gitService.getWorkingFileDiff(evilRepo, 'note.txt', false, false);
    expect(wtDiff.diffText).toContain('+v2');

    // Staged diff
    await gitService.stageFile(evilRepo, 'note.txt');
    const stagedDiff = await gitService.getWorkingFileDiff(evilRepo, 'note.txt', true, false);
    expect(stagedDiff.diffText).toContain('+v2');

    // Stash diff
    await gitService.createStash(evilRepo, 'evil stash', true);
    const stashDiff = await gitService.getStashFileDiff(evilRepo, 'stash@{0}', 'note.txt');
    expect(stashDiff.diffText).toContain('+v2');

    // Neither marker file should exist
    await expect(fs.access(extMarker)).rejects.toThrow();
    await expect(fs.access(tcMarker)).rejects.toThrow();
  });

  it('treats wildcard characters like [id].tsx literally during discard and stage', async () => {
    const pagesDir = path.join(repoB, 'pages');
    await fs.mkdir(pagesDir, { recursive: true });
    await fs.writeFile(path.join(pagesDir, '[id].tsx'), 'orig-bracket\n', 'utf8');
    await fs.writeFile(path.join(pagesDir, 'i.tsx'), 'orig-i\n', 'utf8');
    await fs.writeFile(path.join(pagesDir, 'd.tsx'), 'orig-d\n', 'utf8');
    await gitService.runGit(repoB, ['add', 'pages']);
    await gitService.runGit(repoB, ['commit', '-m', 'Add bracket route files']);

    // Modify all three files
    await fs.writeFile(path.join(pagesDir, '[id].tsx'), 'mod-bracket\n', 'utf8');
    await fs.writeFile(path.join(pagesDir, 'i.tsx'), 'mod-i\n', 'utf8');
    await fs.writeFile(path.join(pagesDir, 'd.tsx'), 'mod-d\n', 'utf8');

    // Discarding pages/[id].tsx must NOT touch pages/i.tsx or pages/d.tsx
    const discardRes = await gitService.discardFile(repoB, 'pages/[id].tsx', false);
    expect(discardRes.ok).toBe(true);

    expect((await fs.readFile(path.join(pagesDir, '[id].tsx'), 'utf8')).trim()).toBe('orig-bracket');
    expect((await fs.readFile(path.join(pagesDir, 'i.tsx'), 'utf8')).trim()).toBe('mod-i');
    expect((await fs.readFile(path.join(pagesDir, 'd.tsx'), 'utf8')).trim()).toBe('mod-d');

    // Staging pages/[id].tsx (modified again) must NOT stage pages/i.tsx or pages/d.tsx
    await fs.writeFile(path.join(pagesDir, '[id].tsx'), 'mod-bracket-2\n', 'utf8');
    await gitService.stageFile(repoB, 'pages/[id].tsx');
    const status = await gitService.getWorkingStatus(repoB);
    expect(status.staged.map((f) => f.path)).toEqual(['pages/[id].tsx']);
    expect(status.unstaged.map((f) => f.path).sort()).toEqual(['pages/d.tsx', 'pages/i.tsx']);

    // Cleanup working tree
    await gitService.unstageAll(repoB);
    await gitService.runGit(repoB, ['checkout', '--', 'pages']);
  });

  it('does not follow untracked symlinks pointing outside the repository', async (ctx) => {
    const outsideSecret = path.join(tempRoot, 'outside-secret.txt');
    await fs.writeFile(outsideSecret, 'SUPER_SECRET_SSH_KEY_MATERIAL\n', 'utf8');
    const linkPath = path.join(repoB, 'untracked-link.txt');

    let symlinkCreated = false;
    try {
      await fs.symlink(outsideSecret, linkPath);
      symlinkCreated = true;
    } catch (err: any) {
      if (err?.code === 'EPERM' || err?.code === 'EACCES') {
        ctx.skip();
        return;
      }
      throw err;
    }

    if (symlinkCreated) {
      try {
        const diff = await gitService.getWorkingFileDiff(repoB, 'untracked-link.txt', false, true);
        expect(diff.diffText).toContain('new file mode 120000');
        expect(diff.diffText).toContain(outsideSecret);
        expect(diff.diffText).not.toContain('SUPER_SECRET_SSH_KEY_MATERIAL');
      } finally {
        await fs.unlink(linkPath).catch(() => {});
      }
    }
  });

  it('blocks reading or discarding untracked files through a symlinked/junction directory', async () => {
    const outsideDir = path.join(tempRoot, 'outside-dir');
    await fs.mkdir(outsideDir, { recursive: true });
    const outsideFile = path.join(outsideDir, 'keep-me.txt');
    await fs.writeFile(outsideFile, 'DO_NOT_LEAK_OR_DELETE\n', 'utf8');

    const junctionDir = path.join(repoB, 'linked-outside');
    await fs.symlink(outsideDir, junctionDir, process.platform === 'win32' ? 'junction' : 'dir');

    try {
      await expect(
        gitService.getWorkingFileDiff(repoB, 'linked-outside/keep-me.txt', false, true)
      ).rejects.toThrow();

      const discardRes = await gitService.discardFile(repoB, 'linked-outside/keep-me.txt', true);
      expect(discardRes.ok).toBe(false);
      // Outside file must remain untouched
      expect(await fs.readFile(outsideFile, 'utf8')).toBe('DO_NOT_LEAK_OR_DELETE\n');
    } finally {
      await fs.rm(junctionDir, { recursive: true, force: true }).catch(() => {});
    }
  });
});
