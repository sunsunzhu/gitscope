import React, { useCallback, useEffect, useState } from 'react';
import { TabBar, WorkspaceTab } from './components/TabBar';
import { DirectoryWorkspace, TabMetaUpdate } from './components/DirectoryWorkspace';

const THEME_STORAGE_KEY = 'gitscope-theme';
const TABS_STORAGE_KEY = 'gitscope-open-tabs';

interface ToastMessage {
  id: number;
  text: string;
  type: 'info' | 'error';
}

interface StoredTabsState {
  paths: string[];
  activeIndex: number;
}

let tabCounter = 1;
function createTabId() {
  return `tab-${Date.now()}-${tabCounter++}`;
}

function normalizePath(p: string): string {
  return p.replace(/[\\/]+$/, '').toLowerCase();
}

function folderBasename(dirPath: string): string {
  return dirPath.split(/[\\/]/).filter(Boolean).pop() || dirPath;
}

function loadInitialTabs(): { tabs: WorkspaceTab[]; activeTabId: string } {
  try {
    const raw = localStorage.getItem(TABS_STORAGE_KEY);
    if (raw) {
      const parsed: StoredTabsState = JSON.parse(raw);
      if (Array.isArray(parsed.paths) && parsed.paths.length > 0) {
        const restored: WorkspaceTab[] = parsed.paths
          .filter((p) => typeof p === 'string' && p.trim().length > 0)
          .map((dirPath) => ({
            id: createTabId(),
            dirPath,
            title: folderBasename(dirPath),
          }));
        if (restored.length > 0) {
          const idx = Math.max(0, Math.min(restored.length - 1, parsed.activeIndex || 0));
          return { tabs: restored, activeTabId: restored[idx].id };
        }
      }
    }
  } catch {
    // ignore
  }
  const initialTab: WorkspaceTab = {
    id: createTabId(),
    dirPath: null,
    title: '新标签页',
  };
  return { tabs: [initialTab], activeTabId: initialTab.id };
}

