export interface RepoSummary {
  name: string;
  path: string;
  relativePath: string;
  currentBranch: string;
  isDetached: boolean;
  dirtyCount: number;
}

export interface ScanDirectoryResult {
  rootPath: string;
  mode: 'single' | 'multi' | 'empty';
  repos: RepoSummary[];
}

export interface BranchInfo {
  name: string;
  fullName: string;
  hash: string;
  isCurrent: boolean;
  isRemote: boolean;
  remoteName?: string;
  upstream?: string;
  ahead: number;
  behind: number;
  lastCommitDate: string;
  lastCommitSubject: string;
}

export interface TagInfo {
  name: string;
  hash: string;
  commitHash: string;
  date: string;
  subject: string;
}

export interface RemoteInfo {
  name: string;
  url: string;
}

export type InProgressOp = 'merge' | 'cherry-pick' | 'rebase' | 'revert';

export const WORKTREE_BLAME_SENTINEL = '::WORKTREE::';

export interface RepoInfo {
  path: string;
  name: string;
  currentBranch: string;
  headHash: string;
  isDetached: boolean;
  localBranches: BranchInfo[];
  remoteBranches: BranchInfo[];
  remotes: RemoteInfo[];
  tags: TagInfo[];
  stagedCount: number;
  unstagedCount: number;
  untrackedCount: number;
  stashCount: number;
  inProgressOp: InProgressOp | null;
}

export interface CommitRef {
  name: string;
  type: 'head' | 'local' | 'remote' | 'tag';
  isCurrentHead?: boolean;
}

export interface CommitSummary {
  hash: string;
  shortHash: string;
  parents: string[];
  authorName: string;
  authorEmail: string;
  authorDate: string;
  committerName: string;
  committerEmail: string;
  committerDate: string;
  refs: CommitRef[];
  subject: string;
  body: string;
}

export type FileChangeStatus = 'A' | 'M' | 'D' | 'R' | 'C' | 'T' | 'U' | '?';

export interface ChangedFile {
  path: string;
  oldPath?: string;
  status: FileChangeStatus;
  additions: number;
  deletions: number;
  isBinary: boolean;
}

export interface CommitDetail {
  commit: CommitSummary;
  files: ChangedFile[];
  totalAdditions: number;
  totalDeletions: number;
}

export interface FileDiffResult {
  filePath: string;
  diffText: string;
  isBinary: boolean;
  isTruncated: boolean;
}

export interface WorkingTreeFile {
  path: string;
  oldPath?: string;
  status: FileChangeStatus;
  staged: boolean;
  isUntracked: boolean;
}

export interface WorkingTreeStatus {
  staged: WorkingTreeFile[];
  unstaged: WorkingTreeFile[];
}

export interface StashEntry {
  ref: string;
  index: number;
  hash: string;
  shortHash: string;
  date: string;
  message: string;
}

export interface StashDetail {
  stash: StashEntry;
  files: ChangedFile[];
  totalAdditions: number;
  totalDeletions: number;
}

export interface BlameLine {
  lineNumber: number;
  hash: string;
  shortHash: string;
  author: string;
  authorMail: string;
  authorTime: number; // unix seconds
  authorDate: string; // ISO string
  summary: string;
  content: string;
  isUncommitted: boolean;
}

export interface BlameResult {
  filePath: string;
  ref: string;
  lines: BlameLine[];
  isBinary: boolean;
  isTruncated: boolean;
  minTime: number;
  maxTime: number;
}

export type SearchMode = 'all' | 'message' | 'author' | 'hash' | 'path';

export interface GetCommitsOptions {
  branch?: string;
  viewAll: boolean;
  searchQuery?: string;
  searchMode?: SearchMode;
  limit?: number;
  skip?: number;
}

export interface GetCommitsResult {
  commits: CommitSummary[];
  hasMore: boolean;
}

export interface GitActionResult {
  ok: boolean;
  message?: string;
  error?: string;
}

