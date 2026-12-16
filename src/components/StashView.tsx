import React, { useState } from 'react';
import {
  Archive,
  Play,
  ArrowUpFromLine,
  Trash2,
  Plus,
  Loader2,
  FilePlus2,
  FilePenLine,
  FileMinus2,
  FileSymlink,
  Clock,
} from 'lucide-react';
import { ChangedFile, FileDiffResult, StashDetail, StashEntry } from '../types/git';
import { formatAbsoluteDate, formatRelativeDate } from '../utils/formatters';
import { DiffViewer } from './DiffViewer';

interface StashViewProps {
  stashes: StashEntry[];
  loading: boolean;
  selectedStashRef: string | null;
  stashDetail: StashDetail | null;
  detailLoading: boolean;
  selectedFile: string | null;
  fileDiff: FileDiffResult | null;
  diffLoading: boolean;
  diffMode: 'unified' | 'split';
  busy: boolean;
  onDiffModeChange: (mode: 'unified' | 'split') => void;
  onSelectStash: (stashRef: string) => void;
  onSelectFile: (filePath: string) => void;
  onCreateStash: () => void;
  onApplyStash: (stashRef: string) => void;
  onPopStash: (stashRef: string) => void;
  onDropStash: (stashRef: string) => void;
  onClearStashes: () => void;
}

function StatusBadge({ status }: { status: ChangedFile['status'] }) {
  switch (status) {
    case 'A':
      return (
        <span className="inline-flex items-center gap-0.5 text-[11px] font-mono font-bold text-[#3fb950] shrink-0">
          <FilePlus2 className="w-3.5 h-3.5" />A
        </span>
      );
    case 'D':
      return (
        <span className="inline-flex items-center gap-0.5 text-[11px] font-mono font-bold text-[#f85149] shrink-0">
          <FileMinus2 className="w-3.5 h-3.5" />D
        </span>
      );
    case 'R':
    case 'C':
      return (
        <span className="inline-flex items-center gap-0.5 text-[11px] font-mono font-bold text-[#a371f7] shrink-0">
          <FileSymlink className="w-3.5 h-3.5" />{status}
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-0.5 text-[11px] font-mono font-bold text-amber-500 shrink-0">
          <FilePenLine className="w-3.5 h-3.5" />M
        </span>
      );
  }
}

