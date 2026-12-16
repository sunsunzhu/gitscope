import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Copy,
  GitBranch,
  GitCommitHorizontal,
  GitPullRequestArrow,
  RotateCcw,
  Tag,
  Check,
  Loader2,
} from 'lucide-react';
import { CommitRef, CommitSummary } from '../types/git';
import { computeGraphLayout, GraphEdge, GraphRow } from '../utils/graphLayout';
import { formatAbsoluteDate, formatRelativeDate } from '../utils/formatters';

const ROW_HEIGHT = 30;
const LANE_WIDTH = 16;
const GRAPH_PADDING_X = 12;

interface CommitGraphProps {
  commits: CommitSummary[];
  selectedHash: string | null;
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  onSelectCommit: (hash: string) => void;
  onLoadMore: () => void;
  onCreateBranch: (hash: string) => void;
  onCheckoutCommit: (hash: string) => void;
  onCherryPick: (hash: string) => void;
  onResetBranch: (hash: string, mode: 'soft' | 'mixed') => void;
  onNotify: (msg: string) => void;
}

function renderEdgePath(edge: GraphEdge, isTop: boolean): string {
  const x1 = GRAPH_PADDING_X + edge.fromLane * LANE_WIDTH;
  const x2 = GRAPH_PADDING_X + edge.toLane * LANE_WIDTH;
  const yStart = isTop ? 0 : ROW_HEIGHT / 2;
  const yEnd = isTop ? ROW_HEIGHT / 2 : ROW_HEIGHT;

  if (x1 === x2) {
    return `M ${x1} ${yStart} L ${x2} ${yEnd}`;
  }
  const midY = (yStart + yEnd) / 2;
  return `M ${x1} ${yStart} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${yEnd}`;
}

