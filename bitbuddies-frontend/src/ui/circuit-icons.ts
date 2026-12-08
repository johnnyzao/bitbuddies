import type { Activity, ActivityKind, AgentStatus } from '../../../shared/types';
import { activity as activityArt, Painter, presence as presenceArt, states as stateArt, type IconDef } from './circuit-icon-art';
import { setStyleVar } from './dom';

export type IconSet = 'activity' | 'states' | 'presence';
export type IconRef = readonly [IconSet, string];

const SETS: Record<IconSet, { defs: Record<string, IconDef>; size: number }> = {
  activity: { defs: activityArt, size: 16 },
  states: { defs: stateArt, size: 16 },
  presence: { defs: presenceArt, size: 12 },
};

/** Colours of one frame, row by row (null is transparent). Frame 0 is the rest pose. */
export function iconPixels(set: IconSet, id: string, frame = 0): (string | null)[] {
  const { defs, size } = SETS[set];
  const def = defs[id];
  if (!def) return new Array<string | null>(size * size).fill(null);
  const p = new Painter(size);
  def.draw(p, frame % def.frames);
  return p.render();
}

export const iconFrames = (set: IconSet, id: string): number => SETS[set].defs[id]?.frames ?? 1;

interface Sprite { url: string; frames: number; size: number; alpha: number }
const sprites = new Map<string, Sprite>();
const OUTLINE = '#151c1f';

/** Error tone: each pixel keeps its value step but moves to the blocked ramp; the outline stays. */
export function blockedTone(color: string | null): string | null {
  if (!color || color === OUTLINE || !/^#[0-9a-f]{6}$/i.test(color)) return color;
  const n = parseInt(color.slice(1), 16);
  const light = (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
  return light > 0.8 ? '#f9c9c9' : light > 0.52 ? '#f19595' : '#c6595b';
}

/** Horizontal strip with every frame, rendered once per icon and tone. */
function sprite(set: IconSet, id: string, blocked = false): Sprite {
  const key = set + ':' + id + (blocked ? ':blocked' : '');
  const cached = sprites.get(key);
  if (cached) return cached;
  const { defs, size } = SETS[set];
  const frames = iconFrames(set, id);
  let url = '';
  const canvas = globalThis.document?.createElement('canvas');
  let ctx: CanvasRenderingContext2D | null = null;
  try { ctx = canvas?.getContext('2d') ?? null; } catch { ctx = null; }
  if (canvas && ctx) {
    canvas.width = size * frames;
    canvas.height = size;
    for (let f = 0; f < frames; f++) {
      iconPixels(set, id, f).forEach((raw, k) => {
        const color = blocked ? blockedTone(raw) : raw;
        if (!color) return;
        ctx.fillStyle = color;
        ctx.fillRect(f * size + k % size, Math.floor(k / size), 1, 1);
      });
    }
    url = canvas.toDataURL('image/png');
  }
  const made = { url, frames, size, alpha: defs[id]?.alpha ?? 1 };
  sprites.set(key, made);
  return made;
}

/** Turns `el` into the animated pixel icon; `.ui-px-sprite` plays the strip in steps of 380 ms. */
export function applyIcon(el: HTMLElement, [set, id]: IconRef, blocked = false): void {
  const s = sprite(set, id, blocked);
  el.classList.add('ui-px-sprite');
  el.dataset.icon = set + ':' + id;
  if (blocked) el.dataset.iconTone = 'blocked';
  else delete el.dataset.iconTone;
  setStyleVar(el, '--icon-sprite', s.url ? `url("${s.url}")` : 'none');
  setStyleVar(el, '--icon-frames', String(s.frames));
  setStyleVar(el, '--icon-size', s.size + 'px');
  setStyleVar(el, '--icon-alpha', String(s.alpha));
}

export function clearIcon(el: HTMLElement): void {
  if (!el.classList.contains('ui-px-sprite')) return;
  el.classList.remove('ui-px-sprite');
  delete el.dataset.icon;
  delete el.dataset.iconTone;
  for (const name of ['--icon-sprite', '--icon-frames', '--icon-size', '--icon-alpha']) el.style.removeProperty(name);
}

// The backend records an emoji per activity. The client picks the approved icon from it,
// so activities saved before the change show the new icons too.
const BY_GLYPH: Record<string, IconRef> = {
  '💬': ['activity', 'prompt'],
  '✍': ['activity', 'respond'],
  '📖': ['activity', 'read'],
  '📝': ['activity', 'edit'],
  '🔎': ['activity', 'search'],
  '👥': ['activity', 'delegate'],
  '❓': ['activity', 'ask'],
  '⚙': ['activity', 'run'],
  '🔧': ['activity', 'other'],
  '⏳': ['states', 'hourglass'],
  '✅': ['activity', 'cmdDone'],
  '❌': ['activity', 'cmdFail'],
  '🛑': ['activity', 'cmdStop'],
  '🔐': ['activity', 'approvalAsk'],
  '🔓': ['activity', 'approved'],
  '🔒': ['activity', 'refused'],
  '🎉': ['activity', 'celebrate'],
  '🚀': ['activity', 'push'],
  '🚨': ['activity', 'ciFail'],
  '·': ['activity', 'blank'],
};
const BY_KIND: Partial<Record<ActivityKind, IconRef>> = {
  prompt: ['activity', 'prompt'],
  respond: ['activity', 'respond'],
  read: ['activity', 'read'],
  edit: ['activity', 'edit'],
  write: ['activity', 'edit'],
  search: ['activity', 'search'],
  delegate: ['activity', 'delegate'],
  ask: ['activity', 'ask'],
  run: ['activity', 'run'],
};

/** The approved icon for a recorded glyph (or, failing that, the activity kind); undefined keeps the glyph. */
export function activityIcon(glyph: string, kind?: Activity['kind']): IconRef | undefined {
  const bare = glyph.replace(/[︎️]/g, '').trim();
  return BY_GLYPH[bare] ?? (kind ? BY_KIND[kind] : undefined);
}

export const SHELL_WAIT_ICON: IconRef = ['states', 'hourglass'];

export const presenceIconRef = (state: AgentStatus): IconRef => ['presence', state in presenceArt ? state : 'idle'];
