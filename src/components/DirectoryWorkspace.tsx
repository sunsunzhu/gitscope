import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Play, XOctagon, FileDiff } from 'lucide-react';
import {
  BlameResult,
  BranchInfo,
  CommitDetail as CommitDetailType,
  CommitSummary,
  FileDiffResult,
  InProgressOp,
  RepoInfo,
  RepoSummary,
  SearchMode,
  StashDetail,
  StashEntry,
  WorkingTreeFile,
  WorkingTreeStatus,
  WORKTREE_BLAME_SENTINEL,
} from '../types/git';
import { TitleBar } from './TitleBar';
import { Sidebar, SidebarSelection } from './Sidebar';
import { CommitGraph } from './CommitGraph';
import { CommitDetail } from './CommitDetail';
import { WorkingTreeView } from './WorkingTreeView';
import { StashView } from './StashView';
import { BlameView } from './BlameView';
import { EmptyState } from './EmptyState';
import { ConfirmModal, CreateBranchModal, CreateStashModal, PushBranchModal } from './Modals';

const COMMIT_PAGE_SIZE = 200;

const OP_LABELS: Record<InProgressOp, string> = {
  merge: '合并 (Merge)',
  'cherry-pick': 'Cherry-pick',
  rebase: '变基 (Rebase)',
  revert: '回滚 (Revert)',
};

export interface TabMetaUpdate {
  dirPath: string | null;
  title: string;
  activeBranch?: string;
  dirtyCount?: number;
  repoCount?: number;
}

interface DirectoryWorkspaceProps {
  tabId: string;
  initialDirPath: string | null;
  isActive: boolean;
  recentDirs: string[];
  onMetaChange: (tabId: string, meta: TabMetaUpdate) => void;
  onRequestOpenDirectory: (tabId: string, dirPath: string) => Promise<boolean>;
  onAddRecentDir: (dirPath: string) => Promise<void>;
  onRemoveRecentDir: (dirPath: string) => Promise<void>;
  onNotify: (text: string, type?: 'info' | 'error') => void;
}