export interface GitApi {
  selectDirectory: () => Promise<string | null>;
  scanDirectory: (dirPath: string) => Promise<ScanDirectoryResult>;
  getRepoInfo: (repoPath: string) => Promise<RepoInfo>;
  getCommits: (repoPath: string, options: GetCommitsOptions) => Promise<GetCommitsResult>;
  getCommitDetail: (repoPath: string, hash: string) => Promise<CommitDetail>;
  getFileDiff: (
    repoPath: string,
    hash: string,
    filePath: string,
    oldPath?: string
  ) => Promise<FileDiffResult>;
  getWorkingStatus: (repoPath: string) => Promise<WorkingTreeStatus>;
  getWorkingFileDiff: (
    repoPath: string,
    filePath: string,
    staged: boolean,
    isUntracked: boolean,
    oldPath?: string
  ) => Promise<FileDiffResult>;
  // Stash APIs
  getStashes: (repoPath: string) => Promise<StashEntry[]>;
  getStashDetail: (repoPath: string, stashRef: string) => Promise<StashDetail>;
  getStashFileDiff: (repoPath: string, stashRef: string, filePath: string) => Promise<FileDiffResult>;
  createStash: (repoPath: string, message?: string, includeUntracked?: boolean) => Promise<GitActionResult>;
  applyStash: (repoPath: string, stashRef: string) => Promise<GitActionResult>;
  popStash: (repoPath: string, stashRef: string) => Promise<GitActionResult>;
  dropStash: (repoPath: string, stashRef: string) => Promise<GitActionResult>;
  clearStashes: (repoPath: string) => Promise<GitActionResult>;
  // Blame & File list APIs
  listFilesAtRef: (repoPath: string, ref?: string) => Promise<string[]>;
  getFileBlame: (repoPath: string, filePath: string, ref?: string) => Promise<BlameResult>;
  // Branch & working tree actions
  checkoutBranch: (repoPath: string, branchName: string, isRemote: boolean) => Promise<GitActionResult>;
  checkoutCommit: (repoPath: string, hash: string) => Promise<GitActionResult>;
  createBranch: (
    repoPath: string,
    branchName: string,
    startPoint?: string,
    checkoutAfter?: boolean
  ) => Promise<GitActionResult>;
  deleteBranch: (repoPath: string, branchName: string, force?: boolean) => Promise<GitActionResult>;
  fetchRepo: (repoPath: string) => Promise<GitActionResult>;
  pushBranch: (
    repoPath: string,
    branchName: string,
    options?: {
      remote?: string;
      remoteBranch?: string;
      setUpstream?: boolean;
      forceWithLease?: boolean;
    }
  ) => Promise<GitActionResult>;
  pullBranch: (repoPath: string, options?: { rebase?: boolean }) => Promise<GitActionResult>;
  stageFile: (repoPath: string, filePath: string) => Promise<GitActionResult>;
  unstageFile: (repoPath: string, filePath: string) => Promise<GitActionResult>;
  stageAll: (repoPath: string) => Promise<GitActionResult>;
  unstageAll: (repoPath: string) => Promise<GitActionResult>;
  discardFile: (repoPath: string, filePath: string, isUntracked: boolean) => Promise<GitActionResult>;
  commitChanges: (repoPath: string, message: string) => Promise<GitActionResult>;
  cherryPick: (repoPath: string, hash: string) => Promise<GitActionResult>;
  resetBranch: (repoPath: string, hash: string, mode: 'soft' | 'mixed') => Promise<GitActionResult>;
  continueOperation: (repoPath: string, op: InProgressOp) => Promise<GitActionResult>;
  abortOperation: (repoPath: string, op: InProgressOp) => Promise<GitActionResult>;
  getRecentDirs: () => Promise<string[]>;
  addRecentDir: (dirPath: string) => Promise<string[]>;
  removeRecentDir: (dirPath: string) => Promise<string[]>;
  openInExplorer: (targetPath: string) => Promise<void>;
  setTheme: (theme: 'dark' | 'light') => Promise<void>;
}

declare global {
  interface Window {
    gitApi: GitApi;
  }
}
