import React, { useMemo } from 'react';
import { Columns2, AlignJustify, FileCode2, AlertTriangle, History } from 'lucide-react';
import { FileDiffResult } from '../types/git';
import { parseUnifiedDiff, buildSplitRows } from '../utils/diffParser';
import { detectLanguage, escapeHtml, highlightLinesBlock } from '../utils/syntaxHighlight';

interface DiffViewerProps {
  diff: FileDiffResult | null;
  loading: boolean;
  mode: 'unified' | 'split';
  onModeChange: (mode: 'unified' | 'split') => void;
  emptyMessage?: string;
  onOpenBlame?: (filePath: string) => void;
}

export const DiffViewer: React.FC<DiffViewerProps> = ({
  diff,
  loading,
  mode,
  onModeChange,
  emptyMessage = '在左侧选择一个文件以查看代码差异',
  onOpenBlame,
}) => {
  const language = useMemo(() => (diff ? detectLanguage(diff.filePath) : null), [diff]);
  const hunks = useMemo(() => (diff && !diff.isBinary ? parseUnifiedDiff(diff.diffText) : []), [diff]);

  // Highlight old-side and new-side lines as two multi-line blocks per hunk so multi-line comments/strings highlight accurately
  const highlightedHunks = useMemo(
    () =>
      hunks.map((hunk) => {
        const oldContents: string[] = [];
        const newContents: string[] = [];
        for (const line of hunk.lines) {
          if (line.type === 'context' || line.type === 'del') oldContents.push(line.content);
          if (line.type === 'context' || line.type === 'add') newContents.push(line.content);
        }
        const oldHtmls = highlightLinesBlock(oldContents, language);
        const newHtmls = highlightLinesBlock(newContents, language);

        let oi = 0;
        let ni = 0;
        return {
          ...hunk,
          lines: hunk.lines.map((line) => {
            let oldHtml = '';
            let newHtml = '';
            if (line.type === 'context') {
              oldHtml = oldHtmls[oi++] ?? '&nbsp;';
              newHtml = newHtmls[ni++] ?? '&nbsp;';
              return { ...line, html: newHtml, oldHtml, newHtml };
            }
            if (line.type === 'del') {
              oldHtml = oldHtmls[oi++] ?? '&nbsp;';
              return { ...line, html: oldHtml, oldHtml, newHtml: '' };
            }
            if (line.type === 'add') {
              newHtml = newHtmls[ni++] ?? '&nbsp;';
              return { ...line, html: newHtml, oldHtml: '', newHtml };
            }
            const metaHtml = escapeHtml(line.content) || '&nbsp;';
            return { ...line, html: metaHtml, oldHtml: metaHtml, newHtml: metaHtml };
          }),
        };
      }),
    [hunks, language]
  );

  const splitRows = useMemo(() => {
    if (mode !== 'split') return [];
    const oldHtmlByLine = new Map<string, string>();
    const newHtmlByLine = new Map<string, string>();
    highlightedHunks.forEach((hunk, hi) => {
      hunk.lines.forEach((l) => {
        if (l.oldLine !== undefined) oldHtmlByLine.set(`${hi}:${l.oldLine}`, l.oldHtml);
        if (l.newLine !== undefined) newHtmlByLine.set(`${hi}:${l.newLine}`, l.newHtml);
      });
    });

    let hunkIdx = -1;
    return buildSplitRows(hunks).map((row) => {
      if (row.isHunkHeader) {
        hunkIdx++;
        return row;
      }
      const leftHtml =
        row.left && row.left.type !== 'empty'
          ? (row.left.lineNumber !== undefined
              ? oldHtmlByLine.get(`${hunkIdx}:${row.left.lineNumber}`)
              : undefined) ?? escapeHtml(row.left.content)
          : '';
      const rightHtml =
        row.right && row.right.type !== 'empty'
          ? (row.right.lineNumber !== undefined
              ? newHtmlByLine.get(`${hunkIdx}:${row.right.lineNumber}`)
              : undefined) ?? escapeHtml(row.right.content)
          : '';
      return { ...row, leftHtml, rightHtml };
    });
  }, [mode, hunks, highlightedHunks]);

  return (
    <div className="flex flex-col h-full bg-canvas min-w-0">
      {/* Diff Header */}
      <div className="flex items-center justify-between px-3 py-1.5 bg-subtle border-b border-line shrink-0 gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <FileCode2 className="w-3.5 h-3.5 text-fg-muted shrink-0" />
          <span className="font-mono text-xs text-fg truncate" title={diff?.filePath}>
            {diff?.filePath || 'Diff 查看器'}
          </span>
          {language && (
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted text-fg-muted uppercase shrink-0">
              {language}
            </span>
          )}
          {diff?.isTruncated && (
            <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-500 shrink-0">
              <AlertTriangle className="w-3 h-3" />
              文件较大，已截断显示前 512KB
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {diff && onOpenBlame && !diff.isBinary && (
            <button
              type="button"
              onClick={() => onOpenBlame(diff.filePath)}
              className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] rounded bg-canvas hover:bg-muted text-fg-secondary hover:text-fg border border-line transition-colors"
              title="查看该文件的 Git Blame 逐行提交追溯"
            >
              <History className="w-3 h-3 text-accent" />
              Blame
            </button>
          )}

          <div className="flex items-center bg-canvas rounded-md p-0.5 border border-line shrink-0">
            <button
              type="button"
              onClick={() => onModeChange('unified')}
              className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] rounded transition-colors ${
                mode === 'unified'
                  ? 'bg-muted text-fg font-medium'
                  : 'text-fg-muted hover:text-fg'
              }`}
              title="Unified 视图"
            >
              <AlignJustify className="w-3 h-3" />
              Unified
            </button>
            <button
              type="button"
              onClick={() => onModeChange('split')}
              className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] rounded transition-colors ${
                mode === 'split'
                  ? 'bg-muted text-fg font-medium'
                  : 'text-fg-muted hover:text-fg'
              }`}
              title="Split 并排对比视图"
            >
              <Columns2 className="w-3 h-3" />
              Split
            </button>
          </div>
        </div>
      </div>

      {/* Diff Body */}
      <div className="flex-1 overflow-auto font-mono text-[12px] leading-[19px]">
        {loading ? (
          <div className="flex items-center justify-center h-full text-fg-muted text-xs">
            正在加载差异...
          </div>
        ) : !diff ? (
          <div className="flex items-center justify-center h-full text-fg-muted text-xs">
            {emptyMessage}
          </div>
        ) : diff.isBinary ? (
          <div className="flex flex-col items-center justify-center h-full text-fg-muted gap-1.5">
            <span className="text-sm text-fg-secondary">二进制文件无法直接展示文本差异</span>
            <span className="text-xs">{diff.filePath}</span>
          </div>
        ) : hunks.length === 0 ? (
          <div className="flex items-center justify-center h-full text-fg-muted text-xs">
            无文本内容变更（可能仅更改了文件权限、重命名或空文件）
          </div>
        ) : mode === 'unified' ? (
          <table className="w-full border-collapse table-fixed">
            <colgroup>
              <col className="w-[46px]" />
              <col className="w-[46px]" />
              <col className="w-[20px]" />
              <col />
            </colgroup>
            <tbody>
              {highlightedHunks.map((hunk, hi) => (
                <React.Fragment key={hi}>
                  <tr
                    style={{
                      backgroundColor: 'var(--diff-hunk-bg)',
                      color: 'var(--diff-hunk-fg)',
                    }}
                    className="select-none"
                  >
                    <td colSpan={3} className="px-2 py-0.5 text-right text-[11px] border-y border-line-muted">
                      ···
                    </td>
                    <td className="px-2 py-0.5 text-[11px] border-y border-line-muted whitespace-pre">
                      {hunk.header}
                    </td>
                  </tr>
                  {hunk.lines.map((line, li) => {
                    const rowStyle: React.CSSProperties =
                      line.type === 'add'
                        ? { backgroundColor: 'var(--diff-add-bg)' }
                        : line.type === 'del'
                        ? { backgroundColor: 'var(--diff-del-bg)' }
                        : line.type === 'meta'
                        ? { backgroundColor: 'var(--bg-subtle)', color: 'var(--fg-muted)' }
                        : {};
                    const gutterStyle: React.CSSProperties =
                      line.type === 'add'
                        ? { backgroundColor: 'var(--diff-add-gutter)', color: 'var(--diff-add-fg)' }
                        : line.type === 'del'
                        ? { backgroundColor: 'var(--diff-del-gutter)', color: 'var(--diff-del-fg)' }
                        : { color: 'var(--fg-subtle)' };
                    const sign = line.type === 'add' ? '+' : line.type === 'del' ? '-' : ' ';

                    return (
                      <tr key={`${hi}-${li}`} style={rowStyle}>
                        <td
                          style={gutterStyle}
                          className="px-1.5 text-right select-none text-[11px] border-r border-line-muted"
                        >
                          {line.oldLine ?? ''}
                        </td>
                        <td
                          style={gutterStyle}
                          className="px-1.5 text-right select-none text-[11px] border-r border-line-muted"
                        >
                          {line.newLine ?? ''}
                        </td>
                        <td
                          style={{
                            color:
                              line.type === 'add'
                                ? 'var(--diff-add-fg)'
                                : line.type === 'del'
                                ? 'var(--diff-del-fg)'
                                : 'transparent',
                          }}
                          className="text-center select-none font-bold"
                        >
                          {sign}
                        </td>
                        <td className="px-2 whitespace-pre overflow-x-visible text-fg">
                          <span dangerouslySetInnerHTML={{ __html: line.html }} />
                        </td>
                      </tr>
                    );
                  })}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        ) : (
          <table className="w-full border-collapse table-fixed">
            <colgroup>
              <col className="w-[44px]" />
              <col className="w-[18px]" />
              <col className="w-[calc(50%-62px)]" />
              <col className="w-[44px]" />
              <col className="w-[18px]" />
              <col className="w-[calc(50%-62px)]" />
            </colgroup>
            <tbody>
              {splitRows.map((row, idx) => {
                if (row.isHunkHeader) {
                  return (
                    <tr
                      key={idx}
                      style={{
                        backgroundColor: 'var(--diff-hunk-bg)',
                        color: 'var(--diff-hunk-fg)',
                      }}
                      className="select-none"
                    >
                      <td colSpan={6} className="px-3 py-0.5 text-[11px] border-y border-line-muted whitespace-pre">
                        {row.hunkHeader}
                      </td>
                    </tr>
                  );
                }

                const left = row.left!;
                const right = row.right!;

                const leftBgStyle: React.CSSProperties =
                  left.type === 'del'
                    ? { backgroundColor: 'var(--diff-del-bg)' }
                    : left.type === 'empty'
                    ? { backgroundColor: 'var(--diff-empty-bg)' }
                    : {};
                const rightBgStyle: React.CSSProperties =
                  right.type === 'add'
                    ? { backgroundColor: 'var(--diff-add-bg)' }
                    : right.type === 'empty'
                    ? { backgroundColor: 'var(--diff-empty-bg)' }
                    : {};

                return (
                  <tr key={idx}>
                    {/* Left side */}
                    <td
                      style={
                        left.type === 'del'
                          ? { backgroundColor: 'var(--diff-del-gutter)', color: 'var(--diff-del-fg)' }
                          : left.type === 'empty'
                          ? { backgroundColor: 'var(--diff-empty-bg)', color: 'var(--fg-subtle)' }
                          : { color: 'var(--fg-subtle)' }
                      }
                      className="px-1.5 text-right select-none text-[11px] border-r border-line-muted"
                    >
                      {left.lineNumber ?? ''}
                    </td>
                    <td
                      style={{
                        ...leftBgStyle,
                        color: left.type === 'del' ? 'var(--diff-del-fg)' : 'transparent',
                      }}
                      className="text-center select-none font-bold"
                    >
                      {left.type === 'del' ? '-' : ' '}
                    </td>
                    <td
                      style={leftBgStyle}
                      className="px-2 whitespace-pre overflow-hidden text-ellipsis border-r border-line text-fg"
                      title={left.content}
                    >
                      {left.type !== 'empty' && (
                        <span
                          dangerouslySetInnerHTML={{
                            __html: (row as any).leftHtml || '',
                          }}
                        />
                      )}
                    </td>

                    {/* Right side */}
                    <td
                      style={
                        right.type === 'add'
                          ? { backgroundColor: 'var(--diff-add-gutter)', color: 'var(--diff-add-fg)' }
                          : right.type === 'empty'
                          ? { backgroundColor: 'var(--diff-empty-bg)', color: 'var(--fg-subtle)' }
                          : { color: 'var(--fg-subtle)' }
                      }
                      className="px-1.5 text-right select-none text-[11px] border-r border-line-muted"
                    >
                      {right.lineNumber ?? ''}
                    </td>
                    <td
                      style={{
                        ...rightBgStyle,
                        color: right.type === 'add' ? 'var(--diff-add-fg)' : 'transparent',
                      }}
                      className="text-center select-none font-bold"
                    >
                      {right.type === 'add' ? '+' : ' '}
                    </td>
                    <td
                      style={rightBgStyle}
                      className="px-2 whitespace-pre overflow-hidden text-ellipsis text-fg"
                      title={right.content}
                    >
                      {right.type !== 'empty' && (
                        <span
                          dangerouslySetInnerHTML={{
                            __html: (row as any).rightHtml || '',
                          }}
                        />
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
