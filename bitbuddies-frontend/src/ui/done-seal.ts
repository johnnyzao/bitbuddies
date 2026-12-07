/**
 * "Turn completed" seal for the activity line, approved as variant B at 1× in
 * `.runtime/previews/turno-concluido` (2026-12-06), redrawn with the Circuit icons approved on 2026-12-07
 * (`.runtime/previews/circuito-icones`, circuit-icon-art.ts).
 *
 * The seal stamps the line: it drops 5 px, squashes 1 px on contact, rebounds and settles while six 1 px
 * sparks in the colours of the approved Sparkle reaction leave its rim. The seal's own reflection frames
 * then cross it once and it rests. Times are milliseconds from the moment the line shows the turn.
 */
import reactions from '../../../identity/icones/reacoes.json';
import { iconFrames, iconPixels } from './circuit-icons';
import { h } from './dom';

type Row = readonly (string | null)[];
const GRID = 16;
const INK = '#151c1f';
const SPARK = reactions.sparkle.colors;

const toRows = (pixels: (string | null)[]): Row[] =>
  Array.from({ length: GRID }, (_, y) => pixels.slice(y * GRID, y * GRID + GRID));
const rest = toRows(iconPixels('states', 'seal', 0));
/** First and last rows that hold pixels, so the drop and the squash work on the seal itself. */
const TOP = rest.findIndex(row => row.some(Boolean));
const BOTTOM = GRID - 1 - [...rest].reverse().findIndex(row => row.some(Boolean));
const crop = (rows: Row[]): Row[] => rows.slice(TOP, BOTTOM + 1);
const sealRows = crop(rest);
const sweepFrames = Array.from({ length: iconFrames('states', 'seal') - 1 },
  (_, i) => crop(toRows(iconPixels('states', 'seal', i + 1))));

function widen(row: Row): Row {
  const cells = [...row];
  const first = cells.findIndex(Boolean);
  const last = cells.length - 1 - [...cells].reverse().findIndex(Boolean);
  if (first > 0) cells[first - 1] = INK;
  if (last < cells.length - 1) cells[last + 1] = INK;
  return cells;
}
/** Contact squash: one inner row shorter and the rim 1 px wider on each side, on the same baseline. */
const squashRows = (() => {
  const rows = sealRows.filter((_, y) => y !== Math.floor(sealRows.length / 2));
  rows[rows.length - 3] = widen(rows[rows.length - 3]!);
  rows[rows.length - 4] = widen(rows[rows.length - 4]!);
  return rows;
})();

export const DONE_SEAL_MS = 720;
export const DONE_SEAL_ROWS = sealRows.length;
const CONTACT = 150;
const SWEEP_START = 360;
const SPARK_END = 630;
/** Sparks: direction and travel in seal pixels, leaving the rim (radius 7.5). */
const SPARKS = [[-1, -1, 5], [1, -1, 5], [-1.6, 0.1, 6], [1.6, 0.1, 6], [-0.9, 0.9, 4], [0.9, 0.9, 4]] as const;
const SPARK_REACH = 1.5;

/** The canvas spans 40 × 40 css px centred on the 16 × 16 icon slot, so sparks may leave the slot. */
const SIZE = 40;
const SLOT = 12;

interface SealPose { rows: readonly Row[]; dy: number; alpha: number }

export function donePose(t: number): SealPose {
  if (t < 90) return { rows: sealRows, dy: -5, alpha: Math.round(Math.max(0, t) / 90 * 4) / 4 };
  if (t < CONTACT) { const u = (t - 90) / 60; return { rows: sealRows, dy: Math.round(-5 * (1 - u * u)), alpha: 1 }; }
  if (t < 230) return { rows: squashRows, dy: 0, alpha: 1 };
  if (t < 290) return { rows: sealRows, dy: -1, alpha: 1 };
  if (t >= SWEEP_START && t < DONE_SEAL_MS && sweepFrames.length) {
    const step = (DONE_SEAL_MS - SWEEP_START) / sweepFrames.length;
    return { rows: sweepFrames[Math.min(sweepFrames.length - 1, Math.floor((t - SWEEP_START) / step))]!, dy: 0, alpha: 1 };
  }
  return { rows: sealRows, dy: 0, alpha: 1 };
}

function paint(ctx: CanvasRenderingContext2D, t: number): void {
  ctx.clearRect(0, 0, SIZE, SIZE);
  const pose = donePose(t);
  const x = SLOT;
  const top = SLOT + TOP;
  const y = top + (sealRows.length - pose.rows.length) + pose.dy;
  ctx.globalAlpha = pose.alpha;
  pose.rows.forEach((row, dy) => row.forEach((color, dx) => {
    if (!color) return;
    ctx.fillStyle = color;
    ctx.fillRect(x + dx, y + dy, 1, 1);
  }));
  ctx.globalAlpha = 1;
  if (t < CONTACT || t >= SPARK_END) return;
  const u = (t - CONTACT) / (SPARK_END - CONTACT);
  ctx.fillStyle = u < 0.35 ? SPARK.I : u < 0.7 ? SPARK.Y : SPARK.V;
  const cx = x + 7.5, cy = SLOT + 7.5, travel = 1 - (1 - u) * (1 - u);
  for (const [dx, dy, dist] of SPARKS) {
    const n = Math.hypot(dx, dy), d = 7.5 + travel * dist * SPARK_REACH;
    const px = Math.floor(cx + dx / n * d), py = Math.floor(cy + dy / n * d);
    ctx.fillRect(px, py, 1, 1);
    if (u < 0.35) for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) ctx.fillRect(px + ox, py + oy, 1, 1);
  }
}

const running = new WeakMap<HTMLCanvasElement, number>();

/** Creates the seal canvas in its resting pose. */
export function createDoneSeal(): HTMLCanvasElement {
  const canvas = h('canvas', { class: 'ui-done-seal', attrs: { 'aria-hidden': 'true' } }) as HTMLCanvasElement;
  const scale = Math.max(1, Math.round(globalThis.devicePixelRatio || 1));
  canvas.width = SIZE * scale;
  canvas.height = SIZE * scale;
  canvas.getContext('2d')?.setTransform(scale, 0, 0, scale, 0, 0);
  drawDoneSeal(canvas, DONE_SEAL_MS);
  return canvas;
}

export function drawDoneSeal(canvas: HTMLCanvasElement, t: number): void {
  const ctx = canvas.getContext('2d');
  if (ctx) paint(ctx, t);
}

/** Plays the stamp once; `onEnd` runs when the seal rests. Replaying restarts from the drop. */
export function playDoneSeal(canvas: HTMLCanvasElement, onEnd?: () => void): void {
  const start = performance.now();
  const step = (now: number) => {
    const t = now - start;
    drawDoneSeal(canvas, Math.min(t, DONE_SEAL_MS));
    if (t < DONE_SEAL_MS && canvas.isConnected) { running.set(canvas, requestAnimationFrame(step)); return; }
    running.delete(canvas);
    drawDoneSeal(canvas, DONE_SEAL_MS);
    onEnd?.();
  };
  const previous = running.get(canvas);
  if (previous) cancelAnimationFrame(previous);
  drawDoneSeal(canvas, 0);
  running.set(canvas, requestAnimationFrame(step));
}
