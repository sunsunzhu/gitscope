import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron';
import fs from 'fs/promises';
import path from 'path';
import { pathToFileURL } from 'url';
import * as gitService from './gitService';
import type { InProgressOp } from './gitService';

let mainWindow: BrowserWindow | null = null;

// Track directories explicitly authorized by the user (native picker, persisted recents, or scanned child repos)
const authorizedRoots = new Set<string>();
const authorizedRepos = new Set<string>();

function normKey(p: string): string {
  const resolved = path.resolve(p);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function authorizeRoot(dirPath: string) {
  authorizedRoots.add(normKey(dirPath));
}

function authorizeRepo(repoPath: string) {
  authorizedRepos.add(normKey(repoPath));
}

function assertNonEmptyString(val: unknown, name: string): string {
  if (typeof val !== 'string' || !val.trim()) {
    throw new Error(`Invalid parameter: ${name}`);
  }
  return val;
}

async function assertDirectoryExists(targetPath: string): Promise<string> {
  const resolved = path.resolve(targetPath);
  const stat = await fs.stat(resolved);
  if (!stat.isDirectory()) {
    throw new Error('Target path is not a directory');
  }
  return resolved;
}

async function assertAuthorizedRoot(dirPath: unknown): Promise<string> {
  const raw = assertNonEmptyString(dirPath, 'dirPath');
  const resolved = await assertDirectoryExists(raw);
  const key = normKey(resolved);
  if (!authorizedRoots.has(key) && !authorizedRepos.has(key)) {
    throw new Error('Directory has not been authorized by the user');
  }
  return resolved;
}

async function assertAuthorizedRepo(repoPath: unknown): Promise<string> {
  const raw = assertNonEmptyString(repoPath, 'repoPath');
  const resolved = await assertDirectoryExists(raw);
  const key = normKey(resolved);
  if (authorizedRepos.has(key) || authorizedRoots.has(key)) {
    return resolved;
  }
  // Allow subdirectories of an authorized root
  for (const rootKey of authorizedRoots) {
    const prefix = rootKey.endsWith(path.sep) ? rootKey : rootKey + path.sep;
    if (key.startsWith(prefix)) {
      authorizedRepos.add(key);
      return resolved;
    }
  }
  throw new Error('Repository path is not authorized');
}

function getRecentFilePath() {
  return path.join(app.getPath('userData'), 'recent-dirs.json');
}

async function readRecentDirs(): Promise<string[]> {
  try {
    const raw = await fs.readFile(getRecentFilePath(), 'utf8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const valid = parsed.filter((x): x is string => typeof x === 'string').slice(0, 12);
      for (const dir of valid) {
        authorizeRoot(dir);
      }
      return valid;
    }
  } catch {
    // ignore
  }
  return [];
}

async function writeRecentDirs(dirs: string[]): Promise<string[]> {
  const unique = Array.from(new Set(dirs)).slice(0, 12);
  try {
    await fs.writeFile(getRecentFilePath(), JSON.stringify(unique, null, 2), 'utf8');
  } catch {
    // ignore
  }
  return unique;
}

function getTitleBarOverlay(theme: 'dark' | 'light') {
  return theme === 'light'
    ? { color: '#ffffff', symbolColor: '#1f2328', height: 35 }
    : { color: '#0d1117', symbolColor: '#e6edf3', height: 35 };
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: '#0d1117',
    titleBarStyle: 'hidden',
    titleBarOverlay: getTitleBarOverlay('dark'),
    icon: path.join(__dirname, '../build/icon.png'),
    title: 'GitScope — Git 分支与提交拓扑工具',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  Menu.setApplicationMenu(null);

  // Block opening arbitrary new windows from the renderer
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  const prodIndexPath = path.join(__dirname, '../dist/index.html');
  const prodIndexUrl = pathToFileURL(prodIndexPath).href.toLowerCase();
  const allowedDevOrigin = devServerUrl ? new URL(devServerUrl).origin : null;

  // Block ALL navigations except our exact app entry (prevents loading other local file:// HTML)
  mainWindow.webContents.on('will-navigate', (event, navUrl) => {
    try {
      const parsed = new URL(navUrl);
      if (devServerUrl && allowedDevOrigin) {
        if (parsed.origin !== allowedDevOrigin) event.preventDefault();
      } else {
        const normalizedTarget = `${parsed.protocol}//${parsed.pathname}`.toLowerCase();
        const normalizedExpected = new URL(prodIndexUrl);
        const expectedBase = `${normalizedExpected.protocol}//${normalizedExpected.pathname}`.toLowerCase();
        if (parsed.protocol !== 'file:' || normalizedTarget !== expectedBase) {
          event.preventDefault();
        }
      }
    } catch {
      event.preventDefault();
    }
  });

  if (devServerUrl) {
    mainWindow.loadURL(devServerUrl);
  } else {
    mainWindow.loadFile(prodIndexPath);
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerIpcHandlers() {
  ipcMain.handle('dialog:selectDirectory', async () => {
    if (!mainWindow) return null;
    const result = await dialog.showOpenDialog(mainWindow, {
      title: '选择 Git 仓库或包含多个仓库的目录',
      properties: ['openDirectory'],
    });
    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    const chosen = path.resolve(result.filePaths[0]);
    authorizeRoot(chosen);
    return chosen;
  });

  ipcMain.handle('git:scanDirectory', async (_e, dirPath: unknown) => {
    const safeDir = await assertAuthorizedRoot(dirPath);
    const result = await gitService.scanDirectory(safeDir);
    if (result.rootPath) authorizeRoot(result.rootPath);
    for (const r of result.repos) {
      authorizeRepo(r.path);
    }
    return result;
  });

  ipcMain.handle('git:getRepoInfo', async (_e, repoPath: unknown) => {
    const safeRepo = await assertAuthorizedRepo(repoPath);
    return gitService.getRepoInfo(safeRepo);
  });

  ipcMain.handle(
    'git:getCommits',
    async (
      _e,
      repoPath: unknown,
      options: {
        branch?: string;
        viewAll: boolean;
        searchQuery?: string;
        searchMode?: 'all' | 'message' | 'author' | 'hash' | 'path';
        limit?: number;
        skip?: number;
      }
    ) => {
      const safeRepo = await assertAuthorizedRepo(repoPath);
      return gitService.getCommits(safeRepo, {
        branch: typeof options?.branch === 'string' ? options.branch : undefined,
        viewAll: Boolean(options?.viewAll),
        searchQuery: typeof options?.searchQuery === 'string' ? options.searchQuery : undefined,
        searchMode: options?.searchMode,
        limit: typeof options?.limit === 'number' ? options.limit : undefined,
        skip: typeof options?.skip === 'number' ? options.skip : undefined,
      });
    }
  );

  ipcMain.handle('git:getCommitDetail', async (_e, repoPath: unknown, hash: unknown) => {
    const safeRepo = await assertAuthorizedRepo(repoPath);
    return gitService.getCommitDetail(safeRepo, assertNonEmptyString(hash, 'hash'));
  });

  ipcMain.handle(
    'git:getFileDiff',
    async (_e, repoPath: unknown, hash: unknown, filePath: unknown, oldPath?: unknown) => {
      const safeRepo = await assertAuthorizedRepo(repoPath);
      return gitService.getFileDiff(
        safeRepo,
        assertNonEmptyString(hash, 'hash'),
        assertNonEmptyString(filePath, 'filePath'),
        typeof oldPath === 'string' ? oldPath : undefined
      );
    }
  );

  ipcMain.handle('git:getWorkingStatus', async (_e, repoPath: unknown) => {
    const safeRepo = await assertAuthorizedRepo(repoPath);
    return gitService.getWorkingStatus(safeRepo);
  });

  ipcMain.handle(
    'git:getWorkingFileDiff',
    async (
      _e,
      repoPath: unknown,
      filePath: unknown,
      staged: unknown,
      isUntracked: unknown,
      oldPath?: unknown
    ) => {
      const safeRepo = await assertAuthorizedRepo(repoPath);
      return gitService.getWorkingFileDiff(
        safeRepo,
        assertNonEmptyString(filePath, 'filePath'),
        Boolean(staged),
        Boolean(isUntracked),
        typeof oldPath === 'string' ? oldPath : undefined
      );
    }
  );

  ipcMain.handle('git:getStashes', async (_e, repoPath: unknown) => {
    const safeRepo = await assertAuthorizedRepo(repoPath);
    return gitService.getStashes(safeRepo);
  });

  ipcMain.handle('git:getStashDetail', async (_e, repoPath: unknown, stashRef: unknown) => {
    const safeRepo = await assertAuthorizedRepo(repoPath);
    return gitService.getStashDetail(safeRepo, assertNonEmptyString(stashRef, 'stashRef'));
  });

  ipcMain.handle(
    'git:getStashFileDiff',
    async (_e, repoPath: unknown, stashRef: unknown, filePath: unknown) => {
      const safeRepo = await assertAuthorizedRepo(repoPath);
      return gitService.getStashFileDiff(
        safeRepo,
        assertNonEmptyString(stashRef, 'stashRef'),
        assertNonEmptyString(filePath, 'filePath')
      );
    }
  );

  ipcMain.handle(
    'git:createStash',
    async (_e, repoPath: unknown, message?: unknown, includeUntracked?: unknown) => {
      const safeRepo = await assertAuthorizedRepo(repoPath);
      return gitService.createStash(
        safeRepo,
        typeof message === 'string' ? message : undefined,
        typeof includeUntracked === 'boolean' ? includeUntracked : true
      );
    }
  );

  ipcMain.handle('git:applyStash', async (_e, repoPath: unknown, stashRef: unknown) => {
    const safeRepo = await assertAuthorizedRepo(repoPath);
    return gitService.applyStash(safeRepo, assertNonEmptyString(stashRef, 'stashRef'));
  });

  ipcMain.handle('git:popStash', async (_e, repoPath: unknown, stashRef: unknown) => {
    const safeRepo = await assertAuthorizedRepo(repoPath);
    return gitService.popStash(safeRepo, assertNonEmptyString(stashRef, 'stashRef'));
  });

  ipcMain.handle('git:dropStash', async (_e, repoPath: unknown, stashRef: unknown) => {
    const safeRepo = await assertAuthorizedRepo(repoPath);
    return gitService.dropStash(safeRepo, assertNonEmptyString(stashRef, 'stashRef'));
  });

  ipcMain.handle('git:clearStashes', async (_e, repoPath: unknown) => {
    const safeRepo = await assertAuthorizedRepo(repoPath);
    return gitService.clearStashes(safeRepo);
  });

  ipcMain.handle('git:listFilesAtRef', async (_e, repoPath: unknown, ref?: unknown) => {
    const safeRepo = await assertAuthorizedRepo(repoPath);
    return gitService.listFilesAtRef(safeRepo, typeof ref === 'string' ? ref : undefined);
  });

  ipcMain.handle('git:getFileBlame', async (_e, repoPath: unknown, filePath: unknown, ref?: unknown) => {
    const safeRepo = await assertAuthorizedRepo(repoPath);
    return gitService.getFileBlame(
      safeRepo,
      assertNonEmptyString(filePath, 'filePath'),
      typeof ref === 'string' ? ref : undefined
    );
  });

  ipcMain.handle(
    'git:checkoutBranch',
    async (_e, repoPath: unknown, branchName: unknown, isRemote: unknown) => {
      const safeRepo = await assertAuthorizedRepo(repoPath);
      return gitService.checkoutBranch(
        safeRepo,
        assertNonEmptyString(branchName, 'branchName'),
        Boolean(isRemote)
      );
    }
  );

  ipcMain.handle('git:checkoutCommit', async (_e, repoPath: unknown, hash: unknown) => {
    const safeRepo = await assertAuthorizedRepo(repoPath);
    return gitService.checkoutCommit(safeRepo, assertNonEmptyString(hash, 'hash'));
  });

  ipcMain.handle(
    'git:createBranch',
    async (
      _e,
      repoPath: unknown,
      branchName: unknown,
      startPoint?: unknown,
      checkoutAfter?: unknown
    ) => {
      const safeRepo = await assertAuthorizedRepo(repoPath);
      return gitService.createBranch(
        safeRepo,
        assertNonEmptyString(branchName, 'branchName'),
        typeof startPoint === 'string' ? startPoint : undefined,
        typeof checkoutAfter === 'boolean' ? checkoutAfter : true
      );
    }
  );

  ipcMain.handle(
    'git:deleteBranch',
    async (_e, repoPath: unknown, branchName: unknown, force?: unknown) => {
      const safeRepo = await assertAuthorizedRepo(repoPath);
      return gitService.deleteBranch(
        safeRepo,
        assertNonEmptyString(branchName, 'branchName'),
        Boolean(force)
      );
    }
  );

  ipcMain.handle('git:fetchRepo', async (_e, repoPath: unknown) => {
    const safeRepo = await assertAuthorizedRepo(repoPath);
    return gitService.fetchRepo(safeRepo);
  });

  ipcMain.handle(
    'git:pushBranch',
    async (
      _e,
      repoPath: unknown,
      branchName: unknown,
      options?: {
        remote?: string;
        remoteBranch?: string;
        setUpstream?: boolean;
        forceWithLease?: boolean;
      }
    ) => {
      const safeRepo = await assertAuthorizedRepo(repoPath);
      return gitService.pushBranch(safeRepo, assertNonEmptyString(branchName, 'branchName'), {
        remote: typeof options?.remote === 'string' ? options.remote : undefined,
        remoteBranch: typeof options?.remoteBranch === 'string' ? options.remoteBranch : undefined,
        setUpstream: Boolean(options?.setUpstream),
        forceWithLease: Boolean(options?.forceWithLease),
      });
    }
  );

  ipcMain.handle('git:pullBranch', async (_e, repoPath: unknown, options?: { rebase?: boolean }) => {
    const safeRepo = await assertAuthorizedRepo(repoPath);
    return gitService.pullBranch(safeRepo, { rebase: Boolean(options?.rebase) });
  });

  ipcMain.handle('git:stageFile', async (_e, repoPath: unknown, filePath: unknown) => {
    const safeRepo = await assertAuthorizedRepo(repoPath);
    return gitService.stageFile(safeRepo, assertNonEmptyString(filePath, 'filePath'));
  });

  ipcMain.handle('git:unstageFile', async (_e, repoPath: unknown, filePath: unknown) => {
    const safeRepo = await assertAuthorizedRepo(repoPath);
    return gitService.unstageFile(safeRepo, assertNonEmptyString(filePath, 'filePath'));
  });

  ipcMain.handle('git:stageAll', async (_e, repoPath: unknown) => {
    const safeRepo = await assertAuthorizedRepo(repoPath);
    return gitService.stageAll(safeRepo);
  });

  ipcMain.handle('git:unstageAll', async (_e, repoPath: unknown) => {
    const safeRepo = await assertAuthorizedRepo(repoPath);
    return gitService.unstageAll(safeRepo);
  });

  ipcMain.handle(
    'git:discardFile',
    async (_e, repoPath: unknown, filePath: unknown, isUntracked: unknown) => {
      const safeRepo = await assertAuthorizedRepo(repoPath);
      return gitService.discardFile(
        safeRepo,
        assertNonEmptyString(filePath, 'filePath'),
        Boolean(isUntracked)
      );
    }
  );

  ipcMain.handle('git:commitChanges', async (_e, repoPath: unknown, message: unknown) => {
    const safeRepo = await assertAuthorizedRepo(repoPath);
    return gitService.commitChanges(safeRepo, assertNonEmptyString(message, 'message'));
  });

  ipcMain.handle('git:cherryPick', async (_e, repoPath: unknown, hash: unknown) => {
    const safeRepo = await assertAuthorizedRepo(repoPath);
    return gitService.cherryPick(safeRepo, assertNonEmptyString(hash, 'hash'));
  });

  ipcMain.handle(
    'git:resetBranch',
    async (_e, repoPath: unknown, hash: unknown, mode: unknown) => {
      const safeRepo = await assertAuthorizedRepo(repoPath);
      const safeMode = mode === 'soft' ? 'soft' : mode === 'mixed' ? 'mixed' : null;
      if (!safeMode) throw new Error('Invalid reset mode');
      return gitService.resetBranch(safeRepo, assertNonEmptyString(hash, 'hash'), safeMode);
    }
  );

  ipcMain.handle('git:continueOperation', async (_e, repoPath: unknown, op: unknown) => {
    const safeRepo = await assertAuthorizedRepo(repoPath);
    return gitService.continueOperation(safeRepo, assertNonEmptyString(op, 'op') as InProgressOp);
  });

  ipcMain.handle('git:abortOperation', async (_e, repoPath: unknown, op: unknown) => {
    const safeRepo = await assertAuthorizedRepo(repoPath);
    return gitService.abortOperation(safeRepo, assertNonEmptyString(op, 'op') as InProgressOp);
  });

  ipcMain.handle('app:getRecentDirs', () => readRecentDirs());

  ipcMain.handle('app:addRecentDir', async (_e, dirPath: unknown) => {
    const safeDir = await assertAuthorizedRoot(dirPath);
    const existing = await readRecentDirs();
    return writeRecentDirs([safeDir, ...existing.filter((d) => d !== safeDir)]);
  });

  ipcMain.handle('app:removeRecentDir', async (_e, dirPath: unknown) => {
    const raw = assertNonEmptyString(dirPath, 'dirPath');
    const existing = await readRecentDirs();
    return writeRecentDirs(existing.filter((d) => d !== raw));
  });

  // Only allow opening already-authorized directories (never arbitrary files or .exe)
  ipcMain.handle('app:openInExplorer', async (_e, targetPath: unknown) => {
    const safeDir = await assertAuthorizedRepo(targetPath);
    await shell.openPath(safeDir);
  });

  ipcMain.handle('app:setTheme', (_e, theme: unknown) => {
    const mode = theme === 'light' ? 'light' : 'dark';
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setBackgroundColor(mode === 'light' ? '#ffffff' : '#0d1117');
      if (typeof mainWindow.setTitleBarOverlay === 'function') {
        mainWindow.setTitleBarOverlay(getTitleBarOverlay(mode));
      }
    }
  });
}

// Single-instance lock so double-clicking .exe focuses existing window
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    // Pre-authorize persisted recent directories on startup (so restored tabs can scan immediately)
    await readRecentDirs();
    registerIpcHandlers();
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
      }
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
