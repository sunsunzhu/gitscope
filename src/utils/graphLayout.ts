import { CommitSummary } from '../types/git';

export const GRAPH_COLORS = [
  '#58a6ff', // Blue
  '#3fb950', // Green
  '#bc8cff', // Purple
  '#f0883e', // Orange
  '#f778ba', // Pink
  '#39c5cf', // Cyan
  '#e3b341', // Gold
  '#ff7b72', // Coral
  '#79c0ff', // Sky
  '#56d364', // Mint
];

export interface GraphEdge {
  fromLane: number;
  toLane: number;
  color: string;
}

export interface GraphRow {
  commit: CommitSummary;
  lane: number;
  color: string;
  isMerge: boolean;
  topEdges: GraphEdge[];
  bottomEdges: GraphEdge[];
  maxLane: number;
}

interface LaneSlot {
  expectedHash: string;
  color: string;
}

export function computeGraphLayout(commits: CommitSummary[]): {
  rows: GraphRow[];
  totalLanes: number;
} {
  let activeLanes: Array<LaneSlot | null> = [];
  let nextColorIndex = 0;
  let globalMaxLane = 0;

  const allocColor = () => {
    const color = GRAPH_COLORS[nextColorIndex % GRAPH_COLORS.length];
    nextColorIndex += 1;
    return color;
  };

  const findEmptySlot = (lanes: Array<LaneSlot | null>): number => {
    const idx = lanes.findIndex((s) => s === null);
    if (idx !== -1) return idx;
    lanes.push(null);
    return lanes.length - 1;
  };

  const rows: GraphRow[] = [];

  for (const commit of commits) {
    const topEdges: GraphEdge[] = [];
    const bottomEdges: GraphEdge[] = [];

    // 1. Locate all lanes currently expecting this commit hash
    const matchingIndices: number[] = [];
    for (let i = 0; i < activeLanes.length; i++) {
      if (activeLanes[i]?.expectedHash === commit.hash) {
        matchingIndices.push(i);
      }
    }

    let commitLane: number;
    let commitColor: string;

    if (matchingIndices.length > 0) {
      commitLane = matchingIndices[0];
      commitColor = activeLanes[commitLane]!.color;
      // Draw incoming edges from all matching lanes into commitLane
      for (const idx of matchingIndices) {
        topEdges.push({
          fromLane: idx,
          toLane: commitLane,
          color: activeLanes[idx]!.color,
        });
      }
    } else {
      // Branch tip / new head not expected by any child above
      commitLane = findEmptySlot(activeLanes);
      commitColor = allocColor();
    }

    // All non-matching occupied lanes pass straight through the top half
    const nextLanes: Array<LaneSlot | null> = activeLanes.map((slot, idx) => {
      if (matchingIndices.includes(idx)) {
        return null;
      }
      if (slot) {
        topEdges.push({
          fromLane: idx,
          toLane: idx,
          color: slot.color,
        });
        bottomEdges.push({
          fromLane: idx,
          toLane: idx,
          color: slot.color,
        });
      }
      return slot;
    });

    // Ensure nextLanes is at least commitLane + 1 in length
    while (nextLanes.length <= commitLane) {
      nextLanes.push(null);
    }

    // 2. Connect commit to its parents in the bottom half
    const parents = commit.parents;
    if (parents.length > 0) {
      // First parent continues on commitLane unless already tracked on a lane to the left
      const p0 = parents[0];
      const existingP0 = nextLanes.findIndex((s) => s?.expectedHash === p0);
      if (existingP0 !== -1 && existingP0 < commitLane) {
        bottomEdges.push({
          fromLane: commitLane,
          toLane: existingP0,
          color: commitColor,
        });
      } else {
        nextLanes[commitLane] = { expectedHash: p0, color: commitColor };
        bottomEdges.push({
          fromLane: commitLane,
          toLane: commitLane,
          color: commitColor,
        });
      }

      // Secondary parents (merge commits)
      for (let m = 1; m < parents.length; m++) {
        const pm = parents[m];
        const existingPm = nextLanes.findIndex((s) => s?.expectedHash === pm);
        if (existingPm !== -1) {
          bottomEdges.push({
            fromLane: commitLane,
            toLane: existingPm,
            color: nextLanes[existingPm]!.color,
          });
        } else {
          const newLane = findEmptySlot(nextLanes);
          const branchColor = allocColor();
          nextLanes[newLane] = { expectedHash: pm, color: branchColor };
          bottomEdges.push({
            fromLane: commitLane,
            toLane: newLane,
            color: branchColor,
          });
        }
      }
    }

    // Trim trailing null slots so lanes stay compact
    while (nextLanes.length > 0 && nextLanes[nextLanes.length - 1] === null) {
      nextLanes.pop();
    }

    const rowMaxLane = Math.max(
      commitLane,
      ...topEdges.map((e) => Math.max(e.fromLane, e.toLane)),
      ...bottomEdges.map((e) => Math.max(e.fromLane, e.toLane)),
      0
    );

    if (rowMaxLane > globalMaxLane) {
      globalMaxLane = rowMaxLane;
    }

    rows.push({
      commit,
      lane: commitLane,
      color: commitColor,
      isMerge: parents.length > 1,
      topEdges,
      bottomEdges,
      maxLane: rowMaxLane,
    });

    activeLanes = nextLanes;
  }

  return {
    rows,
    totalLanes: globalMaxLane + 1,
  };
}