const RefBadge: React.FC<{ refItem: CommitRef }> = ({ refItem }) => {
  if (refItem.type === 'local') {
    const style = refItem.isCurrentHead
      ? {
          backgroundColor: 'var(--badge-head-bg)',
          color: 'var(--badge-head-fg)',
          borderColor: 'var(--badge-head-border)',
        }
      : {
          backgroundColor: 'var(--badge-local-bg)',
          color: 'var(--badge-local-fg)',
          borderColor: 'var(--badge-local-border)',
        };
    return (
      <span
        style={style}
        className="inline-flex items-center gap-1 px-1.5 py-[1px] rounded text-[11px] font-medium shrink-0 border"
      >
        {refItem.isCurrentHead && <Check className="w-2.5 h-2.5" />}
        <GitBranch className="w-2.5 h-2.5" />
        {refItem.name}
      </span>
    );
  }
  if (refItem.type === 'remote') {
    return (
      <span
        style={{
          backgroundColor: 'var(--badge-remote-bg)',
          color: 'var(--badge-remote-fg)',
          borderColor: 'var(--badge-remote-border)',
        }}
        className="inline-flex items-center gap-1 px-1.5 py-[1px] rounded text-[11px] shrink-0 border"
      >
        {refItem.name}
      </span>
    );
  }
  if (refItem.type === 'tag') {
    return (
      <span
        style={{
          backgroundColor: 'var(--badge-tag-bg)',
          color: 'var(--badge-tag-fg)',
          borderColor: 'var(--badge-tag-border)',
        }}
        className="inline-flex items-center gap-1 px-1.5 py-[1px] rounded text-[11px] shrink-0 border"
      >
        <Tag className="w-2.5 h-2.5" />
        {refItem.name}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-1.5 py-[1px] rounded text-[11px] font-semibold shrink-0 bg-rose-500/15 text-rose-500 border border-rose-500/40">
      HEAD
    </span>
  );
};

export const CommitGraph: React.FC<CommitGraphProps> = ({
  commits,
  selectedHash,
  loading,
  loadingMore,
  hasMore,
  onSelectCommit,
  onLoadMore,
  onCreateBranch,
  onCheckoutCommit,
  onCherryPick,
  onResetBranch,
  onNotify,
}) => {
  const listRef = useRef<HTMLDivElement>(null);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    commit: CommitSummary;
  } | null>(null);

  const { rows, totalLanes } = useMemo(() => computeGraphLayout(commits), [commits]);

  const graphColumnWidth = Math.max(52, Math.min(260, GRAPH_PADDING_X * 2 + totalLanes * LANE_WIDTH));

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

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (rows.length === 0) return;
    const currentIdx = rows.findIndex((r) => r.commit.hash === selectedHash);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const next = Math.min(rows.length - 1, currentIdx + 1);
      onSelectCommit(rows[next].commit.hash);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prev = Math.max(0, currentIdx <= 0 ? 0 : currentIdx - 1);
      onSelectCommit(rows[prev].commit.hash);
    }
  };

  useEffect(() => {
    if (!selectedHash || !listRef.current) return;
    const el = listRef.current.querySelector(`[data-commit-hash="${selectedHash}"]`);
    if (el) {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [selectedHash]);

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onNotify(`已复制 ${label}`);
    } catch {
      onNotify('复制失败');
    }
  };

  return (
    <div
      className="flex flex-col h-full bg-canvas outline-none select-none min-h-0"
      tabIndex={0}
      onKeyDown={handleKeyDown}
    >
      {/* Table Header */}
      <div className="flex items-center h-7 px-2 bg-subtle border-b border-line text-[11px] font-semibold text-fg-muted shrink-0">
        <div style={{ width: graphColumnWidth }} className="shrink-0 pl-1">
          拓扑图
        </div>
        <div className="flex-1 min-w-0 px-2">提交信息与引用</div>
        <div className="w-[130px] shrink-0 px-2">作者</div>
        <div className="w-[100px] shrink-0 px-2 text-right">时间</div>
        <div className="w-[74px] shrink-0 px-2 text-right font-mono">Hash</div>
      </div>

      {/* Commit Rows */}
      <div ref={listRef} className="flex-1 overflow-y-auto overflow-x-hidden relative">
        {loading ? (
          <div className="flex items-center justify-center h-full gap-2 text-fg-muted text-xs">
            <Loader2 className="w-4 h-4 animate-spin text-accent" />
            正在读取提交历史...
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-fg-muted gap-1">
            <GitCommitHorizontal className="w-7 h-7 opacity-40" />
            <span className="text-xs">暂无匹配的提交记录</span>
          </div>
        ) : (
          <>
            {rows.map((row: GraphRow) => {
              const { commit } = row;
              const isSelected = commit.hash === selectedHash;
              const isHead = commit.refs.some((r) => r.isCurrentHead);
              const cx = GRAPH_PADDING_X + row.lane * LANE_WIDTH;
              const cy = ROW_HEIGHT / 2;

              return (
                <div
                  key={commit.hash}
                  data-commit-hash={commit.hash}
                  onClick={() => onSelectCommit(commit.hash)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    onSelectCommit(commit.hash);
                    setContextMenu({
                      x: Math.min(e.clientX, window.innerWidth - 220),
                      y: Math.min(e.clientY, window.innerHeight - 240),
                      commit,
                    });
                  }}
                  style={{ height: ROW_HEIGHT }}
                  className={`flex items-center px-2 cursor-pointer border-b border-line-muted/60 transition-colors ${
                    isSelected
                      ? 'bg-accent-subtle text-fg'
                      : 'hover:bg-subtle text-fg-secondary'
                  }`}
                >
                  {/* SVG Graph Cell */}
                  <div style={{ width: graphColumnWidth, height: ROW_HEIGHT }} className="shrink-0 overflow-visible">
                    <svg width={graphColumnWidth} height={ROW_HEIGHT} className="block overflow-visible">
                      {row.topEdges.map((edge, idx) => (
                        <path
                          key={`t-${idx}`}
                          d={renderEdgePath(edge, true)}
                          fill="none"
                          stroke={edge.color}
                          strokeWidth={2}
                          strokeLinecap="round"
                        />
                      ))}
                      {row.bottomEdges.map((edge, idx) => (
                        <path
                          key={`b-${idx}`}
                          d={renderEdgePath(edge, false)}
                          fill="none"
                          stroke={edge.color}
                          strokeWidth={2}
                          strokeLinecap="round"
                        />
                      ))}

                      {isHead && (
                        <circle
                          cx={cx}
                          cy={cy}
                          r={7}
                          fill="none"
                          stroke={row.color}
                          strokeWidth={1.5}
                          opacity={0.65}
                        />
                      )}
                      {row.isMerge ? (
                        <circle
                          cx={cx}
                          cy={cy}
                          r={4.5}
                          fill="var(--bg-canvas)"
                          stroke={row.color}
                          strokeWidth={2.2}
                        />
                      ) : (
                        <circle
                          cx={cx}
                          cy={cy}
                          r={4}
                          fill={row.color}
                          stroke="var(--bg-canvas)"
                          strokeWidth={1.2}
                        />
                      )}
                    </svg>
                  </div>

                  {/* Refs + Subject */}
                  <div className="flex-1 min-w-0 px-2 flex items-center gap-1.5 overflow-hidden">
                    {commit.refs.map((refItem, idx) => (
                      <RefBadge key={`${refItem.type}-${refItem.name}-${idx}`} refItem={refItem} />
                    ))}
                    <span
                      className={`text-[12.5px] truncate ${isSelected ? 'text-fg font-semibold' : 'text-fg'}`}
                      title={commit.subject}
                    >
                      {commit.subject || '(无提交说明)'}
                    </span>
                  </div>

                  {/* Author */}
                  <div
                    className="w-[130px] shrink-0 px-2 text-xs text-fg-muted truncate"
                    title={`${commit.authorName} <${commit.authorEmail}>`}
                  >
                    {commit.authorName}
                  </div>

                  {/* Date */}
                  <div
                    className="w-[100px] shrink-0 px-2 text-[11px] text-fg-muted text-right truncate"
                    title={formatAbsoluteDate(commit.authorDate)}
                  >
                    {formatRelativeDate(commit.authorDate)}
                  </div>

                  {/* Short Hash */}
                  <div className="w-[74px] shrink-0 px-2 text-right">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        copyText(commit.hash, commit.shortHash);
                      }}
                      className="font-mono text-[11px] text-accent-link hover:underline"
                      title={`点击复制完整 Hash: ${commit.hash}`}
                    >
                      {commit.shortHash}
                    </button>
                  </div>
                </div>
              );
            })}

            {hasMore && (
              <div className="flex justify-center py-3">
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={onLoadMore}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs bg-muted hover:bg-hover text-fg-secondary border border-line disabled:opacity-50"
                >
                  {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  加载更多提交记录
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* Context Menu */}
      {contextMenu && (
        <div
          style={{ left: contextMenu.x, top: contextMenu.y }}
          className="fixed z-50 w-52 py-1 bg-overlay border border-line rounded-lg shadow-2xl text-xs text-fg-secondary"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="px-3 py-1 text-[10px] font-mono text-fg-muted border-b border-line truncate">
            {contextMenu.commit.shortHash} · {contextMenu.commit.subject}
          </div>
          <button
            type="button"
            onClick={() => {
              onCreateBranch(contextMenu.commit.hash);
              setContextMenu(null);
            }}
            className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-muted text-left"
          >
            <GitBranch className="w-3.5 h-3.5 text-[#3fb950]" />
            在此提交创建分支...
          </button>
          <button
            type="button"
            onClick={() => {
              onCheckoutCommit(contextMenu.commit.hash);
              setContextMenu(null);
            }}
            className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-muted text-left"
          >
            <GitCommitHorizontal className="w-3.5 h-3.5 text-accent" />
            分离检出此提交 (Detached)
          </button>
          <button
            type="button"
            onClick={() => {
              onCherryPick(contextMenu.commit.hash);
              setContextMenu(null);
            }}
            className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-muted text-left"
          >
            <GitPullRequestArrow className="w-3.5 h-3.5 text-[#a371f7]" />
            Cherry-pick 到当前分支
          </button>

          <div className="my-1 border-t border-line" />

          <button
            type="button"
            onClick={() => {
              onResetBranch(contextMenu.commit.hash, 'soft');
              setContextMenu(null);
            }}
            className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-muted text-left text-amber-500"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset --soft 到此提交
          </button>
          <button
            type="button"
            onClick={() => {
              onResetBranch(contextMenu.commit.hash, 'mixed');
              setContextMenu(null);
            }}
            className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-muted text-left text-amber-600"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset --mixed 到此提交
          </button>

          <div className="my-1 border-t border-line" />

          <button
            type="button"
            onClick={() => {
              copyText(contextMenu.commit.hash, '完整 Hash');
              setContextMenu(null);
            }}
            className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-muted text-left"
          >
            <Copy className="w-3.5 h-3.5 text-fg-muted" />
            复制完整 Commit Hash
          </button>
          <button
            type="button"
            onClick={() => {
              copyText(contextMenu.commit.subject, '提交信息');
              setContextMenu(null);
            }}
            className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-muted text-left"
          >
            <Copy className="w-3.5 h-3.5 text-fg-muted" />
            复制提交信息
          </button>
        </div>
      )}
    </div>
  );
};
