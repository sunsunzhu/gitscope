import { describe, it, expect } from 'vitest';
import { parseUnifiedDiff, buildSplitRows } from './diffParser';

const SAMPLE_DIFF = `diff --git a/app.ts b/app.ts
index 1111111..2222222 100644
--- a/app.ts
+++ b/app.ts
@@ -1,4 +1,5 @@
 const a = 1;
-const b = 2;
+const b = 20;
+const c = 30;
 console.log(a, b);`;

describe('diffParser', () => {
  it('parses unified diff hunks and line numbers accurately', () => {
    const hunks = parseUnifiedDiff(SAMPLE_DIFF);
    expect(hunks).toHaveLength(1);
    expect(hunks[0].oldStart).toBe(1);
    expect(hunks[0].newStart).toBe(1);
    expect(hunks[0].lines).toEqual([
      { type: 'context', content: 'const a = 1;', oldLine: 1, newLine: 1 },
      { type: 'del', content: 'const b = 2;', oldLine: 2 },
      { type: 'add', content: 'const b = 20;', newLine: 2 },
      { type: 'add', content: 'const c = 30;', newLine: 3 },
      { type: 'context', content: 'console.log(a, b);', oldLine: 3, newLine: 4 },
    ]);
  });

  it('builds aligned split rows pairing deletions and additions', () => {
    const hunks = parseUnifiedDiff(SAMPLE_DIFF);
    const rows = buildSplitRows(hunks);
    expect(rows[0].isHunkHeader).toBe(true);
    expect(rows[1].left?.content).toBe('const a = 1;');
    expect(rows[1].right?.content).toBe('const a = 1;');
    expect(rows[2].left?.type).toBe('del');
    expect(rows[2].right?.type).toBe('add');
    expect(rows[3].left?.type).toBe('empty');
    expect(rows[3].right?.content).toBe('const c = 30;');
  });
});