export const DirectoryWorkspace: React.FC<DirectoryWorkspaceProps> = ({
  tabId,
  initialDirPath,
  isActive,
  recentDirs,
  onMetaChange,
  onRequestOpenDirectory,
  onAddRecentDir,
  onRemoveRecentDir,
  onNotify,
}) => {
  // Directory & repo list state
  const [rootPath, setRootPath] = useState<string | null>(null);
  const [emptyScanPath, setEmptyScanPath] = useState<string | null>(null);
  const [repos, setRepos] = useState<RepoSummary[]>([]);
  const [activeRepoPath, setActiveRepoPath] = useState<string | null>(null);

  // Active repo details
  const [repoInfo, setRepoInfo] = useState<RepoInfo | null>(null);
  const [selection, setSelection] = useState<SidebarSelection>({ type: 'all' });
  const [viewAllMode, setViewAllMode] = useState<boolean>(false);

  // Commits & search
  const [commits, setCommits] = useState<CommitSummary[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [commitsLoading, setCommitsLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [appliedSearchQuery, setAppliedSearchQuery] = useState('');
  const [searchMode, setSearchMode] = useState<SearchMode>('all');

  // Selected commit detail & diff
  const [selectedCommitHash, setSelectedCommitHash] = useState<string | null>(null);
  const [commitDetail, setCommitDetail] = useState<CommitDetailType | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [fileDiff, setFileDiff] = useState<FileDiffResult | null>(null);
  const [diffLoading, setDiffLoading] = useState(false);
  const [diffMode, setDiffMode] = useState<'unified' | 'split'>('unified');

  // Working tree state
  const [workingStatus, setWorkingStatus] = useState<WorkingTreeStatus>({ staged: [], unstaged: [] });
  const [workingLoading, setWorkingLoading] = useState(false);
  const [selectedWorkingFile, setSelectedWorkingFile] = useState<WorkingTreeFile | null>(null);
  const [workingDiff, setWorkingDiff] = useState<FileDiffResult | null>(null);
  const [workingDiffLoading, setWorkingDiffLoading] = useState(false);

  // Stash state
  const [stashes, setStashes] = useState<StashEntry[]>([]);
  const [stashesLoading, setStashesLoading] = useState(false);
  const [selectedStashRef, setSelectedStashRef] = useState<string | null>(null);
  const [stashDetail, setStashDetail] = useState<StashDetail | null>(null);
  const [stashDetailLoading, setStashDetailLoading] = useState(false);
  const [selectedStashFile, setSelectedStashFile] = useState<string | null>(null);
  const [stashFileDiff, setStashFileDiff] = useState<FileDiffResult | null>(null);
  const [stashDiffLoading, setStashDiffLoading] = useState(false);

  // Blame state
  const [blameRef, setBlameRef] = useState<string>('HEAD');
  const [blameFiles, setBlameFiles] = useState<string[]>([]);
  const [blameFilesLoading, setBlameFilesLoading] = useState(false);
  const [selectedBlameFile, setSelectedBlameFile] = useState<string | null>(null);
  const [blameResult, setBlameResult] = useState<BlameResult | null>(null);
  const [blameLoading, setBlameLoading] = useState(false);

  // Layout sizes & modals
  const [sidebarWidth, setSidebarWidth] = useState(268);
  const [graphHeightPct, setGraphHeightPct] = useState(48);
  const [busy, setBusy] = useState(false);

  const [createBranchModal, setCreateBranchModal] = useState<{ open: boolean; startPoint: string }>({
    open: false,
    startPoint: 'HEAD',
  });
  const [createStashModalOpen, setCreateStashModalOpen] = useState(false);
  const [pushBranchModal, setPushBranchModal] = useState<{ open: boolean; branch: BranchInfo | null }>({
    open: false,
    branch: null,
  });
  const [confirmModal, setConfirmModal] = useState<{
    open: boolean;
    title: string;
    description: string;
    confirmLabel: string;
    danger: boolean;
    extraCheckboxLabel?: string;
    onConfirm: (extra: boolean) => Promise<void>;
  } | null>(null);

  const mainRightRef = useRef<HTMLDivElement>(null);
  const initializedRef = useRef(false);
  const commitsReqIdRef = useRef(0);
  const repoReqIdRef = useRef(0);
  const workingReqIdRef = useRef(0);
  const stashesReqIdRef = useRef(0);
  const blameFilesReqIdRef = useRef(0);

  const isCommitGraphView =
    selection.type === 'all' || selection.type === 'branch' || selection.type === 'tag';

  // Report tab metadata whenever rootPath / repos / repoInfo changes
  useEffect(() => {
    if (!rootPath) {
      onMetaChange(tabId, {
        dirPath: null,
        title: '新标签页',
        activeBranch: undefined,
        dirtyCount: 0,
        repoCount: 0,
      });
      return;
    }
    const folderName = rootPath.split(/[\\/]/).filter(Boolean).pop() || rootPath;
    const totalDirty =
      repos.length > 1
        ? repos.reduce((sum, r) => sum + r.dirtyCount, 0)
        : repoInfo
        ? repoInfo.stagedCount + repoInfo.unstagedCount + repoInfo.untrackedCount
        : 0;

    onMetaChange(tabId, {
      dirPath: rootPath,
      title: folderName,
      activeBranch: repoInfo?.currentBranch,
      dirtyCount: totalDirty,
      repoCount: repos.length,
    });
  }, [tabId, rootPath, repos, repoInfo, onMetaChange]);

  // Load commits (guarded by request ID to prevent stale out-of-order updates)
  const loadCommits = useCallback(
    async (
      repoPath: string,
      sel: SidebarSelection,
      allMode: boolean,
      query: string,
      mode: SearchMode,
      skip = 0,
      append = false,
      preferredHash?: string
    ) => {
      if (sel.type === 'working' || sel.type === 'stash' || sel.type === 'blame') return;
      const reqId = ++commitsReqIdRef.current;
      if (append) {
        setLoadingMore(true);
      } else {
        setCommitsLoading(true);
      }

      try {
        const useAll = sel.type === 'all' || allMode;
        const targetRef =
          sel.type === 'branch'
            ? sel.branch.name
            : sel.type === 'tag'
            ? sel.tag.name
            : undefined;

        const res = await window.gitApi.getCommits(repoPath, {
          branch: useAll ? undefined : targetRef,
          viewAll: useAll,
          searchQuery: query,
          searchMode: mode,
          limit: COMMIT_PAGE_SIZE,
          skip,
        });

        if (reqId !== commitsReqIdRef.current) return;

        setHasMore(res.hasMore);
        if (append) {
          setCommits((prev) => [...prev, ...res.commits]);
        } else {
          setCommits(res.commits);
          if (preferredHash) {
            setSelectedCommitHash(preferredHash);
          } else if (res.commits.length > 0) {
            let initialHash = res.commits[0].hash;
            if (useAll && sel.type === 'branch') {
              const tip = res.commits.find((c) => c.hash === sel.branch.hash);
              if (tip) initialHash = tip.hash;
            } else if (useAll && sel.type === 'tag') {
              const tip = res.commits.find((c) => c.hash === sel.tag.commitHash);
              if (tip) initialHash = tip.hash;
            }
            setSelectedCommitHash(initialHash);
          } else {
            setSelectedCommitHash(null);
            setCommitDetail(null);
            setSelectedFile(null);
            setFileDiff(null);
          }
        }
      } catch (err: any) {
        if (reqId === commitsReqIdRef.current) {
          onNotify(`加载提交历史失败: ${err.message}`, 'error');
        }
      } finally {
        if (reqId === commitsReqIdRef.current) {
          setCommitsLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [onNotify]
  );

  // Load working tree status
  const loadWorkingStatus = useCallback(
    async (repoPath: string) => {
      const reqId = ++workingReqIdRef.current;
      setWorkingLoading(true);
      try {
        const st = await window.gitApi.getWorkingStatus(repoPath);
        if (reqId !== workingReqIdRef.current) return;
        setWorkingStatus(st);
        const first = st.staged[0] || st.unstaged[0] || null;
        setSelectedWorkingFile((prev) => {
          if (prev) {
            const stillThere = [...st.staged, ...st.unstaged].find(
              (f) => f.path === prev.path && f.staged === prev.staged
            );
            if (stillThere) return stillThere;
          }
          return first;
        });
      } catch (err: any) {
        if (reqId === workingReqIdRef.current) {
          onNotify(`读取工作区状态失败: ${err.message}`, 'error');
        }
      } finally {
        if (reqId === workingReqIdRef.current) {
          setWorkingLoading(false);
        }
      }
    },
    [onNotify]
  );

  // Load stashes list
  const loadStashes = useCallback(
    async (repoPath: string) => {
      const reqId = ++stashesReqIdRef.current;
      setStashesLoading(true);
      try {
        const list = await window.gitApi.getStashes(repoPath);
        if (reqId !== stashesReqIdRef.current) return;
        setStashes(list);
        setSelectedStashRef((prev) => {
          if (prev && list.some((s) => s.ref === prev)) return prev;
          return list[0]?.ref || null;
        });
        if (list.length === 0) {
          setStashDetail(null);
          setSelectedStashFile(null);
          setStashFileDiff(null);
        }
      } catch (err: any) {
        if (reqId === stashesReqIdRef.current) {
          onNotify(`读取 Stash 列表失败: ${err.message}`, 'error');
        }
      } finally {
        if (reqId === stashesReqIdRef.current) {
          setStashesLoading(false);
        }
      }
    },
    [onNotify]
  );

  // Load tracked file list for Blame view
  const loadBlameFiles = useCallback(
    async (repoPath: string, ref: string, preferredFile?: string) => {
      const reqId = ++blameFilesReqIdRef.current;
      setBlameFilesLoading(true);
      try {
        const listRef = ref === WORKTREE_BLAME_SENTINEL ? 'HEAD' : ref;
        const files = await window.gitApi.listFilesAtRef(repoPath, listRef);
        if (reqId !== blameFilesReqIdRef.current) return;
        setBlameFiles(files);
        if (preferredFile) {
          setSelectedBlameFile(preferredFile);
        } else {
          setSelectedBlameFile((prev) => (prev && files.includes(prev) ? prev : files[0] || null));
        }
      } catch (err: any) {
        if (reqId === blameFilesReqIdRef.current) {
          onNotify(`加载仓库文件列表失败: ${err.message}`, 'error');
        }
      } finally {
        if (reqId === blameFilesReqIdRef.current) {
          setBlameFilesLoading(false);
        }
      }
    },
    [onNotify]
  );

  // Load repository info (guarded by request ID)
  const loadRepository = useCallback(
    async (repoPath: string, preserveSelection = false) => {
      const reqId = ++repoReqIdRef.current;
      setBusy(true);
      try {
        const info = await window.gitApi.getRepoInfo(repoPath);
        if (reqId !== repoReqIdRef.current) return;
        setActiveRepoPath(repoPath);
        setRepoInfo(info);

        const dirtyTotal = info.stagedCount + info.unstagedCount + info.untrackedCount;
        setRepos((prev) =>
          prev.map((r) =>
            r.path === repoPath
              ? { ...r, currentBranch: info.currentBranch, isDetached: info.isDetached, dirtyCount: dirtyTotal }
              : r
          )
        );

        let nextSel: SidebarSelection = selection;
        if (!preserveSelection) {
          const currentLocal = info.localBranches.find((b) => b.isCurrent);
          nextSel = currentLocal ? { type: 'branch', branch: currentLocal } : { type: 'all' };
          setSelection(nextSel);
          setViewAllMode(nextSel.type === 'all');
          setSearchQuery('');
          setAppliedSearchQuery('');
          setBlameRef('HEAD');
          setSelectedBlameFile(null);
          setBlameResult(null);
        } else if (selection.type === 'branch') {
          const updatedBranch = (
            selection.branch.isRemote ? info.remoteBranches : info.localBranches
          ).find((b) => b.name === selection.branch.name);
          if (updatedBranch) {
            nextSel = { type: 'branch', branch: updatedBranch };
            setSelection(nextSel);
          } else {
            nextSel = { type: 'all' };
            setSelection(nextSel);
            setViewAllMode(true);
          }
        }

        if (nextSel.type === 'working') {
          await loadWorkingStatus(repoPath);
        } else if (nextSel.type === 'stash') {
          await loadStashes(repoPath);
        } else if (nextSel.type === 'blame') {
          await loadBlameFiles(repoPath, blameRef);
        } else {
          await loadCommits(
            repoPath,
            nextSel,
            preserveSelection ? viewAllMode : nextSel.type === 'all',
            preserveSelection ? appliedSearchQuery : '',
            searchMode
          );
        }
      } catch (err: any) {
        if (reqId === repoReqIdRef.current) {
          onNotify(`打开仓库失败: ${err.message}`, 'error');
        }
      } finally {
        if (reqId === repoReqIdRef.current) {
          setBusy(false);
        }
      }
    },
    [
      appliedSearchQuery,
      blameRef,
      loadBlameFiles,
      loadCommits,
      loadStashes,
      loadWorkingStatus,
      onNotify,
      searchMode,
      selection,
      viewAllMode,
    ]
  );

  const openDirectoryPath = useCallback(
    async (dirPath: string, checkDuplicate = true) => {
      if (checkDuplicate) {
        const shouldContinueInThisTab = await onRequestOpenDirectory(tabId, dirPath);
        if (!shouldContinueInThisTab) return;
      }

      setBusy(true);
      try {
        const result = await window.gitApi.scanDirectory(dirPath);
        if (result.mode === 'empty' || result.repos.length === 0) {
          setEmptyScanPath(dirPath);
          setRootPath(null);
          setRepos([]);
          setActiveRepoPath(null);
          setRepoInfo(null);
          return;
        }

        setEmptyScanPath(null);
        setRootPath(result.rootPath);
        setRepos(result.repos);
        await onAddRecentDir(result.rootPath);
        await loadRepository(result.repos[0].path, false);
      } catch (err: any) {
        onNotify(`扫描目录失败: ${err.message}`, 'error');
      } finally {
        setBusy(false);
      }
    },
    [loadRepository, onAddRecentDir, onNotify, onRequestOpenDirectory, tabId]
  );

  // Auto-open initialDirPath once on mount (used when restoring tabs or opening directly in a new tab)
  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;
    if (initialDirPath) {
      openDirectoryPath(initialDirPath, false);
    }
  }, [initialDirPath, openDirectoryPath]);

  const handleOpenFolder = useCallback(async () => {
    const picked = await window.gitApi.selectDirectory();
    if (picked) {
      await openDirectoryPath(picked, true);
    }
  }, [openDirectoryPath]);

  // Commit detail effect
  useEffect(() => {
    if (!activeRepoPath || !selectedCommitHash || !isCommitGraphView) return;
    let cancelled = false;
    setDetailLoading(true);
    setFileDiff(null);

    window.gitApi
      .getCommitDetail(activeRepoPath, selectedCommitHash)
      .then((detail) => {
        if (cancelled) return;
        setCommitDetail(detail);
        setSelectedFile(detail.files[0]?.path || null);
      })
      .catch((err) => {
        if (!cancelled) onNotify(`加载提交详情失败: ${err.message}`, 'error');
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeRepoPath, selectedCommitHash, isCommitGraphView, onNotify]);

  // Commit file diff effect (passes oldPath for renamed files)
  useEffect(() => {
    if (!activeRepoPath || !selectedCommitHash || !selectedFile || !isCommitGraphView) {
      setFileDiff(null);
      return;
    }
    let cancelled = false;
    setDiffLoading(true);
    const fileMeta = commitDetail?.files.find((f) => f.path === selectedFile);

    window.gitApi
      .getFileDiff(activeRepoPath, selectedCommitHash, selectedFile, fileMeta?.oldPath)
      .then((diff) => {
        if (!cancelled) setFileDiff(diff);
      })
      .catch((err) => {
        if (!cancelled) onNotify(`读取文件 Diff 失败: ${err.message}`, 'error');
      })
      .finally(() => {
        if (!cancelled) setDiffLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeRepoPath, selectedCommitHash, selectedFile, commitDetail, isCommitGraphView, onNotify]);

  // Working tree file diff effect (passes oldPath for staged renames)
  useEffect(() => {
    if (!activeRepoPath || selection.type !== 'working' || !selectedWorkingFile) {
      setWorkingDiff(null);
      return;
    }
    let cancelled = false;
    setWorkingDiffLoading(true);

    window.gitApi
      .getWorkingFileDiff(
        activeRepoPath,
        selectedWorkingFile.path,
        selectedWorkingFile.staged,
        selectedWorkingFile.isUntracked,
        selectedWorkingFile.oldPath
      )
      .then((diff) => {
        if (!cancelled) setWorkingDiff(diff);
      })
      .catch((err) => {
        if (!cancelled) onNotify(`读取工作区 Diff 失败: ${err.message}`, 'error');
      })
      .finally(() => {
        if (!cancelled) setWorkingDiffLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeRepoPath, selection.type, selectedWorkingFile, onNotify]);

  // Stash detail effect
  useEffect(() => {
    if (!activeRepoPath || selection.type !== 'stash' || !selectedStashRef) {
      setStashDetail(null);
      setSelectedStashFile(null);
      setStashFileDiff(null);
      return;
    }
    let cancelled = false;
    setStashDetailLoading(true);
    setStashFileDiff(null);

    window.gitApi
      .getStashDetail(activeRepoPath, selectedStashRef)
      .then((detail) => {
        if (cancelled) return;
        setStashDetail(detail);
        setSelectedStashFile(detail.files[0]?.path || null);
      })
      .catch((err) => {
        if (!cancelled) onNotify(`读取 Stash 详情失败: ${err.message}`, 'error');
      })
      .finally(() => {
        if (!cancelled) setStashDetailLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeRepoPath, selection.type, selectedStashRef, onNotify]);

  // Stash file diff effect
  useEffect(() => {
    if (!activeRepoPath || selection.type !== 'stash' || !selectedStashRef || !selectedStashFile) {
      setStashFileDiff(null);
      return;
    }
    let cancelled = false;
    setStashDiffLoading(true);

    window.gitApi
      .getStashFileDiff(activeRepoPath, selectedStashRef, selectedStashFile)
      .then((diff) => {
        if (!cancelled) setStashFileDiff(diff);
      })
      .catch((err) => {
        if (!cancelled) onNotify(`读取 Stash Diff 失败: ${err.message}`, 'error');
      })
      .finally(() => {
        if (!cancelled) setStashDiffLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeRepoPath, selection.type, selectedStashRef, selectedStashFile, onNotify]);

  // Blame file effect
  useEffect(() => {
    if (!activeRepoPath || selection.type !== 'blame' || !selectedBlameFile) {
      setBlameResult(null);
      return;
    }
    let cancelled = false;
    setBlameLoading(true);

    window.gitApi
      .getFileBlame(activeRepoPath, selectedBlameFile, blameRef)
      .then((res) => {
        if (!cancelled) setBlameResult(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setBlameResult(null);
          onNotify(`执行 Git Blame 失败: ${err.message}`, 'error');
        }
      })
      .finally(() => {
        if (!cancelled) setBlameLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeRepoPath, selection.type, selectedBlameFile, blameRef, onNotify]);

  // F5 refresh only when this tab is active
  useEffect(() => {
    if (!isActive) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F5' && activeRepoPath) {
        e.preventDefault();
        loadRepository(activeRepoPath, true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isActive, activeRepoPath, loadRepository]);

  // Sidebar view switch
  const handleSelectView = (nextSel: SidebarSelection) => {
    setSelection(nextSel);
    if (!activeRepoPath) return;

    if (nextSel.type === 'working') {
      loadWorkingStatus(activeRepoPath);
      return;
    }
    if (nextSel.type === 'stash') {
      loadStashes(activeRepoPath);
      return;
    }
    if (nextSel.type === 'blame') {
      loadBlameFiles(activeRepoPath, blameRef);
      return;
    }
    if (nextSel.type === 'all') {
      setViewAllMode(true);
      loadCommits(activeRepoPath, nextSel, true, appliedSearchQuery, searchMode);
      return;
    }

    if (viewAllMode) {
      const targetHash = nextSel.type === 'branch' ? nextSel.branch.hash : nextSel.tag.commitHash;
      const existsInCurrent = commits.some((c) => c.hash === targetHash);
      if (existsInCurrent && !appliedSearchQuery) {
        setSelectedCommitHash(targetHash);
      } else {
        loadCommits(activeRepoPath, nextSel, true, appliedSearchQuery, searchMode);
      }
    } else {
      loadCommits(activeRepoPath, nextSel, false, appliedSearchQuery, searchMode);
    }
  };

  const handleOpenBlame = (filePath: string, ref: string) => {
    if (!activeRepoPath) return;
    setBlameRef(ref);
    setSelection({ type: 'blame' });
    loadBlameFiles(activeRepoPath, ref, filePath);
  };

  const handleJumpToCommit = (hash: string) => {
    if (!activeRepoPath) return;
    if (!isCommitGraphView) {
      const nextSel: SidebarSelection = { type: 'all' };
      setSelection(nextSel);
      setViewAllMode(true);
      loadCommits(activeRepoPath, nextSel, true, '', searchMode, 0, false, hash);
      return;
    }
    const found = commits.find((c) => c.hash === hash || c.hash.startsWith(hash));
    setSelectedCommitHash(found ? found.hash : hash);
  };

  const handleToggleViewAll = (all: boolean) => {
    setViewAllMode(all);
    if (!activeRepoPath || !isCommitGraphView) return;
    if (!all && selection.type === 'all' && repoInfo) {
      const cur = repoInfo.localBranches.find((b) => b.isCurrent);
      if (cur) {
        const nextSel: SidebarSelection = { type: 'branch', branch: cur };
        setSelection(nextSel);
        loadCommits(activeRepoPath, nextSel, false, appliedSearchQuery, searchMode);
        return;
      }
    }
    loadCommits(activeRepoPath, selection, all, appliedSearchQuery, searchMode);
  };

  const handleSearchSubmit = () => {
    setAppliedSearchQuery(searchQuery);
    if (activeRepoPath && isCommitGraphView) {
      loadCommits(activeRepoPath, selection, viewAllMode, searchQuery, searchMode);
    }
  };

  const handleClearSearch = () => {
    setSearchQuery('');
    setAppliedSearchQuery('');
    if (activeRepoPath && isCommitGraphView) {
      loadCommits(activeRepoPath, selection, viewAllMode, '', searchMode);
    }
  };

  const runGitAction = async (
    fn: () => Promise<{ ok: boolean; message?: string; error?: string }>,
    refreshRepo = true
  ): Promise<boolean> => {
    setBusy(true);
    try {
      const res = await fn();
      if (!res.ok) {
        onNotify(res.error || '操作失败', 'error');
        return false;
      }
      if (res.message) onNotify(res.message, 'info');
      if (refreshRepo && activeRepoPath) {
        await loadRepository(activeRepoPath, true);
      }
      return true;
    } catch (err: any) {
      onNotify(err.message || '操作异常', 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleCheckoutBranch = (branch: BranchInfo) => {
    if (!activeRepoPath) return;
    runGitAction(() => window.gitApi.checkoutBranch(activeRepoPath, branch.name, branch.isRemote));
  };

  const handleDeleteBranch = (branch: BranchInfo) => {
    if (!activeRepoPath) return;
    setConfirmModal({
      open: true,
      title: '删除本地分支',
      description: `确定要删除本地分支 "${branch.name}" 吗？`,
      confirmLabel: '删除分支',
      danger: true,
      extraCheckboxLabel: '强制删除未合并的分支 (git branch -D)',
      onConfirm: async (force) => {
        setConfirmModal(null);
        await runGitAction(() => window.gitApi.deleteBranch(activeRepoPath, branch.name, force));
      },
    });
  };

  const handleResetBranch = (hash: string, mode: 'soft' | 'mixed') => {
    if (!activeRepoPath) return;
    setConfirmModal({
      open: true,
      title: `Reset (${mode}) 确认`,
      description: `将当前分支 HEAD 重置到提交 ${hash.slice(0, 7)}（模式: --${mode}）。\n工作区文件不会被删除，提交历史指针将回退。`,
      confirmLabel: `执行 Reset --${mode}`,
      danger: false,
      onConfirm: async () => {
        setConfirmModal(null);
        await runGitAction(() => window.gitApi.resetBranch(activeRepoPath, hash, mode));
      },
    });
  };

  const handleDiscardWorkingFile = (file: WorkingTreeFile) => {
    if (!activeRepoPath) return;
    setConfirmModal({
      open: true,
      title: '撤销文件修改',
      description: file.isUntracked
        ? `确定要永久删除未跟踪文件 "${file.path}" 吗？此操作无法撤销。`
        : `确定要放弃 "${file.path}" 中所有未暂存的修改吗？此操作无法撤销。`,
      confirmLabel: '确认撤销',
      danger: true,
      onConfirm: async () => {
        setConfirmModal(null);
        await runGitAction(() => window.gitApi.discardFile(activeRepoPath, file.path, file.isUntracked));
      },
    });
  };

  const handleDropStash = (stashRef: string) => {
    if (!activeRepoPath) return;
    setConfirmModal({
      open: true,
      title: '删除 Stash 贮藏',
      description: `确定要永久删除 ${stashRef} 吗？此操作无法撤销。`,
      confirmLabel: '删除 Stash',
      danger: true,
      onConfirm: async () => {
        setConfirmModal(null);
        await runGitAction(() => window.gitApi.dropStash(activeRepoPath, stashRef));
      },
    });
  };

  const handleClearStashes = () => {
    if (!activeRepoPath) return;
    setConfirmModal({
      open: true,
      title: '清空全部 Stash',
      description: `确定要清空全部 ${stashes.length} 条 Stash 贮藏记录吗？此操作无法撤销。`,
      confirmLabel: '清空全部',
      danger: true,
      onConfirm: async () => {
        setConfirmModal(null);
        await runGitAction(() => window.gitApi.clearStashes(activeRepoPath));
      },
    });
  };

  // Resizers
  const startSidebarResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = sidebarWidth;
    const onMove = (ev: MouseEvent) => {
      setSidebarWidth(Math.max(200, Math.min(420, startW + (ev.clientX - startX))));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startVerticalResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const container = mainRightRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const onMove = (ev: MouseEvent) => {
      const pct = ((ev.clientY - rect.top) / rect.height) * 100;
      setGraphHeightPct(Math.max(20, Math.min(78, pct)));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const activeBranchLabel =
    selection.type === 'branch'
      ? selection.branch.name
      : selection.type === 'tag'
      ? `tag: ${selection.tag.name}`
      : repoInfo?.currentBranch || '当前分支';

  return (
    <div className={`${isActive ? 'flex' : 'hidden'} flex-1 flex-col min-h-0 min-w-0`}>
      {/* Per-tab Toolbar (only shown when a repository is loaded in this tab) */}
      {rootPath && repoInfo && (
        <>
          <TitleBar
            repoInfo={repoInfo}
            isMultiRepo={repos.length > 1}
            activeBranchLabel={activeBranchLabel}
            viewAllMode={viewAllMode}
            isCommitGraphView={isCommitGraphView}
            searchQuery={searchQuery}
            searchMode={searchMode}
            busy={busy}
            onToggleViewAll={handleToggleViewAll}
            onSearchQueryChange={setSearchQuery}
            onSearchModeChange={setSearchMode}
            onSearchSubmit={handleSearchSubmit}
            onClearSearch={handleClearSearch}
            onRefresh={() => activeRepoPath && loadRepository(activeRepoPath, true)}
            onFetch={() => activeRepoPath && runGitAction(() => window.gitApi.fetchRepo(activeRepoPath))}
            onPull={(rebase) =>
              activeRepoPath && runGitAction(() => window.gitApi.pullBranch(activeRepoPath, { rebase }))
            }
            onPushCurrent={(branch) => setPushBranchModal({ open: true, branch })}
            onNewBranch={() =>
              setCreateBranchModal({ open: true, startPoint: repoInfo?.currentBranch || 'HEAD' })
            }
            onOpenExplorer={() => activeRepoPath && window.gitApi.openInExplorer(activeRepoPath)}
          />

          {/* In-Progress Merge / Cherry-pick / Rebase / Revert Conflict Banner */}
          {repoInfo.inProgressOp && (
            <div className="px-3 py-1.5 bg-amber-500/15 border-b border-amber-500/40 flex items-center justify-between gap-3 text-xs shrink-0">
              <div className="flex items-center gap-2 text-amber-500 font-medium min-w-0">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span className="truncate">
                  检测到正在进行的 {OP_LABELS[repoInfo.inProgressOp]} 操作（可能存在合并冲突），解决冲突并暂存后可继续或中止。
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => handleSelectView({ type: 'working' })}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-canvas hover:bg-muted text-fg border border-line text-[11px]"
                >
                  <FileDiff className="w-3 h-3 text-amber-500" />
                  查看冲突文件
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    activeRepoPath &&
                    repoInfo.inProgressOp &&
                    runGitAction(() =>
                      window.gitApi.continueOperation(activeRepoPath, repoInfo.inProgressOp!)
                    )
                  }
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#238636] hover:bg-[#2ea043] text-white text-[11px] disabled:opacity-50"
                >
                  <Play className="w-3 h-3" />
                  继续 (Continue)
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    activeRepoPath &&
                    repoInfo.inProgressOp &&
                    setConfirmModal({
                      open: true,
                      title: `中止 ${OP_LABELS[repoInfo.inProgressOp]}`,
                      description: `确定要中止当前的 ${repoInfo.inProgressOp} 操作并恢复到操作前的状态吗？`,
                      confirmLabel: '确认中止 (Abort)',
                      danger: true,
                      onConfirm: async () => {
                        setConfirmModal(null);
                        await runGitAction(() =>
                          window.gitApi.abortOperation(activeRepoPath, repoInfo.inProgressOp!)
                        );
                      },
                    })
                  }
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#da3633] hover:bg-[#f85149] text-white text-[11px] disabled:opacity-50"
                >
                  <XOctagon className="w-3 h-3" />
                  中止 (Abort)
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* Main Content */}
      {!rootPath || !repoInfo ? (
        <EmptyState
          recentDirs={recentDirs}
          emptyScanPath={emptyScanPath}
          onOpenFolder={handleOpenFolder}
          onOpenRecent={(dir) => openDirectoryPath(dir, true)}
          onRemoveRecent={onRemoveRecentDir}
        />
      ) : (
        <div className="flex-1 flex min-h-0">
          {/* Left Sidebar */}
          <Sidebar
            repos={repos}
            activeRepoPath={activeRepoPath}
            repoInfo={repoInfo}
            selection={selection}
            width={sidebarWidth}
            onSelectRepo={(repoPath) => loadRepository(repoPath, false)}
            onSelectView={handleSelectView}
            onCheckoutBranch={handleCheckoutBranch}
            onPushBranch={(branch) => setPushBranchModal({ open: true, branch })}
            onCreateBranchFrom={(startPoint) => setCreateBranchModal({ open: true, startPoint })}
            onDeleteBranch={handleDeleteBranch}
          />

          <div
            onMouseDown={startSidebarResize}
            className="w-1 cursor-col-resize bg-transparent hover:bg-accent/60 transition-colors shrink-0 -ml-0.5 z-10"
          />

          {/* Right Main Workspace */}
          <main ref={mainRightRef} className="flex-1 flex flex-col min-w-0 min-h-0">
            {selection.type === 'working' ? (
              <WorkingTreeView
                status={workingStatus}
                loading={workingLoading}
                selectedFile={selectedWorkingFile}
                fileDiff={workingDiff}
                diffLoading={workingDiffLoading}
                diffMode={diffMode}
                busy={busy}
                onDiffModeChange={setDiffMode}
                onSelectFile={setSelectedWorkingFile}
                onStageFile={(p) => activeRepoPath && runGitAction(() => window.gitApi.stageFile(activeRepoPath, p))}
                onUnstageFile={(p) =>
                  activeRepoPath && runGitAction(() => window.gitApi.unstageFile(activeRepoPath, p))
                }
                onStageAll={() => activeRepoPath && runGitAction(() => window.gitApi.stageAll(activeRepoPath))}
                onUnstageAll={() =>
                  activeRepoPath && runGitAction(() => window.gitApi.unstageAll(activeRepoPath))
                }
                onDiscardFile={handleDiscardWorkingFile}
                onOpenStashModal={() => setCreateStashModalOpen(true)}
                onOpenBlame={(fp) => handleOpenBlame(fp, WORKTREE_BLAME_SENTINEL)}
                onCommit={(msg) =>
                  activeRepoPath
                    ? runGitAction(() => window.gitApi.commitChanges(activeRepoPath, msg))
                    : Promise.resolve(false)
                }
              />
            ) : selection.type === 'stash' ? (
              <StashView
                stashes={stashes}
                loading={stashesLoading}
                selectedStashRef={selectedStashRef}
                stashDetail={stashDetail}
                detailLoading={stashDetailLoading}
                selectedFile={selectedStashFile}
                fileDiff={stashFileDiff}
                diffLoading={stashDiffLoading}
                diffMode={diffMode}
                busy={busy}
                onDiffModeChange={setDiffMode}
                onSelectStash={setSelectedStashRef}
                onSelectFile={setSelectedStashFile}
                onCreateStash={() => setCreateStashModalOpen(true)}
                onApplyStash={(ref) =>
                  activeRepoPath && runGitAction(() => window.gitApi.applyStash(activeRepoPath, ref))
                }
                onPopStash={(ref) =>
                  activeRepoPath && runGitAction(() => window.gitApi.popStash(activeRepoPath, ref))
                }
                onDropStash={handleDropStash}
                onClearStashes={handleClearStashes}
              />
            ) : selection.type === 'blame' ? (
              <BlameView
                files={blameFiles}
                filesLoading={blameFilesLoading}
                activeRef={blameRef}
                localBranches={repoInfo.localBranches}
                selectedFile={selectedBlameFile}
                blame={blameResult}
                blameLoading={blameLoading}
                onSelectFile={setSelectedBlameFile}
                onChangeRef={(nextRef) => {
                  setBlameRef(nextRef);
                  if (activeRepoPath) {
                    loadBlameFiles(activeRepoPath, nextRef, selectedBlameFile || undefined);
                  }
                }}
                onJumpToCommit={handleJumpToCommit}
              />
            ) : (
              <>
                <div style={{ height: `${graphHeightPct}%` }} className="min-h-0 flex flex-col">
                  <CommitGraph
                    commits={commits}
                    selectedHash={selectedCommitHash}
                    loading={commitsLoading}
                    loadingMore={loadingMore}
                    hasMore={hasMore}
                    onSelectCommit={setSelectedCommitHash}
                    onLoadMore={() => {
                      if (activeRepoPath) {
                        loadCommits(
                          activeRepoPath,
                          selection,
                          viewAllMode,
                          appliedSearchQuery,
                          searchMode,
                          commits.length,
                          true
                        );
                      }
                    }}
                    onCreateBranch={(hash) => setCreateBranchModal({ open: true, startPoint: hash })}
                    onCheckoutCommit={(hash) =>
                      activeRepoPath && runGitAction(() => window.gitApi.checkoutCommit(activeRepoPath, hash))
                    }
                    onCherryPick={(hash) =>
                      activeRepoPath && runGitAction(() => window.gitApi.cherryPick(activeRepoPath, hash))
                    }
                    onResetBranch={handleResetBranch}
                    onNotify={(m) => onNotify(m, 'info')}
                  />
                </div>

                <div
                  onMouseDown={startVerticalResize}
                  className="h-1.5 cursor-row-resize bg-subtle border-y border-line hover:bg-accent/60 transition-colors shrink-0"
                />

                <div className="flex-1 min-h-0 flex flex-col">
                  <CommitDetail
                    detail={commitDetail}
                    loading={detailLoading}
                    selectedFile={selectedFile}
                    fileDiff={fileDiff}
                    diffLoading={diffLoading}
                    diffMode={diffMode}
                    onDiffModeChange={setDiffMode}
                    onSelectFile={setSelectedFile}
                    onJumpToCommit={handleJumpToCommit}
                    onOpenBlame={handleOpenBlame}
                    onNotify={(m) => onNotify(m, 'info')}
                  />
                </div>
              </>
            )}
          </main>
        </div>
      )}

      {/* Create Branch Modal */}
      <CreateBranchModal
        open={createBranchModal.open}
        startPoint={createBranchModal.startPoint}
        onClose={() => setCreateBranchModal({ open: false, startPoint: 'HEAD' })}
        onConfirm={async (branchName, startPoint, checkoutAfter) => {
          if (!activeRepoPath) return;
          const ok = await runGitAction(() =>
            window.gitApi.createBranch(activeRepoPath, branchName, startPoint, checkoutAfter)
          );
          if (ok) {
            setCreateBranchModal({ open: false, startPoint: 'HEAD' });
          }
        }}
      />

      {/* Create Stash Modal */}
      <CreateStashModal
        open={createStashModalOpen}
        onClose={() => setCreateStashModalOpen(false)}
        onConfirm={async (message, includeUntracked) => {
          if (!activeRepoPath) return;
          const ok = await runGitAction(() =>
            window.gitApi.createStash(activeRepoPath, message, includeUntracked)
          );
          if (ok) {
            setCreateStashModalOpen(false);
          }
        }}
      />

      {/* Push / Publish Branch Modal */}
      <PushBranchModal
        open={pushBranchModal.open}
        branch={pushBranchModal.branch}
        remotes={repoInfo?.remotes ?? []}
        onClose={() => setPushBranchModal({ open: false, branch: null })}
        onConfirm={async (branchName, options) => {
          if (!activeRepoPath) return;
          const ok = await runGitAction(() =>
            window.gitApi.pushBranch(activeRepoPath, branchName, options)
          );
          if (ok) {
            setPushBranchModal({ open: false, branch: null });
          }
        }}
      />

      {/* Confirm Action Modal */}
      {confirmModal && (
        <ConfirmModal
          open={confirmModal.open}
          title={confirmModal.title}
          description={confirmModal.description}
          confirmLabel={confirmModal.confirmLabel}
          danger={confirmModal.danger}
          extraCheckboxLabel={confirmModal.extraCheckboxLabel}
          onClose={() => setConfirmModal(null)}
          onConfirm={confirmModal.onConfirm}
        />
      )}
    </div>
  );
};
