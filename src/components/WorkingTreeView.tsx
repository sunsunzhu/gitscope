import React, { useState } from 'react';
import {
  Plus,
  Minus,
  RotateCcw,
  CheckCircle2,
  FilePlus2,
  FilePenLine,
  FileMinus2,
  FileQuestion,
  Send,
  Loader2,
  Archive,
} from 'lucide-react';
import { FileDiffResult, WorkingTreeFile, WorkingTreeStatus } from '../types/git';
import { DiffViewer } from './DiffViewer';

interface WorkingTreeViewProps {
  status: WorkingTreeStatus;
  loading: boolean;
  selectedFile: WorkingTreeFile | null;
  fileDiff: FileDiffResult | null;
  diffLoading: boolean;
  diffMode: 'unified' | 'split';
  busy: boolean;
  onDiffModeChange: (mode: 'unified' | 'split') => void;
  onSelectFile: (file: WorkingTreeFile) => void;
  onStageFile: (filePath: string) => void;
  onUnstageFile: (filePath: string) => void;
  onStageAll: () => void;
  onUnstageAll: () => void;
  onDiscardFile: (file: WorkingTreeFile) => void;
  onOpenStashModal: () => void;
  onOpenBlame: (filePath: string) => void;
  onCommit: (message: string) => Promise<boolean>;
}

function WorkingStatusIcon({ file }: { file: WorkingTreeFile }) {
  if (file.isUntracked || file.status === '?') {
    return <FileQuestion className="w-3.5 h-3.5 text-[#3fb950] shrink-0" />;
  }
  if (file.status === 'A') return <FilePlus2 className="w-3.5 h-3.5 text-[#3fb950] shrink-0" />;
  if (file.status === 'D') return <FileMinus2 className="w-3.5 h-3.5 text-[#f85149] shrink-0" />;
  return <FilePenLine className="w-3.5 h-3.5 text-amber-500 shrink-0" />;
}

