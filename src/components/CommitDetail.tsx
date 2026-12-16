import React, { useMemo, useState } from 'react';
import {
  Copy,
  FilePlus2,
  FilePenLine,
  FileMinus2,
  FileSymlink,
  Search,
  User,
  Clock,
  GitCommitHorizontal,
  Loader2,
  History,
} from 'lucide-react';
import { ChangedFile, CommitDetail as CommitDetailType, FileDiffResult } from '../types/git';
import { formatAbsoluteDate } from '../utils/formatters';
import { DiffViewer } from './DiffViewer';

interface CommitDetailProps {
  detail: CommitDetailType | null;
  loading: boolean;
  selectedFile: string | null;
  fileDiff: FileDiffResult | null;
  diffLoading: boolean;
  diffMode: 'unified' | 'split';
  onDiffModeChange: (mode: 'unified' | 'split') => void;
  onSelectFile: (filePath: string) => void;
  onJumpToCommit: (hash: string) => void;
  onOpenBlame: (filePath: string, ref: string) => void;
  onNotify: (msg: string) => void;
}

function StatusBadge({ status }: { status: ChangedFile['status'] }) {
  switch (status) {
    case 'A':
      return (
        <span className="inline-flex items-center gap-0.5 text-[11px] font-mono font-bold text-[#3fb950] shrink-0" title="新增">
          <FilePlus2 className="w-3.5 h-3.5" />A
        </span>
      );
    case 'D':
      return (
        <span className="inline-flex items-center gap-0.5 text-[11px] font-mono font-bold text-[#f85149] shrink-0" title="删除">
          <FileMinus2 className="w-3.5 h-3.5" />D
        </span>
      );
    case 'R':
    case 'C':
      return (
        <span className="inline-flex items-center gap-0.5 text-[11px] font-mono font-bold text-[#a371f7] shrink-0" title="重命名/复制">
          <FileSymlink className="w-3.5 h-3.5" />{status}
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-0.5 text-[11px] font-mono font-bold text-amber-500 shrink-0" title="修改">
          <FilePenLine className="w-3.5 h-3.5" />M
        </span>
      );
  }
}