export const StashView: React.FC<StashViewProps> = ({
  stashes,
  loading,
  selectedStashRef,
  stashDetail,
  detailLoading,
  selectedFile,
  fileDiff,
  diffLoading,
  diffMode,
  busy,
  onDiffModeChange,
  onSelectStash,
  onSelectFile,
  onCreateStash,
  onApplyStash,
  onPopStash,
  onDropStash,
  onClearStashes,
}) => {
  const [leftWidth, setLeftWidth] = useState(330);
  const [filesWidth, setFilesWidth] = useState(250);

  const startResize = (setter: React.Dispatch<React.SetStateAction<number>>, current: number, min: number, max: number) => (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const onMove = (ev: MouseEvent) => {
      setter(Math.max(min, Math.min(max, current + (ev.clientX - startX))));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return (
    <div className="flex-1 flex h-full min-h-0 bg-canvas">
      {/* Column 1: Stash List */}
      <div
        style={{ width: leftWidth }}
        className="flex flex-col h-full border-r border-line bg-canvas shrink-0 select-none"
      >
        <div className="flex items-center justify-between px-3 py-2 bg-subtle border-b border-line shrink-0">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-fg">
            <Archive className="w-3.5 h-3.5 text-accent" />
            <span>贮藏列表 ({stashes.length})</span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={busy}
              onClick={onCreateStash}
              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium bg-[#238636] hover:bg-[#2ea043] text-white disabled:opacity-50"
              title="将当前工作区改动存入新 Stash"
            >
              <Plus className="w-3 h-3" />
              新建
            </button>
            {stashes.length > 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={onClearStashes}
                className="p-1 rounded text-fg-muted hover:text-[#f85149] hover:bg-muted transition-colors"
                title="清空全部 Stash"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-1.5 space-y-1">
          {loading ? (
            <div className="flex items-center justify-center h-full gap-2 text-xs text-fg-muted">
              <Loader2 className="w-4 h-4 animate-spin text-accent" />
              加载贮藏记录...
            </div>
          ) : stashes.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full px-4 text-center text-fg-muted gap-2">
              <Archive className="w-8 h-8 opacity-40" />
              <div className="text-xs font-medium text-fg-secondary">暂无 Stash 贮藏</div>
              <div className="text-[11px] leading-relaxed">
                可以将未提交的工作区改动临时贮藏起来，稍后再 Apply 或 Pop 恢复。
              </div>
              <button
                type="button"
                onClick={onCreateStash}
                className="mt-1 inline-flex items-center gap-1 px-3 py-1.5 rounded-md text-xs font-medium bg-muted hover:bg-hover text-fg border border-line"
              >
                <Plus className="w-3.5 h-3.5" />
                贮藏当前改动
              </button>
            </div>
          ) : (
            stashes.map((stash) => {
              const active = stash.ref === selectedStashRef;
              return (
                <div
                  key={stash.ref}
                  onClick={() => onSelectStash(stash.ref)}
                  className={`group rounded-lg p-2.5 cursor-pointer border transition-colors ${
                    active
                      ? 'bg-accent-subtle border-accent-border text-fg'
                      : 'bg-subtle/60 border-line-muted hover:bg-muted text-fg-secondary'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="font-mono text-[11px] font-semibold text-accent-link">
                      {stash.ref}
                    </span>
                    <span
                      className="inline-flex items-center gap-1 text-[10px] text-fg-muted"
                      title={formatAbsoluteDate(stash.date)}
                    >
                      <Clock className="w-2.5 h-2.5" />
                      {formatRelativeDate(stash.date)}
                    </span>
                  </div>
                  <div className="text-xs text-fg leading-snug break-words line-clamp-2 mb-2">
                    {stash.message}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={(e) => {
                        e.stopPropagation();
                        onApplyStash(stash.ref);
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] bg-canvas hover:bg-hover text-fg-secondary hover:text-fg border border-line transition-colors"
                      title="应用该贮藏并保留在列表中 (git stash apply)"
                    >
                      <Play className="w-2.5 h-2.5 text-[#3fb950]" />
                      Apply
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={(e) => {
                        e.stopPropagation();
                        onPopStash(stash.ref);
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] bg-canvas hover:bg-hover text-fg-secondary hover:text-fg border border-line transition-colors"
                      title="应用该贮藏并从列表中移除 (git stash pop)"
                    >
                      <ArrowUpFromLine className="w-2.5 h-2.5 text-accent" />
                      Pop
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={(e) => {
                        e.stopPropagation();
                        onDropStash(stash.ref);
                      }}
                      className="ml-auto inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] bg-canvas hover:bg-[#da3633]/15 text-fg-muted hover:text-[#f85149] border border-line transition-colors"
                      title="删除该贮藏 (git stash drop)"
                    >
                      <Trash2 className="w-2.5 h-2.5" />
                      Drop
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      <div
        onMouseDown={startResize(setLeftWidth, leftWidth, 240, 480)}
        className="w-1 cursor-col-resize bg-transparent hover:bg-accent/60 transition-colors shrink-0 -ml-0.5 z-10"
      />

      {/* Column 2: Changed Files in Selected Stash */}
      <div
        style={{ width: filesWidth }}
        className="flex flex-col h-full border-r border-line bg-canvas shrink-0 select-none"
      >
        <div className="flex items-center justify-between px-3 py-2 bg-subtle border-b border-line shrink-0">
          <span className="text-xs font-semibold text-fg">
            包含文件 ({stashDetail?.files.length ?? 0})
          </span>
          {stashDetail && (
            <span className="text-[11px] font-mono flex items-center gap-1.5">
              <span className="text-[#3fb950]">+{stashDetail.totalAdditions}</span>
              <span className="text-[#f85149]">-{stashDetail.totalDeletions}</span>
            </span>
          )}
        </div>

        <div className="flex-1 overflow-y-auto py-1">
          {detailLoading ? (
            <div className="flex items-center justify-center h-full gap-2 text-xs text-fg-muted">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" />
              加载文件列表...
            </div>
          ) : !stashDetail || stashDetail.files.length === 0 ? (
            <div className="flex items-center justify-center h-full px-3 text-center text-xs text-fg-muted">
              {stashes.length === 0 ? '暂无内容' : '选择左侧 Stash 查看改动文件'}
            </div>
          ) : (
            stashDetail.files.map((file) => {
              const active = file.path === selectedFile;
              const name = file.path.split('/').pop() || file.path;
              const dir = file.path.includes('/') ? file.path.slice(0, file.path.lastIndexOf('/')) : '';
              return (
                <button
                  key={file.path}
                  type="button"
                  onClick={() => onSelectFile(file.path)}
                  className={`w-full flex items-center gap-2 px-2.5 py-1.5 text-left transition-colors ${
                    active ? 'bg-accent-subtle text-fg' : 'text-fg-secondary hover:bg-subtle'
                  }`}
                  title={file.path}
                >
                  <StatusBadge status={file.status} />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs truncate">{name}</div>
                    {dir && <div className="text-[10px] text-fg-subtle truncate">{dir}</div>}
                  </div>
                  <div className="text-[10px] font-mono shrink-0 flex items-center gap-1">
                    {file.isBinary ? (
                      <span className="text-fg-muted">BIN</span>
                    ) : (
                      <>
                        {file.additions > 0 && <span className="text-[#3fb950]">+{file.additions}</span>}
                        {file.deletions > 0 && <span className="text-[#f85149]">-{file.deletions}</span>}
                      </>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      <div
        onMouseDown={startResize(setFilesWidth, filesWidth, 180, 420)}
        className="w-1 cursor-col-resize bg-transparent hover:bg-accent/60 transition-colors shrink-0 -ml-0.5 z-10"
      />

      {/* Column 3: Diff Viewer */}
      <div className="flex-1 min-w-0 h-full">
        <DiffViewer
          diff={fileDiff}
          loading={diffLoading}
          mode={diffMode}
          onModeChange={onDiffModeChange}
          emptyMessage="选择贮藏中的文件查看 Diff"
        />
      </div>
    </div>
  );
};
