import React, { useMemo, useState } from 'react';
import {
  FileCode2,
  Search,
  Loader2,
  GitCommitHorizontal,
  AlertTriangle,
  History,
  PanelLeftClose,
  PanelLeftOpen,
  X,
} from 'lucide-react';
import { BlameResult, BranchInfo, WORKTREE_BLAME_SENTINEL } from '../types/git';
import { detectLanguage, highlightLinesBlock } from '../utils/syntaxHighlight';
import { formatAbsoluteDate, formatRelativeDate } from '../utils/formatters';

interface BlameViewProps {
  files: string[];
  filesLoading: boolean;
  activeRef: string;
  localBranches: BranchInfo[];
  selectedFile: string | null;
  blame: BlameResult | null;
  blameLoading: boolean;
  onSelectFile: (filePath: string) => void;
  onChangeRef: (nextRef: string) => void;
  onJumpToCommit: (hash: string) => void;
}

const HEATMAP_PALETTE = [
  '#3b82f6', // oldest - cool blue
  '#06b6d4', // cyan
  '#10b981', // emerald
  '#84cc16', // lime
  '#eab308', // yellow
  '#f97316', // orange
  '#ef4444', // newest - warm red-orange
];

function getHeatmapColor(time: number, minTime: number, maxTime: number, isUncommitted: boolean): string {
  if (isUncommitted) return '#a855f7';
  if (!time || maxTime <= minTime) return HEATMAP_PALETTE[HEATMAP_PALETTE.length - 1];
  const ratio = Math.max(0, Math.min(1, (time - minTime) / (maxTime - minTime)));
  const idx = Math.min(HEATMAP_PALETTE.length - 1, Math.floor(ratio * HEATMAP_PALETTE.length));
  return HEATMAP_PALETTE[idx];
}