export const CommitDetail: React.FC<CommitDetailProps> = ({
  detail,
  loading,
  selectedFile,
  fileDiff,
  diffLoading,
  diffMode,
  onDiffModeChange,
  onSelectFile,
  onJumpToCommit,
  onOpenBlame,
  onNotify,
}) => {
  const [fileFilter, setFileFilter] = useState('');
  const [fileListWidth, setFileListWidth] = useState(300);

  const filteredFiles = useMemo(() => {
    if (!detail) return [];
    const q = fileFilter.trim().toLowerCase();
    if (!q) return detail.files;
    return detail.files.filter(
      (f) => f.path.toLowerCase().includes(q) || f.oldPath?.toLowerCase().includes(q)
    );
  }, [detail, fileFilter]);

  const selectedFileMeta = useMemo(
    () => detail?.files.find((f) => f.path === selectedFile) || null,
    [detail, selectedFile]
  );

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = fileListWidth;

    const onMove = (ev: MouseEvent) => {
      const next = Math.max(200, Math.min(540, startW + (ev.clientX - startX)));
      setFileListWidth(next);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full bg-canvas text-fg-muted gap-2 text-xs">
        <Loader2 className="w-4 h-4 animate-spin text-accent" />
        正在加载提交详情...
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="flex items-center justify-center h-full bg-canvas text-fg-muted text-xs">
        点击上方提交记录查看详情与文件变更 Diff
      </div>
    );
  }

  const { commit } = detail;

  return (
    <div className="flex flex-col h-full bg-canvas min-h-0">
      {/* Commit Metadata Header */}
      <div className="px-4 py-2.5 bg-subtle border-b border-line shrink-0 space-y-1.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h3 className="text-[13.5px] font-semibold text-fg break-words leading-snug">
              {commit.subject}
            </h3>
            {commit.body && (
              <pre className="mt-1 text-xs text-fg-muted font-sans whitespace-pre-wrap max-h-20 overflow-y-auto">
                {commit.body}
              </pre>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0 text-[11px] font-mono">
            <span className="text-[#3fb950]">+{detail.totalAdditions}</span>
            <span className="text-[#f85149]">-{detail.totalDeletions}</span>
            <span className="px-1.5 py-0.5 rounded bg-muted text-fg-secondary">
              {detail.files.length} 个文件
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-fg-muted">
          <span className="inline-flex items-center gap-1">
            <GitCommitHorizontal className="w-3.5 h-3.5 text-accent" />
            <span className="font-mono text-fg-secondary">{commit.hash.slice(0, 12)}</span>
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(commit.hash);
                onNotify('已复制完整 Commit Hash');
              }}
              className="p-0.5 rounded hover:bg-hover hover:text-fg"
              title="复制完整 Hash"
            >
              <Copy className="w-3 h-3" />
            </button>
          </span>

          <span className="inline-flex items-center gap-1">
            <User className="w-3.5 h-3.5" />
            <span className="text-fg-secondary">{commit.authorName}</span>
            <span className="text-fg-subtle">&lt;{commit.authorEmail}&gt;</span>
          </span>

          <span className="inline-flex items-center gap-1">
            <Clock className="w-3.5 h-3.5" />
            <span>{formatAbsoluteDate(commit.authorDate)}</span>
          </span>

          {commit.parents.length > 0 && (
            <span className="inline-flex items-center gap-1">
              <span>父提交:</span>
              {commit.parents.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => onJumpToCommit(p)}
                  className="font-mono text-accent-link hover:underline px-1 rounded bg-muted"
                  title={`跳转到父提交 ${p}`}
                >
                  {p.slice(0, 7)}
                </button>
              ))}
            </span>
          )}
        </div>
      </div>

      {/* Bottom Split: Changed Files List | Diff Viewer */}
      <div className="flex-1 flex min-h-0">
        {/* Changed Files List */}
        <div
          style={{ width: fileListWidth }}
          className="flex flex-col h-full bg-canvas border-r border-line shrink-0"
        >
          <div className="p-2 border-b border-line-muted shrink-0">
            <div className="relative">
              <Search className="w-3 h-3 text-fg-subtle absolute left-2 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={fileFilter}
                onChange={(e) => setFileFilter(e.target.value)}
                placeholder={`过滤变更文件 (${detail.files.length})...`}
                className="w-full pl-6 pr-2 py-1 text-xs bg-subtle border border-line rounded text-fg placeholder-fg-subtle focus:outline-none focus:border-accent"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto py-1">
            {filteredFiles.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-fg-subtle">无变更文件</div>
            ) : (
              filteredFiles.map((file) => {
                const isSelected = file.path === selectedFile;
                const fileName = file.path.split('/').pop() || file.path;
                const dirPart = file.path.includes('/')
                  ? file.path.slice(0, file.path.lastIndexOf('/'))
                  : '';

                return (
                  <div
                    key={file.path}
                    onClick={() => onSelectFile(file.path)}
                    className={`group w-full flex items-center gap-2 px-2.5 py-1.5 text-left cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-accent-subtle text-fg'
                        : 'text-fg-secondary hover:bg-subtle'
                    }`}
                    title={file.oldPath ? `${file.oldPath} → ${file.path}` : file.path}
                  >
                    <StatusBadge status={file.status} />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs truncate">{fileName}</div>
                      {dirPart && <div className="text-[10px] text-fg-subtle truncate">{dirPart}</div>}
                    </div>
                    <div className="flex items-center gap-1 text-[10px] font-mono shrink-0 group-hover:hidden">
                      {file.isBinary ? (
                        <span className="text-fg-muted">BIN</span>
                      ) : (
                        <>
                          {file.additions > 0 && <span className="text-[#3fb950]">+{file.additions}</span>}
                          {file.deletions > 0 && <span className="text-[#f85149]">-{file.deletions}</span>}
                        </>
                      )}
                    </div>
                    {file.status !== 'D' && !file.isBinary && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenBlame(file.path, commit.hash);
                        }}
                        className="hidden group-hover:inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] bg-canvas hover:bg-hover text-accent border border-line shrink-0"
                        title="在此提交查看 Blame"
                      >
                        <History className="w-2.5 h-2.5" />
                        Blame
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Horizontal Resize Handle */}
        <div
          onMouseDown={startResize}
          className="w-1 cursor-col-resize bg-transparent hover:bg-accent/60 transition-colors shrink-0 -ml-0.5 z-10"
        />

        {/* Diff Viewer */}
        <div className="flex-1 min-w-0 h-full">
          <DiffViewer
            diff={fileDiff}
            loading={diffLoading}
            mode={diffMode}
            onModeChange={onDiffModeChange}
            onOpenBlame={
              selectedFileMeta && selectedFileMeta.status !== 'D'
                ? (fp) => onOpenBlame(fp, commit.hash)
                : undefined
            }
          />
        </div>
      </div>
    </div>
  );
};
