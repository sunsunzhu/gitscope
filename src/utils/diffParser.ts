export type DiffLineType = 'context' | 'add' | 'del' | 'meta';

export interface DiffLine {
  type: DiffLineType;
  content: string;
  oldLine?: number;
  newLine?: number;
}

export interface DiffHunk {
  header: string;
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  lines: DiffLine[];
}

export interface SplitDiffCell {
  type: DiffLineType | 'empty';
  content: string;
  lineNumber?: number;
}

export interface SplitDiffRow {
  isHunkHeader?: boolean;
  hunkHeader?: string;
  left?: SplitDiffCell;
  right?: SplitDiffCell;
}

const HUNK_REGEX = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/;

export function parseUnifiedDiff(diffText: string): DiffHunk[] {
  if (!diffText) return [];
  const rawLines = diffText.split(/\r?\n/);
  const hunks: DiffHunk[] = [];
  let currentHunk: DiffHunk | null = null;
  let oldLine = 0;
  let newLine = 0;

  for (const raw of rawLines) {
    const hunkMatch = raw.match(HUNK_REGEX);
    if (hunkMatch) {
      oldLine = parseInt(hunkMatch[1], 10);
      const oldCount = hunkMatch[2] !== undefined ? parseInt(hunkMatch[2], 10) : 1;
      newLine = parseInt(hunkMatch[3], 10);
      const newCount = hunkMatch[4] !== undefined ? parseInt(hunkMatch[4], 10) : 1;
      currentHunk = {
        header: raw,
        oldStart: oldLine,
        oldCount,
        newStart: newLine,
        newCount,
        lines: [],
      };
      hunks.push(currentHunk);
      continue;
    }

    if (!currentHunk) continue;

    if (raw.startsWith('+')) {
      currentHunk.lines.push({
        type: 'add',
        content: raw.slice(1),
        newLine: newLine++,
      });
    } else if (raw.startsWith('-')) {
      currentHunk.lines.push({
        type: 'del',
        content: raw.slice(1),
        oldLine: oldLine++,
      });
    } else if (raw.startsWith(' ')) {
      currentHunk.lines.push({
        type: 'context',
        content: raw.slice(1),
        oldLine: oldLine++,
        newLine: newLine++,
      });
    } else if (raw.startsWith('\\')) {
      currentHunk.lines.push({
        type: 'meta',
        content: raw,
      });
    }
  }

  return hunks;
}

export function buildSplitRows(hunks: DiffHunk[]): SplitDiffRow[] {
  const rows: SplitDiffRow[] = [];

  for (const hunk of hunks) {
    rows.push({ isHunkHeader: true, hunkHeader: hunk.header });

    let i = 0;
    const lines = hunk.lines;
    while (i < lines.length) {
      const line = lines[i];

      if (line.type === 'context' || line.type === 'meta') {
        rows.push({
          left: { type: line.type, content: line.content, lineNumber: line.oldLine },
          right: { type: line.type, content: line.content, lineNumber: line.newLine },
        });
        i++;
        continue;
      }

      // Collect consecutive del + add block and align side-by-side
      const dels: DiffLine[] = [];
      const adds: DiffLine[] = [];

      while (i < lines.length && lines[i].type === 'del') {
        dels.push(lines[i]);
        i++;
      }
      while (i < lines.length && lines[i].type === 'add') {
        adds.push(lines[i]);
        i++;
      }

      const maxLen = Math.max(dels.length, adds.length);
      for (let k = 0; k < maxLen; k++) {
        const d = dels[k];
        const a = adds[k];
        rows.push({
          left: d
            ? { type: 'del', content: d.content, lineNumber: d.oldLine }
            : { type: 'empty', content: '' },
          right: a
            ? { type: 'add', content: a.content, lineNumber: a.newLine }
            : { type: 'empty', content: '' },
        });
      }
    }
  }

  return rows;
}
