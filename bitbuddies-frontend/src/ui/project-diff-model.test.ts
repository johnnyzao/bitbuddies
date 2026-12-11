import { describe, expect, it } from 'vitest';
import type { GitFile } from '../net/project-changes';
import { currentDiffFile, filePath, fileSearch, parseProjectPatch } from './project-diff-model';

describe('project diff reader', () => {
  it('numbers both sides of each hunk and preserves the patch text', () => {
    const diff = 'diff --git a/file b/file\n--- a/file\n+++ b/file\n@@ -3,2 +8,2 @@ signature\n'
      + ' context\n-<old>\n++++ new\n\\ No newline at end of file\n@@ -13,0 +20 @@\n+last\n';
    const { blocks } = parseProjectPatch(diff);
    expect(blocks.map(block => block.heading)).toEqual(['@@ -3,2 +8,2 @@ signature', '@@ -13,0 +20 @@']);
    expect(blocks[0].lines).toEqual([
      { kind: 'plain', sign: ' ', before: 3, after: 8, text: 'context' },
      { kind: 'remove', sign: '-', before: 4, text: '<old>' },
      { kind: 'add', sign: '+', after: 9, text: '+++ new' },
      { kind: 'plain', text: '\\ No newline at end of file' },
    ]);
    expect(blocks[1].lines[0]).toEqual({ kind: 'add', sign: '+', after: 20, text: 'last' });
  });

  it('keeps metadata or combined hunks when there is no corresponding single pair of line numbers', () => {
    const binary = parseProjectPatch('Binary files differ\n');
    expect(binary.blocks[0].lines[0]).toEqual({ kind: 'plain', text: 'Binary files differ' });
    const combined = parseProjectPatch('@@@ -1,2 -1,2 +1,3 @@@\n++keep\n second\n third\n', 3);
    expect(combined.blocks[0].lines[0]).toEqual({ kind: 'plain', text: '++keep' });
    expect(combined.limited).toBe(true);
  });

  it('searches by path and keeps the selected path across both versions when it exists', () => {
    const files: GitFile[] = [
      { path: 'README.md', working: '?', staged: null, protected: false },
      { path: 'src/Reserva.ts', working: 'M', staged: 'M', protected: false },
      { path: 'src/util.ts', working: null, staged: 'A', protected: false },
    ];
    expect(fileSearch(files, ' SRC\\reserva ')).toEqual([files[1]]);
    expect(filePath(files[0].path)).toEqual({ folder: '', name: 'README.md' });
    expect(filePath(files[1].path)).toEqual({ folder: 'src/', name: 'Reserva.ts' });
    expect(currentDiffFile(files, 'staged', files[1].path)).toBe(files[1]);
    expect(currentDiffFile(files, 'staged', files[0].path)).toBe(files[1]);
  });
});
