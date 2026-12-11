import type { GitFile, GitView } from '../net/project-changes';

type FileView = Exclude<GitView, 'outgoing'>;

export function fileSearch<T extends Pick<GitFile, 'path'>>(files: readonly T[], query: string): T[] {
  const normalize = (value: string) => value.replaceAll('\\', '/').normalize('NFC').toLocaleLowerCase();
  const needle = normalize(query.trim());
  return files.filter(file => normalize(file.path).includes(needle));
}

export function filePath(path: string): { folder: string; name: string } {
  const slash = path.lastIndexOf('/');
  return { folder: slash < 0 ? '' : path.slice(0, slash + 1), name: path.slice(slash + 1) };
}

export function currentDiffFile(files: readonly GitFile[], view: FileView, selected?: string): GitFile | undefined {
  return files.find(file => file.path === selected && file[view] !== null) ?? files.find(file => file[view] !== null);
}

export type DiffLine = { kind: 'add' | 'remove' | 'plain'; text: string; sign?: string; before?: number; after?: number };
type DiffBlock = { heading?: string; lines: DiffLine[] };

const patchHeader = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(?: .*)?$/;
const boilerplate = /^(?:diff --git |index |--- |\+\+\+ |new file mode |deleted file mode )/;

/** Split a unified patch into hunks and keep both line numbers. Combined/conflict output stays raw. */
export function parseProjectPatch(patch: string, limit = 2500): { blocks: DiffBlock[]; limited: boolean } {
  const lines = patch.split(/\r?\n/);
  if (lines.at(-1) === '') lines.pop();
  const blocks: DiffBlock[] = [];
  let block: DiffBlock = { lines: [] };
  let range: { before: number; after: number; oldCount: number; newCount: number } | undefined;
  for (const text of lines.slice(0, limit)) {
    const header = text.match(patchHeader);
    if (header || text.startsWith('@@@')) {
      if (!block.heading) block.lines = block.lines.filter(line => !boilerplate.test(line.text));
      if (block.heading || block.lines.length) blocks.push(block);
      block = { heading: text, lines: [] };
      range = header ? { before: Number(header[1]), after: Number(header[3]),
        oldCount: Number(header[2] ?? 1), newCount: Number(header[4] ?? 1) } : undefined;
      continue;
    }
    const mark = text.charAt(0);
    if (range && mark === '+' && range.newCount > 0) {
      range.newCount--;
      block.lines.push({ kind: 'add', sign: '+', after: range.after++, text: text.slice(1) });
    } else if (range && mark === '-' && range.oldCount > 0) {
      range.oldCount--;
      block.lines.push({ kind: 'remove', sign: '-', before: range.before++, text: text.slice(1) });
    } else if (range && mark === ' ' && range.oldCount > 0 && range.newCount > 0) {
      range.oldCount--; range.newCount--;
      block.lines.push({ kind: 'plain', sign: ' ', before: range.before++, after: range.after++, text: text.slice(1) });
    } else {
      block.lines.push({ kind: 'plain', text });
    }
  }
  if (block.heading || block.lines.length) blocks.push(block);
  return { blocks, limited: lines.length > limit };
}
