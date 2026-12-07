import { bitbuddiesPixels } from '../../art/bitbuddies-icons';
import type { RoomEffectBounds } from './office-room-effects';

const alarmTurnMs = 900;
const runningTurnMs = 1400;
const tau = Math.PI * 2;
const palettes = {
  alarm: { casing: '#3a1012', lit: '#ff3b3b', dim: '#9b161d', side: '#c4161f', back: '#6d0d12',
    lens: '#ff9a9a', core: '#fff4f4', glow: '255,36,48' },
  running: { casing: '#151c1f', lit: '#a9e9e9', dim: '#5d97a6', side: '#5d97a6', back: '#34576a',
    lens: '#d4f4f4', core: '#f2fbff', glow: '169,233,233' },
};
type Tone = keyof typeof palettes;

type Point = { x: number; y: number };
type Stamp = [canvas: HTMLCanvasElement, painter: CanvasRenderingContext2D];

function stamp(width: number, height: number): Stamp {
  const sprite = document.createElement('canvas');
  sprite.width = width;
  sprite.height = height;
  return [sprite, sprite.getContext('2d')!];
}

const paint = (ctx: CanvasRenderingContext2D, color: string | CanvasGradient, x: number, y: number, w = 1, h = 1) => {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
};

export function beaconFrame(turn: number): number {
  const aligned = turn + 1 / 8;
  const frame = Math.floor((aligned - Math.floor(aligned)) * 4);
  return frame;
}

export const beaconFacing = (turn: number): number => Math.max(0, Math.cos(turn * tau));

function beacon(turn: number, tone: Tone): HTMLCanvasElement {
  const [canvas, ctx] = stamp(9, 8);
  const { casing, lit, dim, side, back, lens, core } = palettes[tone];
  const front = turn !== 2;
  for (const [y, inset] of [2, 1, 0, 0, 0, 0, 0, 1].entries()) paint(ctx, casing, inset, y, 9 - inset * 2);
  for (let y = 1; y < 5; y++) {
    const inset = y === 1 ? 2 : 1;
    paint(ctx, front ? lit : dim, inset, y, 8 - inset * 2);
    paint(ctx, front ? side : back, 7, y);
  }
  paint(ctx, '#8d96a6', 1, 5, 7);
  paint(ctx, '#5c6372', 1, 6, 7);
  if (front) {
    const column = turn === 0 ? 4 : turn === 1 ? 6 : 2;
    paint(ctx, lens, column - 1, 1, 3, 3);
    paint(ctx, core, column, 1, 1, 3);
  }
  return canvas;
}

const glows = new Map<string, HTMLCanvasElement>();
function halo(tone: Tone, width: 48 | 128): HTMLCanvasElement {
  const key = `${tone}:${width}`;
  const previous = glows.get(key);
  if (previous) return previous;
  const [canvas, painter] = stamp(width, width);
  const radius = width / 2;
  const light = painter.createRadialGradient(radius, radius, 0, radius, radius, radius);
  if (tone === 'running' && width === 128) {
    light.addColorStop(0, 'rgba(190,245,255,.92)');
    light.addColorStop(.38, 'rgba(65,186,230,.65)');
    light.addColorStop(.70, 'rgba(65,186,230,.27)');
    light.addColorStop(1, 'rgba(65,186,230,0)');
  } else {
    const profile = tone === 'running' ? [[0, .6], [.45, .22], [1, 0]] : [[0, .75], [.45, .3], [1, 0]];
    for (const [offset, strength] of profile) light.addColorStop(offset, `rgba(${palettes[tone].glow},${strength})`);
  }
  paint(painter, light, 0, 0, width, width);
  glows.set(key, canvas);
  return canvas;
}

const bulbs: Partial<Record<Tone, HTMLCanvasElement[]>> = {};
let badge: HTMLCanvasElement | undefined;

export function paintCiOwner(ctx: CanvasRenderingContext2D, head: Point, age: number, opacity: number): void {
  if (!badge) {
    const [image, painter] = stamp(16, 16);
    for (const { x, y, color } of bitbuddiesPixels('bloqueado')) paint(painter, color, x, y);
    badge = image;
  }
  ctx.globalAlpha = opacity;
  const bounce = Math.round(Math.abs(Math.sin(age / 260)) * 2);
  ctx.drawImage(badge, Math.round(head.x + 2), Math.round(head.y - 14 - bounce));
  ctx.globalAlpha = 1;
}

/** Calculate the two opposed lights together so their floor beam and lens share one phase. */
export function alarmLights({ room, floor }: RoomEffectBounds, elapsed: number, turnMs = alarmTurnMs) {
  const rotation = elapsed / turnMs;
  const centerX = floor.x + floor.w / 2;
  const centerY = floor.y + floor.h / 2;
  return [room.x + 4, room.x + room.w - 4].map((x, side) => {
    const turn = rotation + side / 2;
    const angle = rotation * tau + side * Math.PI;
    const brightness = beaconFacing(turn);
    return {
      beacon: { x, y: room.y + 3 },
      beam: { x: centerX + Math.cos(angle) * floor.w * .3, y: centerY + Math.sin(angle) * floor.h * .3 },
      frame: beaconFrame(turn),
      brightness,
    };
  });
}

function drawGlow(ctx: CanvasRenderingContext2D, image: HTMLCanvasElement, point: Point, opacity: number): void {
  ctx.globalAlpha = opacity;
  ctx.drawImage(image, Math.round(point.x - image.width / 2), Math.round(point.y - image.height / 2));
}

const flashes: ReadonlyArray<readonly [number, number, number, number]> = [
  [-4, 2, 3, 1], [10, 2, 3, 1], [-2, -1, 1, 1], [-3, -2, 1, 1], [10, -1, 1, 1], [11, -2, 1, 1], [4, -3, 1, 2],
];
const sparks: typeof flashes = [[-3, 2, 2, 1], [10, 2, 2, 1], [4, -2, 1, 1]];

export function paintCiRoom(
  ctx: CanvasRenderingContext2D, bounds: RoomEffectBounds, elapsed: number, opacity: number, tone: Tone = 'alarm',
): void {
  const { room } = bounds;
  const running = tone === 'running';
  const lights = alarmLights(bounds, elapsed, running ? runningTurnMs : alarmTurnMs);
  const covers = bulbs[tone] ??= [0, 1, 2, 3].map(frame => beacon(frame, tone));
  ctx.save();
  ctx.beginPath();
  ctx.rect(room.x, room.y, room.w, room.h);
  ctx.clip();
  const floorBeam = halo(tone, 128);
  const beamOpacity = opacity * (running ? .42 : .3);
  for (const light of lights) drawGlow(ctx, floorBeam, light.beam, beamOpacity);
  ctx.restore();

  const ambient = halo(tone, 48);
  for (const light of lights) {
    const glow = running ? .22 + light.brightness * .68 : .25 + light.brightness * .75;
    drawGlow(ctx, ambient, light.beacon, opacity * glow);
  }
  ctx.globalAlpha = opacity;
  for (const light of lights) {
    const x = Math.round(light.beacon.x - 4.5);
    const y = Math.round(light.beacon.y - 4);
    ctx.drawImage(covers[light.frame], x, y);
    if (light.brightness <= (running ? .85 : .75)) continue;
    for (const [dx, dy, w, h] of running ? sparks : flashes) {
      paint(ctx, running ? '#f2fbff' : '#ff6b6b', x + dx, y + dy, w, h);
    }
  }
  ctx.globalAlpha = 1;
}
