import type { TerminalEntry } from '../../../shared/types';
import { tr } from '../../../shared/i18n';
import type { TerminalItem } from './terminal-model';

export type TerminalFilter = 'all' | 'prompts' | 'noTools';

export const TERMINAL_FILTERS = [
  ['all', tr("Everything"), tr("The whole conversation")],
  ['prompts', tr("Prompts only"), tr("Read just the requests and final responses.")],
  ['noTools', tr("No tools"), tr("Hides tools and their results")],
] as const satisfies readonly (readonly [TerminalFilter, string, string])[];

export function finalAnswerKeys(items: Iterable<TerminalItem>): Set<string> {
  const keys: string[] = [];
  let afterLastTool = true;
  for (const row of Array.from(items).reverse()) {
    if (row.type !== 'entry') afterLastTool = false;
    else if (row.entry.kind === 'user') afterLastTool = true;
    else if (afterLastTool && row.entry.kind === 'assistant') keys.push(row.key);
  }
  return new Set(keys.reverse());
}

export function itemVisible(row: TerminalItem, filter: TerminalFilter, finals: ReadonlySet<string>): boolean {
  // Claude's questions are conversational turns, even though the CLI records them as tools.
  if (row.type === 'tool' && row.tool.tool === 'AskUserQuestion' && row.tool.questions?.length) return true;
  switch (filter) {
    case 'all': return true;
    case 'noTools': return row.type === 'entry';
    case 'prompts': return row.type === 'entry' &&
      (row.entry.kind === 'user' || (row.entry.kind === 'assistant' && finals.has(row.key)));
  }
}

export interface FoldedText {
  text: string;
  starts?: number[];
  ends?: number[];
}

const diacritics = /[\u0300-\u036f]/g;
const segments = /[^\u0300-\u036f][\u0300-\u036f]*|[\u0300-\u036f]+/gu;
const fold = (value: string): string => value.normalize('NFD').replace(diacritics, '').toLowerCase();

export function foldText(source: string): FoldedText {
  if (!/[^\x00-\x7f]/.test(source)) return { text: source.toLowerCase() };
  const chunks: string[] = [];
  const starts: number[] = [];
  const ends: number[] = [];
  for (const { 0: segment, index } of source.matchAll(segments)) {
    const normalized = fold(segment);
    if (!normalized) continue;
    chunks.push(normalized);
    starts.push(...Array<number>(normalized.length).fill(index));
    ends.push(...Array<number>(normalized.length).fill(index + segment.length));
  }
  return { text: chunks.join(''), starts, ends };
}

export const foldQuery = (query: string): string => query.trim() ? foldText(query).text : '';

export function findMatches(source: string, query: string): [number, number][] {
  if (query.length === 0) return [];
  const { text, starts, ends } = foldText(source);
  const matches: [number, number][] = [];
  let next = 0;
  while (next <= text.length - query.length) {
    const offset = text.indexOf(query, next);
    if (offset < 0) break;
    next = offset + query.length;
    const start = starts?.[offset] ?? offset;
    const end = ends?.[next - 1] ?? next;
    const previous = matches.at(-1);
    // A single code point can expand into more than one searchable character.
    if (previous && start < previous[1]) previous[1] = Math.max(previous[1], end);
    else matches.push([start, end]);
  }
  return matches;
}

export function stepMatch(current: number, total: number, direction: 1 | -1): number {
  if (total < 1) return -1;
  const next = current >= 0 && current < total ? current + direction : direction === 1 ? 0 : total - 1;
  return next < 0 ? total - 1 : next === total ? 0 : next;
}

type RowCounts = ReadonlyArray<readonly [key: string, count: number]>;
type Hit = { key: string; index: number };

function* rowOffsets(counts: RowCounts) {
  let offset = 0;
  for (const [key, count] of counts) {
    yield { key, count, offset };
    offset += count;
  }
}

export function globalIndex(counts: RowCounts, hit: Hit | null): number {
  if (hit && hit.index >= 0) {
    for (const row of rowOffsets(counts)) {
      if (row.key === hit.key) return hit.index < row.count ? row.offset + hit.index : -1;
    }
  }
  return -1;
}

export function refAt(counts: RowCounts, index: number): Hit | null {
  for (const { key, count, offset } of rowOffsets(counts)) {
    if (index >= offset && index < offset + count) return { key, index: index - offset };
  }
  return null;
}

export const searchCounter = (index: number, total: number): string =>
  [index < 0 || index >= total ? 0 : index + 1, total].join('/');

export function copyTextOf(entry: TerminalEntry): string {
  if (entry.kind === 'thinking') return entry.text ?? '';
  if (entry.kind === 'tool') return entry.input?.trim() ? entry.input.trimEnd() : entry.title;
  if (entry.kind === 'system') {
    const detail = entry.detail?.trimEnd();
    return detail ? [entry.text, detail].join('\n') : entry.text;
  }
  return entry.text.trimEnd();
}

export const HIT_CLASS = 'ui-term__hit';
const decorations = 'button, [aria-hidden="true"], [data-chrome], .ui-md__lang, [data-answering] .ui-term__call';

export function clearHits(hits: readonly HTMLElement[]): void {
  const touched = new Set<Node>();
  for (const mark of hits) {
    if (mark.parentNode) touched.add(mark.parentNode);
    mark.replaceWith(...mark.childNodes);
  }
  touched.forEach(parent => parent.normalize());
}

function* searchableText(parent: Element): Generator<Text> {
  // Snapshot before painting: a highlight can split its source node into siblings.
  for (const child of Array.from(parent.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) yield child as Text;
    else if (child.nodeType === Node.ELEMENT_NODE && !(child as Element).matches(decorations)) {
      yield* searchableText(child as Element);
    }
  }
}

export function highlightHits(root: HTMLElement, query: string): HTMLElement[] {
  if (!query) return [];
  const document = root.ownerDocument;
  const result: HTMLElement[] = [];
  for (const text of searchableText(root)) {
    const ranges = findMatches(text.data, query);
    const marks = new Array<HTMLElement>(ranges.length);
    // Paint from right to left so earlier offsets still refer to the original node.
    for (let i = ranges.length - 1; i >= 0; i--) {
      const [start, end] = ranges[i];
      const mark = document.createElement('span');
      mark.className = HIT_CLASS;
      // Split explicitly so the original node always owns the left-hand offsets.
      const hit = text.splitText(start);
      hit.splitText(end - start);
      hit.replaceWith(mark);
      mark.append(hit);
      marks[i] = mark;
    }
    result.push(...marks);
  }
  return result;
}
