import { bitbuddiesPixels } from '../../art/bitbuddies-icons';
import type { RoomEffectBounds } from './office-room-effects';

const turnMs = 900;
const tau = Math.PI * 2;
const red = '#ff3b3b';
const casing = '#3a1012';
const warningInk = 'rgba(255,36,48,';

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

function beacon(turn: number): HTMLCanvasElement {
  const [canvas, ctx] = stamp(9, 8);
  const front = turn !== 2;
  for (const [y, inset] of [2, 1, 0, 0, 0, 0, 0, 1].entries()) paint(ctx, casing, inset, y, 9 - inset * 2);
  for (let y = 1; y < 5; y++) {
    const inset = y === 1 ? 2 : 1;
    paint(ctx, front ? red : '#9b161d', inset, y, 8 - inset * 2);
    paint(ctx, front ? '#c4161f' : '#6d0d12', 7, y);
  }
  paint(ctx, '#8d96a6', 1, 5, 7);
  paint(ctx, '#5c6372', 1, 6, 7);
  if (front) {
    const lens = turn === 0 ? 4 : turn === 1 ? 6 : 2;
    paint(ctx, '#ff9a9a', lens - 1, 1, 3, 3);
    paint(ctx, '#fff4f4', lens, 1, 1, 3);
  }
  return canvas;
}

const glows = new Map<number, HTMLCanvasElement>();
function halo(width: number): HTMLCanvasElement {
  const previous = glows.get(width);
  if (previous) return previous;
  const [canvas, painter] = stamp(width, width);
  const radius = width / 2;
  const light = painter.createRadialGradient(radius, radius, 0, radius, radius, radius);
  for (const [offset, strength] of [[0, .75], [.45, .3], [1, 0]]) light.addColorStop(offset, warningInk + strength + ')');
  paint(painter, light, 0, 0, width, width);
  glows.set(width, canvas);
  return canvas;
}

let bulbs: HTMLCanvasElement[] | undefined;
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
export function alarmLights({ room, floor }: RoomEffectBounds, elapsed: number) {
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

export function paintCiRoom(ctx: CanvasRenderingContext2D, bounds: RoomEffectBounds, elapsed: number, opacity: number): void {
  const { room } = bounds;
  const lights = alarmLights(bounds, elapsed);
  const covers = bulbs ??= [0, 1, 2, 3].map(beacon);
  ctx.save();
  ctx.beginPath();
  ctx.rect(room.x, room.y, room.w, room.h);
  ctx.clip();
  const floorBeam = halo(128);
  for (const light of lights) drawGlow(ctx, floorBeam, light.beam, opacity * .3);
  ctx.restore();

  const ambient = halo(48);
  for (const light of lights) drawGlow(ctx, ambient, light.beacon, opacity * (.25 + light.brightness * .75));
  ctx.globalAlpha = opacity;
  for (const light of lights) {
    const x = Math.round(light.beacon.x - 4.5);
    const y = Math.round(light.beacon.y - 4);
    ctx.drawImage(covers[light.frame], x, y);
    if (light.brightness <= .75) continue;
    for (const [dx, dy, w, h] of flashes) paint(ctx, '#ff6b6b', x + dx, y + dy, w, h);
  }
  ctx.globalAlpha = 1;
}
