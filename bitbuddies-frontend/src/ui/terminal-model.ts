import type { TerminalEntry, TerminalInit } from '../../../shared/types';

export type ToolEntry = Extract<TerminalEntry, { kind: 'tool' }>;
export type ResultEntry = Extract<TerminalEntry, { kind: 'result' }>;
export type PlainEntry = Exclude<TerminalEntry, ToolEntry | ResultEntry>;

export type TerminalItem =
  | { type: 'entry'; key: string; entry: PlainEntry }
  | { type: 'tool'; key: string; tool: ToolEntry; result?: ResultEntry }
  | { type: 'orphan'; key: string; result: ResultEntry };

type ToolItem = Extract<TerminalItem, { type: 'tool' }>;

/** Questions and notices stay in the conversation even when technical rows are grouped. */
export function isTechnicalRow(item: TerminalItem): boolean {
  if (item.type === 'entry') return item.entry.kind === 'thinking';
  return item.type === 'orphan' || item.tool.tool !== 'AskUserQuestion';
}

interface TerminalBatch {
  added: TerminalItem[];
  attached: { toolKey: string; result: ResultEntry }[];
}

export function entryKey({ kind, id }: Pick<TerminalEntry, 'kind' | 'id'>): string {
  return `${kind}:${id}`;
}

function makeRow(entry: TerminalEntry, key: string): TerminalItem {
  switch (entry.kind) {
    case 'tool': return { key, type: 'tool', tool: entry };
    case 'result': return { key, type: 'orphan', result: entry };
    default: return { key, type: 'entry', entry };
  }
}

function acceptsResult(item: TerminalItem | undefined): item is ToolItem {
  return item?.type === 'tool' && item.result === undefined;
}

/** Projects the transcript onto an ordered window of rows for the terminal panel. */
export class TerminalLog {
  private readonly visible = new Map<string, TerminalItem>();
  // Standalone entries already have a row key. Only results folded into a tool need a separate index.
  private readonly inlineResultIds = new Set<string>();
  private tail?: TerminalItem;

  values(): IterableIterator<TerminalItem> {
    return this.visible.values();
  }

  reset(): void {
    this.visible.clear();
    this.inlineResultIds.clear();
    this.tail = undefined;
  }

  thinkingTail(): string | undefined {
    return this.tail?.type === 'entry' && this.tail.entry.kind === 'thinking' ? this.tail.key : undefined;
  }

  push(entries: readonly TerminalEntry[]): TerminalBatch {
    const incoming = new Map<string, TerminalItem>();
    const attached: TerminalBatch['attached'] = [];

    for (const entry of entries) {
      const key = entryKey(entry);
      if (incoming.has(key) || this.visible.has(key)) continue;

      if (entry.kind === 'result') {
        if (this.inlineResultIds.has(entry.id)) continue;
        const target = entryKey({ kind: 'tool', id: entry.toolUseId });
        const newTool = incoming.get(target);
        const visibleTool = this.visible.get(target);

        if (acceptsResult(newTool)) {
          newTool.result = entry;
          this.inlineResultIds.add(entry.id);
          continue;
        }
        if (acceptsResult(visibleTool)) {
          visibleTool.result = entry;
          this.inlineResultIds.add(entry.id);
          attached.push({ toolKey: target, result: entry });
          continue;
        }
      }

      incoming.set(key, makeRow(entry, key));
    }

    for (const [key, row] of incoming) {
      this.visible.set(key, row);
      this.tail = row;
    }
    return { added: Array.from(incoming.values()), attached };
  }

  trim(limit: number): string[] {
    const discarded: string[] = [];
    let remaining = this.visible.size - limit;
    for (const row of this.visible.values()) {
      if (remaining <= 0) break;
      this.visible.delete(row.key);
      if (this.tail === row) this.tail = undefined;
      if (row.type === 'tool' && row.result) this.inlineResultIds.delete(row.result.id);
      discarded.push(row.key);
      remaining--;
    }
    return discarded;
  }
}

function readJson(data: unknown): unknown {
  if (typeof data === 'string') {
    try { return JSON.parse(data); } catch { return undefined; }
  }
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
}

function decodeEntries(value: unknown): TerminalEntry[] {
  if (!Array.isArray(value)) return [];
  const entries: TerminalEntry[] = [];
  for (const raw of value) {
    const entry = asRecord(raw);
    if (!entry || typeof entry.id !== 'string') continue;

    // Check each kind's display fields. Preserve optional metadata from both transcript providers.
    const hasText = typeof entry.text === 'string';
    let accepted: boolean;
    switch (entry.kind) {
      case 'user':
      case 'assistant':
      case 'system': accepted = hasText; break;
      case 'thinking': accepted = hasText || entry.text === undefined; break;
      case 'tool': accepted = typeof entry.title === 'string'; break;
      case 'result': accepted = hasText && typeof entry.toolUseId === 'string'; break;
      default: accepted = false;
    }
    if (accepted) entries.push(raw as TerminalEntry);
  }
  return entries;
}

export function parseInit(data: unknown): TerminalInit | null {
  const frame = asRecord(readJson(data));
  if (!frame) return null;
  return {
    agentId: typeof frame.agentId === 'string' ? frame.agentId : '',
    truncated: frame.truncated === true,
    entries: decodeEntries(frame.entries),
  };
}

export function parseAppend(data: unknown): TerminalEntry[] {
  return decodeEntries(readJson(data));
}
