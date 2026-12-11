import type { ArtModule } from '../../art/api';
import { bitbuddiesAppearance } from '../../art/character/cast';
import mailboxUrl from '../../art/release-mailbox.svg?inline';
import { Painter, activity, states } from '../../ui/circuit-icon-art';
import { CAR_WIDTH, carWheelPhase, paintCar } from '../../../../identity/assets/workspace/concept/exterior/carros/frota.js';
import { MAILBOX_FOOT, releaseEnvelopeAt, type releaseCarAt, type releaseCourierAt } from '../release-mail-motion';
import { sampleOfficePose } from './office-actor-stamps';
import { signalMotion } from './office-signal-layout';

type Car = NonNullable<ReturnType<typeof releaseCarAt>>;
type Courier = NonNullable<ReturnType<typeof releaseCourierAt>>;
const appearance = bitbuddiesAppearance(58);
const doorFrames = new Map<number, HTMLCanvasElement>();
const iconFrames = new Map<string, HTMLCanvasElement>();
let mailbox: HTMLImageElement | undefined;
let mailboxEdge: HTMLCanvasElement | undefined;

export function paintReleaseMailbox(ctx: CanvasRenderingContext2D) {
  if (!mailbox) {
    mailbox = new Image();
    mailbox.addEventListener('load', () => { if (mailbox) mailboxEdge = traceMailbox(mailbox); }, { once: true });
    mailbox.src = mailboxUrl;
  }
  if (!mailbox.complete || !mailbox.naturalWidth) return;
  const { x, y } = MAILBOX_FOOT;
  ctx.fillStyle = '#28352944';
  ctx.fillRect(x - 9, y - 1, 21, 3);
  ctx.drawImage(mailbox, x - 14, y - 33);
}

export function paintReleaseMailAlert(ctx: CanvasRenderingContext2D, age: number) {
  const { x, y } = MAILBOX_FOOT;
  if (mailboxEdge) {
    ctx.globalAlpha = .88 + .12 * Math.cos(age / 270);
    ctx.drawImage(mailboxEdge, x - 16, y - 35);
    ctx.globalAlpha = 1;
  }
  const { lift } = signalMotion(age, false);
  paintIcon(ctx, 'alert', x, y - 43 - lift * 4, age);
  if (age >= 480) return;
  const spread = 8 + Math.floor(age / 27);
  ctx.fillStyle = age < 230 ? '#def9eb' : '#f19595';
  ctx.globalAlpha = 1 - age / 530;
  for (const [dx, dy] of [[-1, -.5], [1, -.65], [.7, .45], [-.65, .5]]) {
    ctx.fillRect(Math.round(x + dx * spread), Math.round(y - 22 + dy * spread), age < 190 ? 2 : 1, 1);
  }
  ctx.globalAlpha = 1;
}

export function paintReleaseCourier(ctx: CanvasRenderingContext2D, art: ArtModule, courier: Courier, age: number) {
  const sprite = sampleOfficePose(art, { appearance, dir: courier.dir, pose: courier.pose, frame: 0,
    held: courier.carrying ? 'papers' : 'none', seated: false }, courier.elapsed);
  ctx.globalAlpha = courier.alpha;
  ctx.drawImage(sprite.canvas, Math.round(courier.x - sprite.ax), Math.round(courier.y - sprite.ay));
  ctx.globalAlpha = 1;
  const envelope = releaseEnvelopeAt(age);
  if (envelope) paintIcon(ctx, 'letter', envelope.x, envelope.y, envelope.elapsed);
}

export function paintReleaseCar(ctx: CanvasRenderingContext2D, image: HTMLImageElement, car: Car, tyreY: number) {
  if (!image?.complete || !image.naturalWidth) return;
  const left = Math.round(car.x - CAR_WIDTH / 2);
  const top = Math.round(car.y - tyreY);
  paintCar(ctx, image, carWheelPhase(car.distance), 1, left, top);
  if (car.braking) {
    ctx.fillStyle = '#ff927d';
    ctx.fillRect(left + 6, top + 10, 3, 2);
    ctx.fillStyle = '#db554c';
    ctx.fillRect(left + 5, top + 12, 3, 1);
  }
  if (car.door > 0) ctx.drawImage(doorFrame(Math.ceil(car.door * 5)), left + 14, top - 15);
}

