import type { Direction } from './navigation.ts';

type Pose = 'stand' | 'walk' | 'run' | 'type';
const ROW: Record<Direction, number> = { down: 0, left: 1, up: 2, right: 3 };
const CAST = [0, 1, 2, 0];
const WIDTH = 24, HEIGHT = 34, FOOT_X = 12, FOOT_Y = 31;
const atlas = new Image();
atlas.src = new URL('assets/cast.png', (document.currentScript as HTMLScriptElement).src).href;
const ready = atlas.decode();

function draw(ctx: CanvasRenderingContext2D, avatar: number, x: number, y: number, direction: Direction, pose: Pose, time: number) {
  const row = CAST[avatar] * 4 + ROW[direction];
  const stride = pose === 'walk' ? 100 : pose === 'run' ? 64 : 0;
  const frame = stride ? 2 + Math.floor(time / stride) % 8 : Number((time + avatar * 600) % 3000 >= 2860);
  const behindDesk = pose === 'type' ? 5 : 0;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(atlas, frame * WIDTH, row * HEIGHT, WIDTH, HEIGHT,
    Math.round(x) - FOOT_X, Math.round(y) - FOOT_Y + behindDesk, WIDTH, HEIGHT);
}

Object.assign(window, { CircuitActors: { draw, ready } });
