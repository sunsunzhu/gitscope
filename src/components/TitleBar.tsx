import React, { useEffect, useRef, useState } from 'react';
import {
  RefreshCw,
  DownloadCloud,
  UploadCloud,
  ArrowDownToLine,
  ChevronDown,
  GitBranch,
  Search,
  X,
  Layers,
  GitCommitHorizontal,
  Plus,
  ExternalLink,
} from 'lucide-react';
import { BranchInfo, RepoInfo, SearchMode } from '../types/git';

interface TitleBarProps {
  repoInfo: RepoInfo;
  isMultiRepo: boolean;
  activeBranchLabel: string;
  viewAllMode: boolean;
  isCommitGraphView: boolean;
  searchQuery: string;
  searchMode: SearchMode;
  busy: boolean;
  onToggleViewAll: (viewAll: boolean) => void;
  onSearchQueryChange: (q: string) => void;
  onSearchModeChange: (m: SearchMode) => void;
  onSearchSubmit: () => void;
  onClearSearch: () => void;
  onRefresh: () => void;
  onFetch: () => void;
  onPull: (rebase: boolean) => void;
  onPushCurrent: (branch: BranchInfo) => void;
  onNewBranch: () => void;
  onOpenExplorer: () => void;
}

export const TitleBar: React.FC<TitleBarProps> = ({
  repoInfo,
  isMultiRepo,
  activeBranchLabel,
  viewAllMode,
  isCommitGraphView,
  searchQuery,
  searchMode,
  busy,
  onToggleViewAll,
  onSearchQueryChange,
  onSearchModeChange,
  onSearchSubmit,
  onClearSearch,
  onRefresh,
  onFetch,
  onPull,
  onPushCurrent,
  onNewBranch,
  onOpenExplorer,
}) => {
  const [pullMenuOpen, setPullMenuOpen] = useState(false);
  const pullMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!pullMenuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (pullMenuRef.current && !pullMenuRef.current.contains(e.target as Node)) {
        setPullMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onOutside);
    return () => window.removeEventListener('mousedown', onOutside);
  }, [pullMenuOpen]);

  const currentLocalBranch = repoInfo.localBranches.find((b) => b.isCurrent) || null;
  const isUnpublished = currentLocalBranch ? !currentLocalBranch.upstream : false;
  const ahead = currentLocalBranch?.ahead ?? 0;
  const behind = currentLocalBranch?.behind ?? 0;

  return (
    <header className="h-10 px-3 bg-subtle border-b border-line flex items-center gap-2 shrink-0 select-none">
      {/* Sub-repo & branch pill only when inside a multi-repo parent directory */}
      {isMultiRepo && (
        <div className="flex items-center gap-1.5 min-w-0 max-w-[230px] px-2 py-1 rounded-md bg-canvas border border-line">
          <GitBranch className="w-3.5 h-3.5 text-[#3fb950] shrink-0" />
          <span className="text-xs font-semibold text-fg truncate" title={repoInfo.path}>
            {repoInfo.name}
          </span>
          <span className="text-fg-subtle">/</span>
          <span
            style={{ color: 'var(--badge-head-fg)' }}
            className="text-xs font-mono font-medium truncate"
            title={`当前检出 HEAD: ${repoInfo.currentBranch}`}
          >
            {repoInfo.currentBranch}
          </span>
        </div>
      )}

      {/* Single Branch vs All Branches toggle */}
      {isCommitGraphView && (
        <div className="flex items-center bg-canvas p-0.5 rounded-md border border-line shrink-0">
          <button
            type="button"
            onClick={() => onToggleViewAll(false)}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] transition-colors ${
              !viewAllMode
                ? 'bg-muted text-fg font-medium'
                : 'text-fg-muted hover:text-fg'
            }`}
            title="只查看当前选中分支的提交历史"
          >
            <GitCommitHorizontal className="w-3 h-3 text-accent" />
            <span className="max-w-[96px] truncate">{activeBranchLabel}</span>
          </button>
          <button
            type="button"
            onClick={() => onToggleViewAll(true)}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] transition-colors ${
              viewAllMode
                ? 'bg-muted text-fg font-medium'
                : 'text-fg-muted hover:text-fg'
            }`}
            title="显示仓库全部分支的完整拓扑图 (gitk --all)"
          >
            <Layers className="w-3 h-3 text-[#a371f7]" />
            <span>全部分支</span>
          </button>
        </div>
      )}

      {/* Search Bar */}
      {isCommitGraphView && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSearchSubmit();
          }}
          className="flex-1 flex items-center max-w-[360px] ml-auto bg-canvas border border-line focus-within:border-accent rounded-md overflow-hidden"
        >
          <select
            value={searchMode}
            onChange={(e) => onSearchModeChange(e.target.value as SearchMode)}
            className="bg-subtle text-[11px] text-fg-secondary px-2 py-1 border-r border-line focus:outline-none cursor-pointer"
          >
            <option value="all">智能搜索</option>
            <option value="message">提交信息</option>
            <option value="author">作者</option>
            <option value="hash">Hash</option>
            <option value="path">文件路径</option>
          </select>
          <div className="relative flex-1 flex items-center">
            <Search className="w-3.5 h-3.5 text-fg-subtle ml-2 shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchQueryChange(e.target.value)}
              placeholder={
                searchMode === 'path'
                  ? '输入文件路径（字面匹配，回车执行）...'
                  : '搜索提交 (回车执行)...'
              }
              className="w-full px-2 py-1 text-xs bg-transparent text-fg placeholder-fg-subtle focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={onClearSearch}
                className="p-1 text-fg-subtle hover:text-fg"
                title="清空搜索"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </form>
      )}

      {/* Right Action Buttons */}
      <div className={`flex items-center gap-1 shrink-0 ${!isCommitGraphView ? 'ml-auto' : ''}`}>
        <button
          type="button"
          onClick={onNewBranch}
          disabled={busy}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs text-fg-secondary hover:text-fg hover:bg-muted transition-colors disabled:opacity-50"
          title="新建分支"
        >
          <Plus className="w-3.5 h-3.5 text-[#3fb950]" />
          <span className="hidden 2xl:inline">新建分支</span>
        </button>

        {/* Pull button with rebase dropdown */}
        <div ref={pullMenuRef} className="relative flex items-center">
          <button
            type="button"
            onClick={() => onPull(false)}
            disabled={busy || repoInfo.isDetached}
            className="inline-flex items-center gap-1 pl-2 pr-1.5 py-1 rounded-l-md text-xs text-fg-secondary hover:text-fg hover:bg-muted transition-colors disabled:opacity-40"
            title="拉取当前分支远程更新 (git pull)"
          >
            <ArrowDownToLine className="w-3.5 h-3.5 text-accent" />
            <span>Pull</span>
            {behind > 0 && (
              <span className="text-[10px] font-mono px-1 rounded bg-accent-subtle text-accent-link">
                ↓{behind}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setPullMenuOpen((v) => !v)}
            disabled={busy || repoInfo.isDetached}
            className="px-1 py-1 rounded-r-md text-fg-muted hover:text-fg hover:bg-muted transition-colors disabled:opacity-40"
            title="更多 Pull 选项"
          >
            <ChevronDown className="w-3 h-3" />
          </button>

          {pullMenuOpen && (
            <div className="absolute right-0 top-full mt-1 z-50 w-44 py-1 bg-overlay border border-line rounded-lg shadow-xl text-xs text-fg-secondary">
              <button
                type="button"
                onClick={() => {
                  setPullMenuOpen(false);
                  onPull(false);
                }}
                className="w-full px-3 py-1.5 text-left hover:bg-muted"
              >
                Pull (默认 Merge)
              </button>
              <button
                type="button"
                onClick={() => {
                  setPullMenuOpen(false);
                  onPull(true);
                }}
                className="w-full px-3 py-1.5 text-left hover:bg-muted"
              >
                Pull --rebase
              </button>
            </div>
          )}
        </div>

        {/* Push / Publish Branch button */}
        <button
          type="button"
          onClick={() => currentLocalBranch && onPushCurrent(currentLocalBranch)}
          disabled={busy || !currentLocalBranch}
          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors disabled:opacity-40 ${
            isUnpublished
              ? 'bg-[#238636] hover:bg-[#2ea043] text-white'
              : 'text-fg-secondary hover:text-fg hover:bg-muted'
          }`}
          title={
            !currentLocalBranch
              ? '分离 HEAD 状态无法直接推送分支'
              : isUnpublished
              ? `首次将本地分支 ${currentLocalBranch.name} 发布/推送到远程 (git push -u)`
              : `推送当前分支 ${currentLocalBranch.name} 到 ${currentLocalBranch.upstream}`
          }
        >
          <UploadCloud className={`w-3.5 h-3.5 ${isUnpublished ? 'text-white' : 'text-[#3fb950]'}`} />
          <span>{isUnpublished ? '发布分支' : 'Push'}</span>
          {!isUnpublished && ahead > 0 && (
            <span className="text-[10px] font-mono px-1 rounded bg-[#238636]/20 text-[#3fb950]">
              ↑{ahead}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={onFetch}
          disabled={busy}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs text-fg-secondary hover:text-fg hover:bg-muted transition-colors disabled:opacity-50"
          title="拉取远程分支信息 (git fetch --all --prune)"
        >
          <DownloadCloud className="w-3.5 h-3.5 text-accent" />
          <span className="hidden xl:inline">Fetch</span>
        </button>

        <button
          type="button"
          onClick={onOpenExplorer}
          className="p-1.5 rounded-md text-fg-secondary hover:text-fg hover:bg-muted transition-colors"
          title={`在资源管理器中打开 (${repoInfo.path})`}
        >
          <ExternalLink className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={onRefresh}
          disabled={busy}
          className="p-1.5 rounded-md text-fg-secondary hover:text-fg hover:bg-muted transition-colors disabled:opacity-50"
          title="刷新仓库状态 (F5)"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin text-accent' : ''}`} />
        </button>
      </div>
    </header>
  );
};