function paintIcon(ctx: CanvasRenderingContext2D, kind: 'alert' | 'letter', x: number, y: number, age: number) {
  const def = kind === 'alert' ? states.blocked : activity.message;
  const frame = Math.floor(age / 380) % def.frames;
  const key = `${kind}:${frame}`;
  let canvas = iconFrames.get(key);
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.width = canvas.height = 16;
    const ink = canvas.getContext('2d')!;
    const painter = new Painter(16);
    def.draw(painter, frame);
    painter.render().forEach((color, i) => { if (color) { ink.fillStyle = color; ink.fillRect(i % 16, i >> 4, 1, 1); } });
    iconFrames.set(key, canvas);
  }
  ctx.drawImage(canvas, Math.round(x - 8), Math.round(y - 8));
}

function traceMailbox(sprite: HTMLImageElement) {
  const pad = 2;
  const width = sprite.naturalWidth + pad * 2;
  const height = sprite.naturalHeight + pad * 2;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(sprite, pad, pad);
  const rgba = ctx.getImageData(0, 0, width, height).data;
  const occupied = (index: number) => rgba[index * 4 + 3] > 127;
  const outside = new Uint8Array(width * height);
  const queue = [0];
  outside[0] = 1;
  for (let cursor = 0; cursor < queue.length; cursor++) {
    for (const neighbor of cardinal(queue[cursor], width, height)) {
      if (outside[neighbor] || occupied(neighbor)) continue;
      outside[neighbor] = 1;
      queue.push(neighbor);
    }
  }
  const rim = outside.map((visible, index) => Number(visible && cardinal(index, width, height).some(occupied)));
  ctx.clearRect(0, 0, width, height);
  for (let index = 0; index < outside.length; index++) {
    if (!outside[index]) continue;
    if (rim[index]) ctx.fillStyle = '#ff625d';
    else if (cardinal(index, width, height).some(neighbor => rim[neighbor])) ctx.fillStyle = '#652d34';
    else continue;
    ctx.fillRect(index % width, Math.floor(index / width), 1, 1);
  }
  return canvas;
}

function cardinal(index: number, width: number, height: number) {
  const result = [];
  if (index % width > 0) result.push(index - 1);
  if (index % width < width - 1) result.push(index + 1);
  if (index >= width) result.push(index - width);
  if (index < (height - 1) * width) result.push(index + width);
  return result;
}

function doorFrame(frame: number) {
  const prior = doorFrames.get(frame);
  if (prior) return prior;
  const canvas = document.createElement('canvas');
  canvas.width = 27;
  canvas.height = 32;
  const ctx = canvas.getContext('2d')!;
  // Hinge at native frame coordinate (36, 9); the free edge swings up toward the sidewalk.
  const free = [[6, 22], [6, 18], [7, 14], [8, 10], [9, 6]][frame - 1];
  const [edgeX, edgeY] = free;
  pixelPolygon(ctx, '#202d30', [[22, 23], [7, 24], [7, 30], [20, 30], [22, 27]]);
  pixelPolygon(ctx, '#354448', [[22, 23], [edgeX, edgeY], [edgeX, edgeY + 10], [22, 27]]);
  pixelPolygon(ctx, '#80968f', [[21, 23], [edgeX + 1, edgeY + 2], [edgeX + 1, edgeY + 5], [21, 24]]);
  pixelPolygon(ctx, '#c6cbc8', [[21, 25], [edgeX + 1, edgeY + 6], [edgeX + 1, edgeY + 9], [21, 27]]);
  ctx.fillStyle = '#f0eee3';
  ctx.fillRect(edgeX + 1, edgeY + 6, 2, 1);
  doorFrames.set(frame, canvas);
  return canvas;
}

function pixelPolygon(ctx: CanvasRenderingContext2D, color: string, points: number[][]) {
  ctx.fillStyle = color;
  const rows = points.map(([, y]) => y);
  for (let y = Math.min(...rows); y < Math.max(...rows); y++) {
    const scan = y + .5;
    const edges = [];
    for (let i = 0; i < points.length; i++) {
      const [x0, y0] = points[i];
      const [x1, y1] = points[(i + 1) % points.length];
      if ((y0 > scan) !== (y1 > scan)) edges.push(x0 + (x1 - x0) * (scan - y0) / (y1 - y0));
    }
    edges.sort((a, b) => a - b);
    for (let i = 0; i + 1 < edges.length; i += 2) ctx.fillRect(Math.floor(edges[i]), y, Math.ceil(edges[i+1]) - Math.floor(edges[i]), 1);
  }
}