export const BlameView: React.FC<BlameViewProps> = ({
  files,
  filesLoading,
  activeRef,
  localBranches,
  selectedFile,
  blame,
  blameLoading,
  onSelectFile,
  onChangeRef,
  onJumpToCommit,
}) => {
  const [fileFilter, setFileFilter] = useState('');
  const [codeFilter, setCodeFilter] = useState('');
  const [hoveredHash, setHoveredHash] = useState<string | null>(null);
  const [showFileList, setShowFileList] = useState(true);
  const [fileListWidth, setFileListWidth] = useState(270);

  const filteredFiles = useMemo(() => {
    const q = fileFilter.trim().toLowerCase();
    if (!q) return files.slice(0, 500);
    return files.filter((f) => f.toLowerCase().includes(q)).slice(0, 500);
  }, [files, fileFilter]);

  const language = useMemo(
    () => (blame ? detectLanguage(blame.filePath) : selectedFile ? detectLanguage(selectedFile) : null),
    [blame, selectedFile]
  );

  // Memoize whole-file syntax highlighting once per blame load (not per hover!)
  const highlightedByLine = useMemo(() => {
    if (!blame || blame.isBinary) return new Map<number, string>();
    const htmlLines = highlightLinesBlock(
      blame.lines.map((l) => l.content),
      language
    );
    const map = new Map<number, string>();
    blame.lines.forEach((l, i) => {
      map.set(l.lineNumber, htmlLines[i] ?? '&nbsp;');
    });
    return map;
  }, [blame, language]);

  const visibleLines = useMemo(() => {
    if (!blame) return [];
    const q = codeFilter.trim().toLowerCase();
    if (!q) return blame.lines;
    return blame.lines.filter(
      (l) =>
        l.content.toLowerCase().includes(q) ||
        l.author.toLowerCase().includes(q) ||
        l.summary.toLowerCase().includes(q) ||
        l.shortHash.toLowerCase().includes(q)
    );
  }, [blame, codeFilter]);

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = fileListWidth;
    const onMove = (ev: MouseEvent) => {
      setFileListWidth(Math.max(190, Math.min(460, startW + (ev.clientX - startX))));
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
      {/* Left: Tracked Files Browser */}
      {showFileList && (
        <>
          <div
            style={{ width: fileListWidth }}
            className="flex flex-col h-full border-r border-line bg-canvas shrink-0 select-none"
          >
            <div className="p-2 bg-subtle border-b border-line space-y-2 shrink-0">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-fg-muted">
                  仓库文件 ({files.length})
                </span>
                <select
                  value={activeRef}
                  onChange={(e) => onChangeRef(e.target.value)}
                  className="max-w-[140px] bg-canvas border border-line rounded px-1.5 py-0.5 text-[11px] font-mono text-fg focus:outline-none focus:border-accent"
                  title="选择 Blame 参考版本/分支"
                >
                  <option value="HEAD">HEAD</option>
                  <option value={WORKTREE_BLAME_SENTINEL}>工作区 (含未提交)</option>
                  {!localBranches.some((b) => b.name === activeRef) &&
                    activeRef !== 'HEAD' &&
                    activeRef !== WORKTREE_BLAME_SENTINEL && (
                      <option value={activeRef}>{activeRef.slice(0, 10)}</option>
                    )}
                  {localBranches.map((b) => (
                    <option key={b.name} value={b.name}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="relative">
                <Search className="w-3 h-3 text-fg-subtle absolute left-2 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={fileFilter}
                  onChange={(e) => setFileFilter(e.target.value)}
                  placeholder="搜索文件路径..."
                  className="w-full pl-6 pr-2 py-1 text-xs bg-canvas border border-line rounded text-fg placeholder-fg-subtle focus:outline-none focus:border-accent"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto py-1">
              {filesLoading ? (
                <div className="flex items-center justify-center h-full gap-2 text-xs text-fg-muted">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" />
                  读取文件列表...
                </div>
              ) : filteredFiles.length === 0 ? (
                <div className="px-3 py-6 text-center text-xs text-fg-muted">无匹配文件</div>
              ) : (
                filteredFiles.map((filePath) => {
                  const active = filePath === selectedFile;
                  const fileName = filePath.split('/').pop() || filePath;
                  const dirPart = filePath.includes('/')
                    ? filePath.slice(0, filePath.lastIndexOf('/'))
                    : '';
                  return (
                    <button
                      key={filePath}
                      type="button"
                      onClick={() => onSelectFile(filePath)}
                      className={`w-full flex items-center gap-2 px-2.5 py-1.5 text-left transition-colors ${
                        active ? 'bg-accent-subtle text-fg' : 'text-fg-secondary hover:bg-subtle'
                      }`}
                      title={filePath}
                    >
                      <FileCode2 className="w-3.5 h-3.5 text-fg-muted shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs truncate">{fileName}</div>
                        {dirPart && <div className="text-[10px] text-fg-subtle truncate">{dirPart}</div>}
                      </div>
                    </button>
                  );
                })
              )}
              {files.length > 500 && !fileFilter && (
                <div className="px-3 py-2 text-[10px] text-fg-subtle text-center">
                  仅显示前 500 项，请输入关键字精准筛选
                </div>
              )}
            </div>
          </div>

          <div
            onMouseDown={startResize}
            className="w-1 cursor-col-resize bg-transparent hover:bg-accent/60 transition-colors shrink-0 -ml-0.5 z-10"
          />
        </>
      )}

      {/* Right: Blame Code Viewer */}
      <div className="flex-1 flex flex-col min-w-0 h-full bg-canvas">
        {/* Blame Header */}
        <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-subtle border-b border-line shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setShowFileList(!showFileList)}
              className="p-1 rounded text-fg-muted hover:text-fg hover:bg-muted shrink-0"
              title={showFileList ? '收起文件列表' : '展开文件列表'}
            >
              {showFileList ? (
                <PanelLeftClose className="w-3.5 h-3.5" />
              ) : (
                <PanelLeftOpen className="w-3.5 h-3.5" />
              )}
            </button>
            <History className="w-3.5 h-3.5 text-accent shrink-0" />
            <span className="font-mono text-xs font-medium text-fg truncate" title={selectedFile || ''}>
              {selectedFile || 'Git Blame 代码追溯'}
            </span>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-muted text-accent-link shrink-0">
              @{activeRef === WORKTREE_BLAME_SENTINEL
                ? '工作区'
                : activeRef.length > 12
                ? activeRef.slice(0, 7)
                : activeRef}
            </span>
            {language && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted text-fg-muted uppercase shrink-0">
                {language}
              </span>
            )}
            {blame?.isTruncated && (
              <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-500 shrink-0">
                <AlertTriangle className="w-3 h-3" />
                仅展示前 5000 行
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Heatmap Legend */}
            <div className="hidden lg:flex items-center gap-1 text-[10px] text-fg-muted mr-1" title="颜色越暖表示提交时间越近">
              <span>旧</span>
              <div className="flex h-2 w-14 rounded-sm overflow-hidden">
                {HEATMAP_PALETTE.map((c) => (
                  <span key={c} style={{ backgroundColor: c }} className="flex-1" />
                ))}
              </div>
              <span>新</span>
            </div>

            <div className="relative w-44">
              <Search className="w-3 h-3 text-fg-subtle absolute left-2 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={codeFilter}
                onChange={(e) => setCodeFilter(e.target.value)}
                placeholder="筛选代码/作者/Hash..."
                className="w-full pl-6 pr-6 py-1 text-[11px] bg-canvas border border-line rounded text-fg placeholder-fg-subtle focus:outline-none focus:border-accent"
              />
              {codeFilter && (
                <button
                  type="button"
                  onClick={() => setCodeFilter('')}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 text-fg-muted hover:text-fg"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Blame Table Body */}
        <div className="flex-1 overflow-auto font-mono text-[12px] leading-[20px]">
          {blameLoading ? (
            <div className="flex items-center justify-center h-full gap-2 text-fg-muted text-xs">
              <Loader2 className="w-4 h-4 animate-spin text-accent" />
              正在计算 Git Blame...
            </div>
          ) : !selectedFile || !blame ? (
            <div className="flex flex-col items-center justify-center h-full text-fg-muted gap-1.5">
              <GitCommitHorizontal className="w-7 h-7 opacity-40" />
              <span className="text-xs">请在左侧选择一个文件查看逐行提交追溯 (Git Blame)</span>
            </div>
          ) : blame.isBinary ? (
            <div className="flex flex-col items-center justify-center h-full text-fg-muted gap-1">
              <span className="text-sm text-fg-secondary">二进制文件不支持 Blame 视图</span>
              <span className="text-xs">{blame.filePath}</span>
            </div>
          ) : visibleLines.length === 0 ? (
            <div className="flex items-center justify-center h-full text-fg-muted text-xs">
              无匹配的代码行
            </div>
          ) : (
            <table className="w-full border-collapse table-fixed">
              <colgroup>
                <col className="w-[4px]" />
                <col className="w-[290px]" />
                <col className="w-[48px]" />
                <col />
              </colgroup>
              <tbody>
                {visibleLines.map((line, idx) => {
                  const prev = idx > 0 ? visibleLines[idx - 1] : null;
                  const isGroupStart = !prev || prev.hash !== line.hash;
                  const isHighlighted = hoveredHash === line.hash;
                  const heatColor = getHeatmapColor(
                    line.authorTime,
                    blame.minTime,
                    blame.maxTime,
                    line.isUncommitted
                  );

                  return (
                    <tr
                      key={line.lineNumber}
                      onMouseEnter={() => setHoveredHash(line.hash)}
                      onMouseLeave={() => setHoveredHash(null)}
                      className={`${isGroupStart && idx > 0 ? 'border-t border-line-muted' : ''} ${
                        isHighlighted ? 'bg-accent-subtle/60' : ''
                      }`}
                    >
                      {/* Age Heatmap Bar */}
                      <td style={{ backgroundColor: heatColor }} className="p-0" />

                      {/* Blame Metadata Gutter */}
                      <td
                        className="px-2 py-0 bg-subtle/50 border-r border-line-muted select-none align-middle overflow-hidden"
                        title={`${line.shortHash} · ${line.author} (${formatAbsoluteDate(
                          line.authorDate
                        )})\n${line.summary}`}
                      >
                        {isGroupStart ? (
                          <div className="flex items-center gap-1.5 text-[11px] truncate">
                            {line.isUncommitted ? (
                              <span className="text-purple-500 font-semibold shrink-0 w-[52px]">
                                未提交
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onJumpToCommit(line.hash)}
                                className="text-accent-link hover:underline shrink-0 w-[52px] text-left"
                                title={`跳转到提交 ${line.hash}`}
                              >
                                {line.shortHash}
                              </button>
                            )}
                            <span className="text-fg-secondary truncate w-[78px] shrink-0">
                              {line.author}
                            </span>
                            <span className="text-fg-subtle text-[10px] shrink-0 w-[58px]">
                              {line.isUncommitted ? '本地' : formatRelativeDate(line.authorDate)}
                            </span>
                            <span className="text-fg-muted truncate flex-1 font-sans text-[11px]">
                              {line.summary}
                            </span>
                          </div>
                        ) : (
                          <div className="h-[20px]" />
                        )}
                      </td>

                      {/* Line Number */}
                      <td className="px-2 text-right select-none text-[11px] text-fg-subtle border-r border-line-muted">
                        {line.lineNumber}
                      </td>

                      {/* Highlighted Source Code */}
                      <td className="px-2.5 whitespace-pre overflow-x-visible text-fg">
                        <span
                          dangerouslySetInnerHTML={{
                            __html: highlightedByLine.get(line.lineNumber) ?? '&nbsp;',
                          }}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};