export function App() {
  // Theme state (dark / light)
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'light' || saved === 'dark') return saved;
    } catch {
      // ignore
    }
    return 'dark';
  });

  useEffect(() => {
    document.documentElement.classList.toggle('light', theme === 'light');
    window.gitApi.setTheme?.(theme).catch(() => {});
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  // Multi-tab state
  const [initialState] = useState(loadInitialTabs);
  const [tabs, setTabs] = useState<WorkspaceTab[]>(initialState.tabs);
  const [activeTabId, setActiveTabId] = useState<string>(initialState.activeTabId);

  // Shared recent directories & toast
  const [recentDirs, setRecentDirs] = useState<string[]>([]);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const notify = useCallback((text: string, type: 'info' | 'error' = 'info') => {
    const id = Date.now();
    setToast({ id, text, type });
    setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 3600);
  }, []);

  useEffect(() => {
    window.gitApi.getRecentDirs().then(setRecentDirs).catch(() => {});
  }, []);

  // Persist open directory tabs
  useEffect(() => {
    try {
      const openDirTabs = tabs.filter((t) => t.dirPath);
      const activeIdx = Math.max(
        0,
        openDirTabs.findIndex((t) => t.id === activeTabId)
      );
      const payload: StoredTabsState = {
        paths: openDirTabs.map((t) => t.dirPath!),
        activeIndex: activeIdx,
      };
      localStorage.setItem(TABS_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore
    }
  }, [tabs, activeTabId]);

  const handleAddRecentDir = useCallback(async (dirPath: string) => {
    try {
      const updated = await window.gitApi.addRecentDir(dirPath);
      setRecentDirs(updated);
    } catch {
      // ignore
    }
  }, []);

  const handleRemoveRecentDir = useCallback(async (dirPath: string) => {
    try {
      const updated = await window.gitApi.removeRecentDir(dirPath);
      setRecentDirs(updated);
    } catch {
      // ignore
    }
  }, []);

  const handleMetaChange = useCallback((tabId: string, meta: TabMetaUpdate) => {
    setTabs((prev) =>
      prev.map((tab) => {
        if (tab.id !== tabId) return tab;
        if (
          tab.dirPath === meta.dirPath &&
          tab.title === meta.title &&
          tab.activeBranch === meta.activeBranch &&
          tab.dirtyCount === meta.dirtyCount &&
          tab.repoCount === meta.repoCount
        ) {
          return tab;
        }
        return {
          ...tab,
          ...meta,
        };
      })
    );
  }, []);

  const handleNewTab = useCallback(() => {
    const newTab: WorkspaceTab = {
      id: createTabId(),
      dirPath: null,
      title: '新标签页',
    };
    setTabs((prev) => [...prev, newTab]);
    setActiveTabId(newTab.id);
  }, []);

  const handleCloseTab = useCallback(
    (tabId: string) => {
      setTabs((prev) => {
        const idx = prev.findIndex((t) => t.id === tabId);
        if (idx === -1) return prev;

        if (prev.length === 1) {
          // Always keep at least one fresh tab
          const fresh: WorkspaceTab = {
            id: createTabId(),
            dirPath: null,
            title: '新标签页',
          };
          setActiveTabId(fresh.id);
          return [fresh];
        }

        const next = prev.filter((t) => t.id !== tabId);
        if (tabId === activeTabId) {
          const nextActive = next[Math.min(idx, next.length - 1)];
          setActiveTabId(nextActive.id);
        }
        return next;
      });
    },
    [activeTabId]
  );

  const handleCloseOtherTabs = useCallback((keepTabId: string) => {
    setTabs((prev) => prev.filter((t) => t.id === keepTabId));
    setActiveTabId(keepTabId);
  }, []);

  // Deduplicate if another tab already has this directory open
  const handleRequestOpenDirectory = useCallback(
    async (requestingTabId: string, dirPath: string): Promise<boolean> => {
      const targetNorm = normalizePath(dirPath);
      const existing = tabs.find(
        (t) => t.id !== requestingTabId && t.dirPath && normalizePath(t.dirPath) === targetNorm
      );
      if (existing) {
        setActiveTabId(existing.id);
        // If requesting tab was an empty placeholder tab, remove it cleanly
        const requester = tabs.find((t) => t.id === requestingTabId);
        if (requester && !requester.dirPath && tabs.length > 1) {
          setTabs((prev) => prev.filter((t) => t.id !== requestingTabId));
        }
        notify(`已切换到已打开的标签页: ${existing.title}`);
        return false;
      }
      return true;
    },
    [tabs, notify]
  );

  const handleOpenFolderInNewTab = useCallback(async () => {
    const picked = await window.gitApi.selectDirectory();
    if (!picked) return;

    const pickedNorm = normalizePath(picked);
    const existing = tabs.find((t) => t.dirPath && normalizePath(t.dirPath) === pickedNorm);
    if (existing) {
      setActiveTabId(existing.id);
      notify(`已切换到已打开的标签页: ${existing.title}`);
      return;
    }

    const newTab: WorkspaceTab = {
      id: createTabId(),
      dirPath: picked,
      title: folderBasename(picked),
    };

    // If current active tab is empty, replace it cleanly; otherwise append new tab
    const activeTab = tabs.find((t) => t.id === activeTabId);
    if (activeTab && !activeTab.dirPath) {
      setTabs((prev) => prev.map((t) => (t.id === activeTabId ? newTab : t)));
    } else {
      setTabs((prev) => [...prev, newTab]);
    }
    setActiveTabId(newTab.id);
  }, [tabs, activeTabId, notify]);

  // Global keyboard shortcuts for tabs: Ctrl+T, Ctrl+W, Ctrl+Tab, Ctrl+Shift+Tab, Ctrl+1..9
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;

      const key = e.key.toLowerCase();
      if (key === 't') {
        e.preventDefault();
        handleNewTab();
      } else if (key === 'w') {
        e.preventDefault();
        handleCloseTab(activeTabId);
      } else if (e.key === 'Tab') {
        e.preventDefault();
        if (tabs.length <= 1) return;
        const idx = tabs.findIndex((t) => t.id === activeTabId);
        const delta = e.shiftKey ? -1 : 1;
        const nextIdx = (idx + delta + tabs.length) % tabs.length;
        setActiveTabId(tabs[nextIdx].id);
      } else if (e.key >= '1' && e.key <= '9') {
        const targetIdx = parseInt(e.key, 10) - 1;
        if (targetIdx < tabs.length) {
          e.preventDefault();
          setActiveTabId(tabs[targetIdx].id);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [tabs, activeTabId, handleNewTab, handleCloseTab]);

  return (
    <div className="flex flex-col h-screen w-screen bg-canvas text-fg overflow-hidden">
      {/* Global Multi-Directory Tab Bar */}
      <TabBar
        tabs={tabs}
        activeTabId={activeTabId}
        theme={theme}
        onSelectTab={setActiveTabId}
        onNewTab={handleNewTab}
        onOpenFolderInNewTab={handleOpenFolderInNewTab}
        onCloseTab={handleCloseTab}
        onCloseOtherTabs={handleCloseOtherTabs}
        onOpenExplorer={(dirPath) => window.gitApi.openInExplorer(dirPath)}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
      />

      {/* Keep-Alive Mounted Directory Workspaces (1 per Tab) */}
      <div className="flex-1 flex min-h-0 min-w-0">
        {tabs.map((tab) => (
          <DirectoryWorkspace
            key={tab.id}
            tabId={tab.id}
            initialDirPath={tab.dirPath}
            isActive={tab.id === activeTabId}
            recentDirs={recentDirs}
            onMetaChange={handleMetaChange}
            onRequestOpenDirectory={handleRequestOpenDirectory}
            onAddRecentDir={handleAddRecentDir}
            onRemoveRecentDir={handleRemoveRecentDir}
            onNotify={notify}
          />
        ))}
      </div>

      {/* Global Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-4 right-4 z-50 px-3.5 py-2 rounded-lg shadow-xl border text-xs font-medium max-w-md ${
            toast.type === 'error'
              ? 'bg-[#da3633] border-[#f85149] text-white'
              : 'bg-overlay border-accent-border text-fg'
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}

export default App;