export const WorkingTreeView: React.FC<WorkingTreeViewProps> = ({
  status,
  loading,
  selectedFile,
  fileDiff,
  diffLoading,
  diffMode,
  busy,
  onDiffModeChange,
  onSelectFile,
  onStageFile,
  onUnstageFile,
  onStageAll,
  onUnstageAll,
  onDiscardFile,
  onOpenStashModal,
  onOpenBlame,
  onCommit,
}) => {
  const [commitMessage, setCommitMessage] = useState('');
  const [committing, setCommitting] = useState(false);
  const [panelWidth, setPanelWidth] = useState(340);

  const handleCommit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commitMessage.trim() || status.staged.length === 0) return;
    setCommitting(true);
    const ok = await onCommit(commitMessage);
    setCommitting(false);
    if (ok) {
      setCommitMessage('');
    }
  };

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = panelWidth;
    const onMove = (ev: MouseEvent) => {
      setPanelWidth(Math.max(240, Math.min(540, startW + (ev.clientX - startX))));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const isClean = status.staged.length === 0 && status.unstaged.length === 0;

  return (
    <div className="flex-1 flex h-full min-h-0 bg-canvas">
      {/* Left pane: Staged & Unstaged lists + Commit Box */}
      <div
        style={{ width: panelWidth }}
        className="flex flex-col h-full border-r border-line bg-canvas shrink-0"
      >
        {/* Working tree quick header */}
        {!isClean && !loading && (
          <div className="flex items-center justify-between px-3 py-1.5 bg-subtle border-b border-line shrink-0">
            <span className="text-[11px] font-semibold text-fg-muted">
              共 {status.staged.length + status.unstaged.length} 项改动
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={onOpenStashModal}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] bg-canvas hover:bg-muted text-fg-secondary hover:text-fg border border-line transition-colors"
              title="将当前工作区改动存入 Git Stash"
            >
              <Archive className="w-3 h-3 text-[#39c5cf]" />
              贮藏更改 (Stash)
            </button>
          </div>
        )}

        {loading ? (
          <div className="flex-1 flex items-center justify-center text-xs text-fg-muted gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-accent" />
            正在检查工作区状态...
          </div>
        ) : isClean ? (
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-fg-muted gap-2">
            <CheckCircle2 className="w-9 h-9 text-[#3fb950]/70" />
            <div className="text-sm font-medium text-fg-secondary">工作区干净</div>
            <div className="text-xs">当前没有任何未提交的更改或未跟踪文件。</div>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto divide-y divide-line-muted">
            {/* Staged Changes */}
            <section className="py-2">
              <div className="flex items-center justify-between px-3 pb-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#3fb950]">
                  已暂存 Staged ({status.staged.length})
                </span>
                {status.staged.length > 0 && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={onUnstageAll}
                    className="text-[11px] text-fg-muted hover:text-fg px-1.5 py-0.5 rounded hover:bg-muted"
                  >
                    全部取消暂存
                  </button>
                )}
              </div>

              {status.staged.length === 0 ? (
                <div className="px-3 py-1.5 text-xs text-fg-subtle">暂无已暂存文件</div>
              ) : (
                <div className="space-y-0.5 px-1.5">
                  {status.staged.map((file) => {
                    const active = selectedFile?.path === file.path && selectedFile?.staged;
                    return (
                      <div
                        key={`staged-${file.path}`}
                        onClick={() => onSelectFile(file)}
                        className={`group flex items-center gap-2 px-2 py-1.5 rounded-md cursor-pointer transition-colors ${
                          active ? 'bg-accent-subtle text-fg' : 'text-fg-secondary hover:bg-subtle'
                        }`}
                        title={file.path}
                      >
                        <WorkingStatusIcon file={file} />
                        <span className="text-xs truncate flex-1 font-mono">{file.path}</span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={(e) => {
                            e.stopPropagation();
                            onUnstageFile(file.path);
                          }}
                          className="opacity-0 group-hover:opacity-100 p-1 rounded text-fg-muted hover:text-amber-500 hover:bg-hover"
                          title="取消暂存 (Unstage)"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Unstaged & Untracked Changes */}
            <section className="py-2">
              <div className="flex items-center justify-between px-3 pb-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-500">
                  未暂存 Unstaged ({status.unstaged.length})
                </span>
                {status.unstaged.length > 0 && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={onStageAll}
                    className="text-[11px] text-fg-muted hover:text-fg px-1.5 py-0.5 rounded hover:bg-muted"
                  >
                    全部暂存
                  </button>
                )}
              </div>

              {status.unstaged.length === 0 ? (
                <div className="px-3 py-1.5 text-xs text-fg-subtle">暂无未暂存变更</div>
              ) : (
                <div className="space-y-0.5 px-1.5">
                  {status.unstaged.map((file) => {
                    const active = selectedFile?.path === file.path && !selectedFile?.staged;
                    return (
                      <div
                        key={`unstaged-${file.path}`}
                        onClick={() => onSelectFile(file)}
                        className={`group flex items-center gap-2 px-2 py-1.5 rounded-md cursor-pointer transition-colors ${
                          active ? 'bg-accent-subtle text-fg' : 'text-fg-secondary hover:bg-subtle'
                        }`}
                        title={file.path}
                      >
                        <WorkingStatusIcon file={file} />
                        <span className="text-xs truncate flex-1 font-mono">{file.path}</span>
                        <div className="opacity-0 group-hover:opacity-100 flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={(e) => {
                              e.stopPropagation();
                              onDiscardFile(file);
                            }}
                            className="p-1 rounded text-fg-muted hover:text-[#f85149] hover:bg-hover"
                            title="撤销更改 (Discard)"
                          >
                            <RotateCcw className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={(e) => {
                              e.stopPropagation();
                              onStageFile(file.path);
                            }}
                            className="p-1 rounded text-fg-muted hover:text-[#3fb950] hover:bg-hover"
                            title="暂存文件 (Stage)"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {/* Commit Box */}
        <form
          onSubmit={handleCommit}
          className="p-3 bg-subtle border-t border-line space-y-2 shrink-0"
        >
          <textarea
            rows={3}
            value={commitMessage}
            onChange={(e) => setCommitMessage(e.target.value)}
            placeholder="输入 Commit 提交信息 (Ctrl+Enter 提交)..."
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                handleCommit(e);
              }
            }}
            className="w-full p-2 text-xs bg-canvas border border-line rounded-md text-fg placeholder-fg-subtle focus:outline-none focus:border-accent resize-none"
          />
          <button
            type="submit"
            disabled={committing || busy || status.staged.length === 0 || !commitMessage.trim()}
            className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-medium bg-[#238636] hover:bg-[#2ea043] text-white disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            {committing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            提交已暂存更改 ({status.staged.length})
          </button>
        </form>
      </div>

      {/* Horizontal Resize Handle */}
      <div
        onMouseDown={startResize}
        className="w-1 cursor-col-resize bg-transparent hover:bg-accent/60 transition-colors shrink-0 -ml-0.5 z-10"
      />

      {/* Right pane: Live Diff */}
      <div className="flex-1 min-w-0 h-full">
        <DiffViewer
          diff={fileDiff}
          loading={diffLoading}
          mode={diffMode}
          onModeChange={onDiffModeChange}
          emptyMessage="选择左侧已暂存或未暂存文件查看实时 Diff"
          onOpenBlame={
            selectedFile && !selectedFile.isUntracked && selectedFile.status !== 'D'
              ? (fp) => onOpenBlame(fp)
              : undefined
          }
        />
      </div>
    </div>
  );
};
