import { tr } from '../../../shared/i18n';
import type { ToolEntry } from './terminal-model';

export interface PreviewSplit {
  text: string;
  headEnd: number;
  ellipsis: boolean;
  collapsed: boolean;
  hiddenLines: number;
  total: number;
}

/** Count line breaks without allocating an array proportional to the transcript entry. */
export function splitPreview(raw: string, maxLines: number, maxChars = maxLines * 200): PreviewSplit {
  const text = raw.trimEnd();
  // Keep the preview on a complete Unicode code point at the character limit.
  let cap = maxChars;
  if (cap > 0 && cap < text.length && /[\uD800-\uDBFF]/.test(text[cap - 1]) && /[\uDC00-\uDFFF]/.test(text[cap])) cap--;
  const cappedEnd = text.length > maxChars ? text.slice(0, cap).trimEnd().length : text.length;
  let total = text ? 1 : 0;
  let cappedLines = 1;
  let lineEnd = maxLines > 0 ? text.length : 0;
  for (let offset = text.indexOf('\n'); offset >= 0; offset = text.indexOf('\n', offset + 1)) {
    if (total === maxLines) lineEnd = offset;
    if (offset < cappedEnd) cappedLines++;
    total++;
  }

  const collapsed = text.length > maxChars || total > maxLines + 2;
  if (!collapsed) return { text, total, collapsed, headEnd: text.length, hiddenLines: 0, ellipsis: false };
  const ellipsis = lineEnd > maxChars;
  return {
    text, total, collapsed, ellipsis,
    headEnd: ellipsis ? cappedEnd : lineEnd,
    hiddenLines: Math.max(0, total - (ellipsis ? cappedLines : Math.min(total, maxLines))),
  };
}

export function previewText(raw: string, maxLines: number, maxChars?: number) {
  const { text, total, headEnd, ellipsis, collapsed, hiddenLines } = splitPreview(raw, maxLines, maxChars);
  return { text, total, collapsed, hiddenLines, head: text.slice(0, headEnd) + (ellipsis ? '…' : '') };
}

export function moreLabel(hiddenLines: number): string {
  if (!hiddenLines) return tr("… show all");
  const unit = hiddenLines === 1 ? tr("line") : tr("lines");
  return `… +${hiddenLines} ${unit}`;
}

export function splitToolTitle(title: string): { name: string; args: string } {
  const argsAt = title.indexOf('(');
  if (argsAt < 1 || title.at(-1) !== ')') return { name: title, args: '' };
  const name = title.substring(0, argsAt);
  return /\s/.test(name) ? { name: title, args: '' } : { name, args: title.substring(argsAt) };
}

export function showToolInput({ title, input, inputKind }: Pick<ToolEntry, 'title' | 'input' | 'inputKind'>): boolean {
  const value = input?.trim();
  if (!value) return false;
  return inputKind !== 'command' || value.includes('\n') || !title.includes(value);
}

export type DiffLineKind = 'add' | 'del' | 'hunk' | 'ctx';

export function diffLineKind(line: string): DiffLineKind {
  switch (line[0]) {
    case '+': return 'add';
    case '-': return 'del';
    case '@': return line[1] === '@' ? 'hunk' : 'ctx';
    default: return 'ctx';
  }
}
