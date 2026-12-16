import { describe, it, expect } from 'vitest';
import { computeGraphLayout } from './graphLayout';
import { CommitSummary } from '../types/git';

function makeCommit(hash: string, parents: string[], subject = ''): CommitSummary {
  return {
    hash,
    shortHash: hash.slice(0, 7),
    parents,
    authorName: 'Dev',
    authorEmail: 'dev@example.com',
    authorDate: '2026-01-01T00:00:00Z',
    committerName: 'Dev',
    committerEmail: 'dev@example.com',
    committerDate: '2026-01-01T00:00:00Z',
    refs: [],
    subject,
    body: '',
  };
}

describe('computeGraphLayout', () => {
  it('lays out a simple linear history on lane 0', () => {
    const commits = [
      makeCommit('c3', ['c2']),
      makeCommit('c2', ['c1']),
      makeCommit('c1', []),
    ];
    const { rows, totalLanes } = computeGraphLayout(commits);
    expect(totalLanes).toBe(1);
    expect(rows.map((r) => r.lane)).toEqual([0, 0, 0]);
    expect(rows[0].topEdges).toHaveLength(0);
    expect(rows[0].bottomEdges).toHaveLength(1);
    expect(rows[2].bottomEdges).toHaveLength(0);
  });

  it('handles merge commit branching into lane 1 and converging back at common ancestor', () => {
    // M merges F into A; both A and F share base B
    const commits = [
      makeCommit('M', ['A', 'F']),
      makeCommit('F', ['B']),
      makeCommit('A', ['B']),
      makeCommit('B', []),
    ];
    const { rows, totalLanes } = computeGraphLayout(commits);
    expect(totalLanes).toBe(2);
    expect(rows[0].isMerge).toBe(true);
    expect(rows[0].lane).toBe(0);
    // M emits edges to lane 0 (A) and lane 1 (F)
    expect(rows[0].bottomEdges.map((e) => e.toLane).sort()).toEqual([0, 1]);
    // F sits on lane 1, A sits on lane 0
    expect(rows[1].lane).toBe(1);
    expect(rows[2].lane).toBe(0);
    // B converges cleanly onto lane 0
    expect(rows[3].lane).toBe(0);
  });

  it('reuses closed lanes for multiple independent branches', () => {
    const commits = [
      makeCommit('b1', ['base']),
      makeCommit('b2', ['base']),
      makeCommit('base', []),
    ];
    const { rows, totalLanes } = computeGraphLayout(commits);
    expect(totalLanes).toBe(2);
    expect(rows[0].lane).toBe(0);
    expect(rows[1].lane).toBe(1);
    // b2's parent 'base' is already expected on lane 0, so it curves into lane 0
    expect(rows[1].bottomEdges.some((e) => e.fromLane === 1 && e.toLane === 0)).toBe(true);
    expect(rows[2].lane).toBe(0);
  });
});
