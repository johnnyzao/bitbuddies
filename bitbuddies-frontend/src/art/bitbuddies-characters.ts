import { createSpriteAtlas, drawRobot, drawRobotPose, gestureTiming, idleMs, robots, sprite, stepMs, walkFrames } from '../../../identity/assets/agents/concept/sprites-escritorio/robots.js';
import type { RobotModel } from '../../../shared/bitbuddies-robots';
import type { CharacterFrameRequest, HeldItem, Pose, Sprite } from './api';

const directions = { down: 'sul', up: 'norte', left: 'oeste', right: 'este' } as const;
const timing = {
  ...gestureTiming,
  idle: { frames: 3, duration: idleMs },
  walk: { frames: walkFrames, duration: stepMs },
  work: { frames: 4, duration: 190 },
  use: { frames: 4, duration: 190 },
  drink: { frames: 4, duration: 350 },
};
const defaultHeld: Partial<Record<Pose, HeldItem>> = {
  drink: 'coffee',
  game: 'controller',
  play: 'paddle',
  read: 'book',
};
let atlas: HTMLCanvasElement | undefined;
const frames = new Map<string, Sprite>();
const avatars = new Map<string, HTMLCanvasElement>();

export function robotIndex(model: RobotModel): number {
  return robots.findIndex(robot => robot.id === model);
}

function actionFor(pose: Pose) {
  if (pose === 'stand' || pose === 'sit') return 'idle';
  if (pose === 'run') return 'walk';
  if (pose === 'type') return 'work';
  return pose;
}

export const robotFrameCount = (pose: Pose) => timing[actionFor(pose)].frames;
export const robotFrameDuration = (pose: Pose) => pose === 'run' ? 70 : timing[actionFor(pose)].duration;

export function bitbuddiesRobotSprite(index: number, req: Pick<CharacterFrameRequest, 'dir' | 'pose' | 'frame' | 'seated' | 'held'>): Sprite {
  const action = actionFor(req.pose);
  const direction = directions[req.dir];
  const seated = (req.seated ?? req.pose === 'sit') && action !== 'walk';
  const count = robotFrameCount(req.pose);
  const frame = ((Math.floor(req.frame) % count) + count) % count;
  const held = req.held && req.held !== 'none' ? req.held : defaultHeld[req.pose] ?? 'none';
  const key = `${index}|${direction}|${action}|${seated ? 1 : 0}|${frame}|${held}`;
  const cached = frames.get(key);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = sprite.width;
  canvas.height = sprite.height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    if (!seated && held === 'none' && (action === 'idle' || action === 'walk' || action === 'work')) {
      atlas ??= createSpriteAtlas({ work: true });
      drawRobot(ctx, atlas, index, direction, action, frame, sprite.footX, sprite.footY);
    } else {
      drawRobotPose(ctx, index, direction, action, frame, seated, held);
    }
  }
  const result = { canvas, ax: sprite.footX, ay: sprite.footY };
  if (frames.size >= 4096) frames.clear();
  frames.set(key, result);
  return result;
}

export function bitbuddiesRobotAvatar(index: number, scale: number): HTMLCanvasElement {
  const key = `${index}|${scale}`;
  const cached = avatars.get(key);
  if (cached) return cached;
  const { canvas: frame } = bitbuddiesRobotSprite(index, { dir: 'down', pose: 'stand', frame: 0 });
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 22 * scale;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(frame, 2, 0, 22, 22, 0, 0, canvas.width, canvas.height);
  }
  avatars.set(key, canvas);
  return canvas;
}
