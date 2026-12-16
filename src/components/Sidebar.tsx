import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  GitBranch,
  Globe,
  Tag,
  Layers,
  FolderGit2,
  FileDiff,
  Check,
  Plus,
  Trash2,
  ArrowRightLeft,
  Search,
  Archive,
  History,
  UploadCloud,
} from 'lucide-react';
import { BranchInfo, RepoInfo, RepoSummary, TagInfo } from '../types/git';

export type SidebarSelection =
  | { type: 'all' }
  | { type: 'working' }
  | { type: 'stash' }
  | { type: 'blame' }
  | { type: 'branch'; branch: BranchInfo }
  | { type: 'tag'; tag: TagInfo };

interface SidebarProps {
  repos: RepoSummary[];
  activeRepoPath: string | null;
  repoInfo: RepoInfo | null;
  selection: SidebarSelection;
  width: number;
  onSelectRepo: (repoPath: string) => void;
  onSelectView: (selection: SidebarSelection) => void;
  onCheckoutBranch: (branch: BranchInfo) => void;
  onPushBranch: (branch: BranchInfo) => void;
  onCreateBranchFrom: (startPoint: string) => void;
  onDeleteBranch: (branch: BranchInfo) => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  repos,
  activeRepoPath,
  repoInfo,
  selection,
  width,
  onSelectRepo,
  onSelectView,
  onCheckoutBranch,
  onPushBranch,
  onCreateBranchFrom,
  onDeleteBranch,
}) => {
  const [filter, setFilter] = useState('');
  const [reposOpen, setReposOpen] = useState(true);
  const [localOpen, setLocalOpen] = useState(true);
  const [remoteOpen, setRemoteOpen] = useState(true);
  const [tagsOpen, setTagsOpen] = useState(false);

  const lowerFilter = filter.trim().toLowerCase();

  const filteredRepos = useMemo(() => {
    if (!lowerFilter) return repos;
    return repos.filter(
      (r) =>
        r.name.toLowerCase().includes(lowerFilter) ||
        r.relativePath.toLowerCase().includes(lowerFilter)
    );
  }, [repos, lowerFilter]);

  const filteredLocal = useMemo(() => {
    if (!repoInfo) return [];
    if (!lowerFilter) return repoInfo.localBranches;
    return repoInfo.localBranches.filter((b) => b.name.toLowerCase().includes(lowerFilter));
  }, [repoInfo, lowerFilter]);

  const filteredRemote = useMemo(() => {
    if (!repoInfo) return [];
    if (!lowerFilter) return repoInfo.remoteBranches;
    return repoInfo.remoteBranches.filter((b) => b.name.toLowerCase().includes(lowerFilter));
  }, [repoInfo, lowerFilter]);

  const filteredTags = useMemo(() => {
    if (!repoInfo) return [];
    if (!lowerFilter) return repoInfo.tags;
    return repoInfo.tags.filter((t) => t.name.toLowerCase().includes(lowerFilter));
  }, [repoInfo, lowerFilter]);

  const dirtyTotal = repoInfo
    ? repoInfo.stagedCount + repoInfo.unstagedCount + repoInfo.untrackedCount
    : 0;

  return (
    <aside
      style={{ width }}
      className="flex flex-col h-full bg-subtle border-r border-line shrink-0 select-none"
    >
      {/* Filter Box */}
      <div className="p-2 border-b border-line shrink-0">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-fg-subtle absolute left-2 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="过滤分支、标签或仓库..."
            className="w-full pl-7 pr-2 py-1 text-xs bg-canvas border border-line rounded-md text-fg placeholder-fg-subtle focus:outline-none focus:border-accent"
          />
        </div>
      </div>

      {/* Scrollable Tree */}
      <div className="flex-1 overflow-y-auto py-1.5 space-y-2">
        {/* Multi-repo list */}
        {repos.length > 1 && (
          <div>
            <button
              type="button"
              onClick={() => setReposOpen(!reposOpen)}
              className="w-full flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-fg-muted hover:text-fg"
            >
              {reposOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              <FolderGit2 className="w-3.5 h-3.5 text-accent" />
              <span>Git 仓库</span>
              <span className="ml-auto text-[10px] px-1.5 rounded-full bg-muted text-fg-muted">
                {filteredRepos.length}
              </span>
            </button>
            {reposOpen && (
              <div className="mt-0.5 space-y-0.5 px-1.5">
                {filteredRepos.map((repo) => {
                  const isActive = repo.path === activeRepoPath;
                  return (
                    <button
                      key={repo.path}
                      type="button"
                      onClick={() => onSelectRepo(repo.path)}
                      className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-left transition-colors ${
                        isActive
                          ? 'bg-accent-subtle text-fg border border-accent-border'
                          : 'text-fg-secondary hover:bg-muted border border-transparent'
                      }`}
                      title={repo.path}
                    >
                      <FolderGit2
                        className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-accent' : 'text-fg-muted'}`}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium truncate">{repo.name}</div>
                        <div className="text-[10px] text-fg-muted truncate flex items-center gap-1">
                          <span>{repo.currentBranch}</span>
                        </div>
                      </div>
                      {repo.dirtyCount > 0 && (
                        <span
                          className="text-[10px] px-1.5 rounded-full bg-amber-500/20 text-amber-500 font-mono shrink-0"
                          title={`${repo.dirtyCount} 项未提交变更`}
                        >
                          {repo.dirtyCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Active Repo Views */}
        {repoInfo && (
          <>
            {/* Quick Views: Working Tree, Stash, Blame, All Branches */}
            <div className="px-1.5 space-y-0.5">
              <button
                type="button"
                onClick={() => onSelectView({ type: 'working' })}
                className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-xs transition-colors ${
                  selection.type === 'working'
                    ? 'bg-accent-subtle text-accent font-medium'
                    : 'text-fg-secondary hover:bg-muted'
                }`}
              >
                <FileDiff className="w-3.5 h-3.5 shrink-0 text-amber-500" />
                <span className="truncate">未提交变更 (Working)</span>
                {dirtyTotal > 0 && (
                  <span className="ml-auto text-[10px] px-1.5 rounded-full bg-amber-500/20 text-amber-500 font-mono">
                    {dirtyTotal}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => onSelectView({ type: 'stash' })}
                className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-xs transition-colors ${
                  selection.type === 'stash'
                    ? 'bg-accent-subtle text-accent font-medium'
                    : 'text-fg-secondary hover:bg-muted'
                }`}
              >
                <Archive className="w-3.5 h-3.5 shrink-0 text-[#39c5cf]" />
                <span className="truncate">贮藏列表 (Stash)</span>
                {repoInfo.stashCount > 0 && (
                  <span className="ml-auto text-[10px] px-1.5 rounded-full bg-cyan-500/20 text-[#39c5cf] font-mono">
                    {repoInfo.stashCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => onSelectView({ type: 'blame' })}
                className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-xs transition-colors ${
                  selection.type === 'blame'
                    ? 'bg-accent-subtle text-accent font-medium'
                    : 'text-fg-secondary hover:bg-muted'
                }`}
              >
                <History className="w-3.5 h-3.5 shrink-0 text-accent" />
                <span className="truncate">代码追溯 (Blame)</span>
              </button>

              <button
                type="button"
                onClick={() => onSelectView({ type: 'all' })}
                className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-xs transition-colors ${
                  selection.type === 'all'
                    ? 'bg-accent-subtle text-accent font-medium'
                    : 'text-fg-secondary hover:bg-muted'
                }`}
              >
                <Layers className="w-3.5 h-3.5 shrink-0 text-[#a371f7]" />
                <span className="truncate">全部分支提交 (--all)</span>
              </button>
            </div>

            {/* Local Branches */}
            <div>
              <div className="flex items-center px-2.5 py-1">
                <button
                  type="button"
                  onClick={() => setLocalOpen(!localOpen)}
                  className="flex-1 flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-fg-muted hover:text-fg"
                >
                  {localOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                  <GitBranch className="w-3.5 h-3.5 text-[#3fb950]" />
                  <span>本地分支</span>
                  <span className="ml-1 text-[10px] px-1.5 rounded-full bg-muted text-fg-muted">
                    {filteredLocal.length}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onCreateBranchFrom(repoInfo.currentBranch || 'HEAD')}
                  className="p-0.5 rounded text-fg-muted hover:text-fg hover:bg-muted"
                  title="新建分支"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>

              {localOpen && (
                <div className="mt-0.5 space-y-0.5 px-1.5">
                  {filteredLocal.length === 0 ? (
                    <div className="px-6 py-1 text-[11px] text-fg-subtle">无匹配本地分支</div>
                  ) : (
                    filteredLocal.map((branch) => {
                      const isSelected =
                        selection.type === 'branch' &&
                        !selection.branch.isRemote &&
                        selection.branch.name === branch.name;

                      return (
                        <div
                          key={branch.fullName}
                          onClick={() => onSelectView({ type: 'branch', branch })}
                          className={`group flex items-center gap-1.5 px-2 py-1.5 rounded-md cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-accent-subtle text-fg'
                              : 'text-fg-secondary hover:bg-muted'
                          }`}
                          title={`${branch.name}\n${branch.lastCommitSubject}`}
                        >
                          {branch.isCurrent ? (
                            <Check className="w-3.5 h-3.5 text-[#3fb950] shrink-0" />
                          ) : (
                            <GitBranch className="w-3.5 h-3.5 text-fg-muted shrink-0" />
                          )}
                          <span
                            className={`text-xs truncate flex-1 ${
                              branch.isCurrent ? 'font-semibold text-fg' : ''
                            }`}
                          >
                            {branch.name}
                          </span>

                          {(branch.ahead > 0 || branch.behind > 0) && (
                            <span className="text-[10px] font-mono text-fg-muted group-hover:hidden shrink-0">
                              {branch.ahead > 0 ? `↑${branch.ahead}` : ''}
                              {branch.behind > 0 ? `↓${branch.behind}` : ''}
                            </span>
                          )}

                          <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onPushBranch(branch);
                              }}
                              className="p-0.5 rounded text-fg-muted hover:text-[#3fb950] hover:bg-hover"
                              title={
                                branch.upstream
                                  ? `推送 ${branch.name} 到 ${branch.upstream}`
                                  : `首次推送/发布 ${branch.name} 到远程 (git push -u)`
                              }
                            >
                              <UploadCloud className="w-3 h-3" />
                            </button>
                            {!branch.isCurrent && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onCheckoutBranch(branch);
                                }}
                                className="p-0.5 rounded text-fg-muted hover:text-[#3fb950] hover:bg-hover"
                                title={`Checkout 切换到 ${branch.name}`}
                              >
                                <ArrowRightLeft className="w-3 h-3" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onCreateBranchFrom(branch.name);
                              }}
                              className="p-0.5 rounded text-fg-muted hover:text-accent hover:bg-hover"
                              title={`基于 ${branch.name} 创建新分支`}
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                            {!branch.isCurrent && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onDeleteBranch(branch);
                                }}
                                className="p-0.5 rounded text-fg-muted hover:text-[#f85149] hover:bg-hover"
                                title={`删除分支 ${branch.name}`}
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>

            {/* Remote Branches */}
            <div>
              <button
                type="button"
                onClick={() => setRemoteOpen(!remoteOpen)}
                className="w-full flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-fg-muted hover:text-fg"
              >
                {remoteOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                <Globe className="w-3.5 h-3.5 text-accent" />
                <span>远程分支</span>
                <span className="ml-auto text-[10px] px-1.5 rounded-full bg-muted text-fg-muted">
                  {filteredRemote.length}
                </span>
              </button>

              {remoteOpen && (
                <div className="mt-0.5 space-y-0.5 px-1.5">
                  {filteredRemote.length === 0 ? (
                    <div className="px-6 py-1 text-[11px] text-fg-subtle">无远程分支</div>
                  ) : (
                    filteredRemote.map((branch) => {
                      const isSelected =
                        selection.type === 'branch' &&
                        selection.branch.isRemote &&
                        selection.branch.name === branch.name;

                      return (
                        <div
                          key={branch.fullName}
                          onClick={() => onSelectView({ type: 'branch', branch })}
                          className={`group flex items-center gap-1.5 px-2 py-1.5 rounded-md cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-accent-subtle text-fg'
                              : 'text-fg-muted hover:text-fg-secondary hover:bg-muted'
                          }`}
                          title={`${branch.name}\n${branch.lastCommitSubject}`}
                        >
                          <Globe className="w-3.5 h-3.5 text-accent/70 shrink-0" />
                          <span className="text-xs truncate flex-1">{branch.name}</span>

                          <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onCheckoutBranch(branch);
                              }}
                              className="p-0.5 rounded text-fg-muted hover:text-[#3fb950] hover:bg-hover"
                              title={`检出远程分支 ${branch.name} 到本地`}
                            >
                              <ArrowRightLeft className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onCreateBranchFrom(branch.name);
                              }}
                              className="p-0.5 rounded text-fg-muted hover:text-accent hover:bg-hover"
                              title={`基于 ${branch.name} 创建分支`}
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>

            {/* Tags */}
            {repoInfo.tags.length > 0 && (
              <div>
                <button
                  type="button"
                  onClick={() => setTagsOpen(!tagsOpen)}
                  className="w-full flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-fg-muted hover:text-fg"
                >
                  {tagsOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                  <Tag className="w-3.5 h-3.5 text-amber-500" />
                  <span>标签 (Tags)</span>
                  <span className="ml-auto text-[10px] px-1.5 rounded-full bg-muted text-fg-muted">
                    {filteredTags.length}
                  </span>
                </button>

                {tagsOpen && (
                  <div className="mt-0.5 space-y-0.5 px-1.5">
                    {filteredTags.map((tag) => {
                      const isSelected = selection.type === 'tag' && selection.tag.name === tag.name;
                      return (
                        <button
                          key={tag.name}
                          type="button"
                          onClick={() => onSelectView({ type: 'tag', tag })}
                          className={`w-full flex items-center gap-1.5 px-2 py-1 rounded-md text-left transition-colors ${
                            isSelected
                              ? 'bg-accent-subtle text-fg'
                              : 'text-fg-muted hover:text-fg-secondary hover:bg-muted'
                          }`}
                          title={`${tag.name} (${tag.commitHash.slice(0, 7)})`}
                        >
                          <Tag className="w-3 h-3 text-amber-500/80 shrink-0" />
                          <span className="text-xs truncate">{tag.name}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
};
