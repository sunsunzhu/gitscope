import { contextBridge, ipcRenderer } from 'electron';
import type { InProgressOp } from './gitService';

interface GetCommitsOpts {
  branch?: string;
  viewAll: boolean;
  searchQuery?: string;
  searchMode?: 'all' | 'message' | 'author' | 'hash' | 'path';
  limit?: number;
  skip?: number;
}

interface PushBranchOpts {
  remote?: string;
  remoteBranch?: string;
  setUpstream?: boolean;
  forceWithLease?: boolean;
}

interface PullBranchOpts {
  rebase?: boolean;
}

const gitApi = {
  selectDirectory: () => ipcRenderer.invoke('dialog:selectDirectory'),
  scanDirectory: (dirPath: string) => ipcRenderer.invoke('git:scanDirectory', dirPath),
  getRepoInfo: (repoPath: string) => ipcRenderer.invoke('git:getRepoInfo', repoPath),
  getCommits: (repoPath: string, options: GetCommitsOpts) =>
    ipcRenderer.invoke('git:getCommits', repoPath, options),
  getCommitDetail: (repoPath: string, hash: string) =>
    ipcRenderer.invoke('git:getCommitDetail', repoPath, hash),
  getFileDiff: (repoPath: string, hash: string, filePath: string, oldPath?: string) =>
    ipcRenderer.invoke('git:getFileDiff', repoPath, hash, filePath, oldPath),
  getWorkingStatus: (repoPath: string) => ipcRenderer.invoke('git:getWorkingStatus', repoPath),
  getWorkingFileDiff: (
    repoPath: string,
    filePath: string,
    staged: boolean,
    isUntracked: boolean,
    oldPath?: string
  ) => ipcRenderer.invoke('git:getWorkingFileDiff', repoPath, filePath, staged, isUntracked, oldPath),
  getStashes: (repoPath: string) => ipcRenderer.invoke('git:getStashes', repoPath),
  getStashDetail: (repoPath: string, stashRef: string) =>
    ipcRenderer.invoke('git:getStashDetail', repoPath, stashRef),
  getStashFileDiff: (repoPath: string, stashRef: string, filePath: string) =>
    ipcRenderer.invoke('git:getStashFileDiff', repoPath, stashRef, filePath),
  createStash: (repoPath: string, message?: string, includeUntracked?: boolean) =>
    ipcRenderer.invoke('git:createStash', repoPath, message, includeUntracked),
  applyStash: (repoPath: string, stashRef: string) =>
    ipcRenderer.invoke('git:applyStash', repoPath, stashRef),
  popStash: (repoPath: string, stashRef: string) =>
    ipcRenderer.invoke('git:popStash', repoPath, stashRef),
  dropStash: (repoPath: string, stashRef: string) =>
    ipcRenderer.invoke('git:dropStash', repoPath, stashRef),
  clearStashes: (repoPath: string) => ipcRenderer.invoke('git:clearStashes', repoPath),
  listFilesAtRef: (repoPath: string, ref?: string) =>
    ipcRenderer.invoke('git:listFilesAtRef', repoPath, ref),
  getFileBlame: (repoPath: string, filePath: string, ref?: string) =>
    ipcRenderer.invoke('git:getFileBlame', repoPath, filePath, ref),
  checkoutBranch: (repoPath: string, branchName: string, isRemote: boolean) =>
    ipcRenderer.invoke('git:checkoutBranch', repoPath, branchName, isRemote),
  checkoutCommit: (repoPath: string, hash: string) =>
    ipcRenderer.invoke('git:checkoutCommit', repoPath, hash),
  createBranch: (repoPath: string, branchName: string, startPoint?: string, checkoutAfter?: boolean) =>
    ipcRenderer.invoke('git:createBranch', repoPath, branchName, startPoint, checkoutAfter),
  deleteBranch: (repoPath: string, branchName: string, force?: boolean) =>
    ipcRenderer.invoke('git:deleteBranch', repoPath, branchName, force),
  fetchRepo: (repoPath: string) => ipcRenderer.invoke('git:fetchRepo', repoPath),
  pushBranch: (repoPath: string, branchName: string, options?: PushBranchOpts) =>
    ipcRenderer.invoke('git:pushBranch', repoPath, branchName, options),
  pullBranch: (repoPath: string, options?: PullBranchOpts) =>
    ipcRenderer.invoke('git:pullBranch', repoPath, options),
  stageFile: (repoPath: string, filePath: string) => ipcRenderer.invoke('git:stageFile', repoPath, filePath),
  unstageFile: (repoPath: string, filePath: string) =>
    ipcRenderer.invoke('git:unstageFile', repoPath, filePath),
  stageAll: (repoPath: string) => ipcRenderer.invoke('git:stageAll', repoPath),
  unstageAll: (repoPath: string) => ipcRenderer.invoke('git:unstageAll', repoPath),
  discardFile: (repoPath: string, filePath: string, isUntracked: boolean) =>
    ipcRenderer.invoke('git:discardFile', repoPath, filePath, isUntracked),
  commitChanges: (repoPath: string, message: string) =>
    ipcRenderer.invoke('git:commitChanges', repoPath, message),
  cherryPick: (repoPath: string, hash: string) => ipcRenderer.invoke('git:cherryPick', repoPath, hash),
  resetBranch: (repoPath: string, hash: string, mode: 'soft' | 'mixed') =>
    ipcRenderer.invoke('git:resetBranch', repoPath, hash, mode),
  continueOperation: (repoPath: string, op: InProgressOp) =>
    ipcRenderer.invoke('git:continueOperation', repoPath, op),
  abortOperation: (repoPath: string, op: InProgressOp) =>
    ipcRenderer.invoke('git:abortOperation', repoPath, op),
  getRecentDirs: () => ipcRenderer.invoke('app:getRecentDirs'),
  addRecentDir: (dirPath: string) => ipcRenderer.invoke('app:addRecentDir', dirPath),
  removeRecentDir: (dirPath: string) => ipcRenderer.invoke('app:removeRecentDir', dirPath),
  openInExplorer: (targetPath: string) => ipcRenderer.invoke('app:openInExplorer', targetPath),
  setTheme: (theme: 'dark' | 'light') => ipcRenderer.invoke('app:setTheme', theme),
};

contextBridge.exposeInMainWorld('gitApi', gitApi);
