import React from 'react';
import { FolderOpen, GitBranch, Clock, Trash2, FolderGit2 } from 'lucide-react';

interface EmptyStateProps {
  recentDirs: string[];
  emptyScanPath?: string | null;
  onOpenFolder: () => void;
  onOpenRecent: (dir: string) => void;
  onRemoveRecent: (dir: string) => void;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  recentDirs,
  emptyScanPath,
  onOpenFolder,
  onOpenRecent,
  onRemoveRecent,
}) => {
  return (
    <div className="flex-1 flex flex-col items-center justify-center bg-canvas px-6 select-none">
      <div className="max-w-lg w-full text-center space-y-6">
        <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-accent-subtle border border-accent-border shadow-md">
          <GitBranch className="w-8 h-8 text-accent" />
        </div>

        <div className="space-y-2">
          <h1 className="text-2xl font-bold text-fg tracking-tight">GitScope</h1>
          <p className="text-sm text-fg-muted leading-relaxed">
            打开单个 Git 仓库，或选择一个包含多个项目的父目录，自动列出所有分支并查看提交拓扑图、代码 Diff、Stash 贮藏与 Blame 追溯。
          </p>
        </div>

        {emptyScanPath && (
          <div className="px-4 py-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-500 text-xs">
            在目录 <span className="font-mono underline">{emptyScanPath}</span> 中未发现 Git 仓库，请重新选择其他目录。
          </div>
        )}

        <div>
          <button
            type="button"
            onClick={onOpenFolder}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#238636] hover:bg-[#2ea043] text-white font-medium text-sm shadow-md transition-colors"
          >
            <FolderOpen className="w-4 h-4" />
            选择目录打开
          </button>
        </div>

        {recentDirs.length > 0 && (
          <div className="pt-4 border-t border-line-muted text-left">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-fg-muted uppercase tracking-wider mb-2">
              <Clock className="w-3.5 h-3.5" />
              最近打开的目录
            </div>
            <div className="space-y-1 max-h-52 overflow-y-auto">
              {recentDirs.map((dir) => {
                const folderName = dir.split(/[\\/]/).filter(Boolean).pop() || dir;
                return (
                  <div
                    key={dir}
                    onClick={() => onOpenRecent(dir)}
                    className="group flex items-center gap-2.5 px-3 py-2 rounded-lg bg-subtle hover:bg-muted border border-line-muted hover:border-line cursor-pointer transition-colors"
                  >
                    <FolderGit2 className="w-4 h-4 text-accent shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium text-fg truncate">{folderName}</div>
                      <div className="text-[11px] font-mono text-fg-subtle truncate">{dir}</div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveRecent(dir);
                      }}
                      className="opacity-0 group-hover:opacity-100 p-1 rounded text-fg-muted hover:text-[#f85149] hover:bg-hover transition-opacity"
                      title="从最近记录移除"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
