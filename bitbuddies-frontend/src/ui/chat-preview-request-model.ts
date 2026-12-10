import type { AdjustmentChanges } from './chat-preview-adjustment';

export type Point = { x: number; y: number };
export type Rectangle = Point & { width: number; height: number };
export type Viewport = Pick<Rectangle, 'width' | 'height'>;
export type MarkKind = 'element' | 'region' | 'view';

export interface ViewContext {
  route?: string;
  viewport: Viewport;
  scroll?: Point;
  revision?: string;
  state?: string;
  element?: { tag: string; id?: string; role?: string; label?: string };
  area?: Rectangle;
}

export interface PreviewMark {
  number: number;
  kind: MarkKind;
  capturedAt: string;
  context: ViewContext;
  comment: string;
  changes?: AdjustmentChanges;
}

const record = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
const number = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 10_000_000;
const text = (value: unknown, limit: number): string | undefined =>
  typeof value === 'string' ? value.slice(0, limit).replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, ' ').trim() || undefined : undefined;

function point(value: unknown): Point | undefined {
  const p = record(value);
  return p && number(p.x) && number(p.y) ? { x: Math.round(p.x), y: Math.round(p.y) } : undefined;
}

export function selectionRect(start: Point, end: Point): Rectangle {
  return { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y),
    width: Math.abs(start.x - end.x), height: Math.abs(start.y - end.y) };
}

export function readAnnotationRoute(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 2000 || !/^\/(?![/\\])/.test(value) || /[\\\s\x00-\x1f]/.test(value)) return;
  return value.startsWith('/__bitbuddies/') ? undefined : value;
}

/** The current frame can report evidence, but it cannot choose the recipient or create a mark. */
export function readAnnotation(data: unknown, request: number, viewport: Viewport, pick: boolean): ViewContext | undefined {
  const reply = record(data);
  if (!reply || reply.bitbuddiesPreviewAnnotation !== request) return;
  const route = readAnnotationRoute(reply.route);
  if (!route) return;
  const result: ViewContext = { route, viewport, scroll: point(reply.scroll),
    revision: text(reply.revision, 120), state: text(reply.state, 500) };
  const element = pick && record(reply.element);
  if (!element || typeof element.tag !== 'string' || !/^[a-z][a-z0-9-]{0,40}$/.test(element.tag)) return result;
  const rect = record(element.rect);
  const origin = point(rect);
  if (!rect || !origin || !number(rect.width) || !number(rect.height) || rect.width <= 0 || rect.height <= 0) return result;
  const x = Math.max(0, origin.x);
  const y = Math.max(0, origin.y);
  const width = Math.min(viewport.width, origin.x + Math.round(rect.width)) - x;
  const height = Math.min(viewport.height, origin.y + Math.round(rect.height)) - y;
  if (width <= 0 || height <= 0) return result;
  result.area = { x, y, width, height };
  result.element = { tag: element.tag, id: text(element.id, 100), role: text(element.role, 50), label: text(element.label, 150) };
  return result;
}

export const MAX_PREVIEW_MARKS = 5;

export class PreviewMarkDrafts {
  private readonly drafts = new Map<string, PreviewMark[]>();
  private key?: string;

  select(session?: string, preview?: string): boolean {
    const key = session && preview ? JSON.stringify([session, preview]) : undefined;
    if (key === this.key) return false;
    this.key = key;
    return true;
  }

  get marks(): readonly PreviewMark[] { return this.key ? this.drafts.get(this.key) ?? [] : []; }

  add(mark: Omit<PreviewMark, 'number' | 'comment'>): PreviewMark | undefined {
    if (!this.key || this.marks.length >= MAX_PREVIEW_MARKS) return;
    const next = { ...mark, number: (this.marks.at(-1)?.number ?? 0) + 1, comment: '' };
    this.drafts.set(this.key, [...this.marks, next]);
    return next;
  }

  remove(number: number): void {
    if (!this.key) return;
    const rest = this.marks.filter(mark => mark.number !== number);
    if (rest.length) this.drafts.set(this.key, rest);
    else this.clear();
  }

  clear(): void { if (this.key) this.drafts.delete(this.key); }
}
