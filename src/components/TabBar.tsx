import React, { useEffect, useState } from 'react';
import {
  FolderGit2,
  FolderOpen,
  FolderPlus,
  GitBranch,
  Plus,
  X,
  Sun,
  Moon,
  ExternalLink,
  XCircle,
} from 'lucide-react';

export interface WorkspaceTab {
  id: string;
  dirPath: string | null;
  title: string;
  activeBranch?: string;
  dirtyCount?: number;
  repoCount?: number;
}

interface TabBarProps {
  tabs: WorkspaceTab[];
  activeTabId: string;
  theme: 'dark' | 'light';
  onSelectTab: (tabId: string) => void;
  onNewTab: () => void;
  onOpenFolderInNewTab: () => void;
  onCloseTab: (tabId: string) => void;
  onCloseOtherTabs: (tabId: string) => void;
  onOpenExplorer: (dirPath: string) => void;
  onToggleTheme: () => void;
}

export const TabBar: React.FC<TabBarProps> = ({
  tabs,
  activeTabId,
  theme,
  onSelectTab,
  onNewTab,
  onOpenFolderInNewTab,
  onCloseTab,
  onCloseOtherTabs,
  onOpenExplorer,
  onToggleTheme,
}) => {
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    tab: WorkspaceTab;
  } | null>(null);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('click', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [contextMenu]);

  return (
    <div className="h-9 bg-canvas border-b border-line flex items-stretch select-none shrink-0 app-drag">
      {/* Compact Brand Icon (draggable) */}
      <div
        className="flex items-center pl-2.5 pr-1 shrink-0"
        title="GitScope — Git 分支与提交拓扑工具"
      >
        <div className="w-5 h-5 rounded bg-accent-subtle border border-accent-border flex items-center justify-center">
          <GitBranch className="w-3 h-3 text-accent" />
        </div>
      </div>

      {/* Scrollable Tabs Strip */}
      <div className="flex items-end overflow-x-auto overflow-y-hidden no-scrollbar px-1 pt-1 gap-1 min-w-0">
        {tabs.map((tab) => {
          const isActive = tab.id === activeTabId;
          const hasDirty = (tab.dirtyCount ?? 0) > 0;
          const subtitle =
            (tab.repoCount ?? 0) > 1
              ? `${tab.repoCount} 仓库`
              : tab.activeBranch || undefined;

          return (
            <div
              key={tab.id}
              onClick={() => onSelectTab(tab.id)}
              onMouseDown={(e) => {
                // Middle click closes tab
                if (e.button === 1) {
                  e.preventDefault();
                  onCloseTab(tab.id);
                }
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                setContextMenu({
                  x: Math.min(e.clientX, window.innerWidth - 200),
                  y: Math.min(e.clientY, window.innerHeight - 140),
                  tab,
                });
              }}
              title={tab.dirPath ? `${tab.dirPath}${subtitle ? ` (${subtitle})` : ''}` : '新标签页'}
              className={`app-no-drag group relative flex items-center gap-1.5 h-8 px-2.5 max-w-[240px] min-w-[116px] rounded-t-md cursor-pointer border-x border-t transition-colors shrink-0 ${
                isActive
                  ? 'bg-subtle border-line text-fg -mb-px z-10'
                  : 'bg-canvas border-transparent hover:bg-muted/60 text-fg-muted hover:text-fg-secondary'
              }`}
            >
              {/* Active top accent bar */}
              {isActive && (
                <span className="absolute top-0 left-0 right-0 h-[2px] bg-accent rounded-t-md" />
              )}

              {tab.dirPath ? (
                <FolderGit2
                  className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-accent' : 'text-fg-muted'}`}
                />
              ) : (
                <FolderOpen className="w-3.5 h-3.5 shrink-0 text-fg-muted" />
              )}

              <span className={`text-xs truncate ${isActive ? 'font-semibold' : 'font-normal'}`}>
                {tab.title}
              </span>

              {subtitle && (
                <span className="text-[10px] font-mono px-1 py-[1px] rounded bg-muted text-fg-muted truncate max-w-[74px] shrink-0">
                  {subtitle}
                </span>
              )}

              {hasDirty && (
                <span
                  className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0"
                  title={`${tab.dirtyCount} 项未提交变更`}
                />
              )}

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onCloseTab(tab.id);
                }}
                className={`ml-auto p-0.5 rounded hover:bg-hover text-fg-muted hover:text-fg shrink-0 transition-opacity ${
                  isActive ? 'opacity-80 hover:opacity-100' : 'opacity-0 group-hover:opacity-100'
                }`}
                title="关闭标签页 (Ctrl+W)"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          );
        })}

        {/* Add Tab Buttons */}
        <div className="flex items-center gap-0.5 pb-1 pl-0.5 shrink-0 app-no-drag">
          <button
            type="button"
            onClick={onNewTab}
            className="p-1.5 rounded-md text-fg-muted hover:text-fg hover:bg-muted transition-colors"
            title="新建标签页 (Ctrl+T)"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onOpenFolderInNewTab}
            className="p-1.5 rounded-md text-fg-muted hover:text-accent hover:bg-muted transition-colors"
            title="选择目录并在新标签页打开"
          >
            <FolderPlus className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Flexible empty window-drag area */}
      <div className="flex-1 min-w-[40px]" />

      {/* Global Right Controls: Theme Toggle (leaves 138px on right for Windows native overlay controls) */}
      <div className="flex items-center gap-1 px-2 border-l border-line-muted shrink-0 app-no-drag mr-[138px]">
        <button
          type="button"
          onClick={onToggleTheme}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] text-fg-secondary hover:text-fg hover:bg-muted transition-colors"
          title={theme === 'dark' ? '切换到浅色主题' : '切换到深色主题'}
        >
          {theme === 'dark' ? (
            <>
              <Sun className="w-3.5 h-3.5 text-amber-400" />
              <span className="hidden sm:inline">浅色</span>
            </>
          ) : (
            <>
              <Moon className="w-3.5 h-3.5 text-indigo-500" />
              <span className="hidden sm:inline">深色</span>
            </>
          )}
        </button>
      </div>

      {/* Tab Context Menu */}
      {contextMenu && (
        <div
          style={{ left: contextMenu.x, top: contextMenu.y }}
          className="app-no-drag fixed z-50 w-48 py-1 bg-overlay border border-line rounded-lg shadow-2xl text-xs text-fg-secondary"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => {
              onCloseTab(contextMenu.tab.id);
              setContextMenu(null);
            }}
            className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-muted text-left"
          >
            <X className="w-3.5 h-3.5 text-fg-muted" />
            关闭当前标签页
          </button>
          {tabs.length > 1 && (
            <button
              type="button"
              onClick={() => {
                onCloseOtherTabs(contextMenu.tab.id);
                setContextMenu(null);
              }}
              className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-muted text-left"
            >
              <XCircle className="w-3.5 h-3.5 text-fg-muted" />
              关闭其他标签页
            </button>
          )}
          {contextMenu.tab.dirPath && (
            <>
              <div className="my-1 border-t border-line" />
              <button
                type="button"
                onClick={() => {
                  onOpenExplorer(contextMenu.tab.dirPath!);
                  setContextMenu(null);
                }}
                className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-muted text-left"
              >
                <ExternalLink className="w-3.5 h-3.5 text-accent" />
                在资源管理器中打开
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
};
