import type { CharacterFrameRequest, HeldItem, Pose } from '../api';

export const CHAR_W = 24;
export const CHAR_H = 34;
export const CHAR_AX = 12;
export const CHAR_AY = 31;
export const SEAT_DROP = 4;

type Seat = 'always' | 'optional' | 'never';
type Timing = readonly [frames: number, duration: number, seat: Seat];
const timeline = {
  stand: [2, 650, 'optional'], walk: [8, 95, 'never'], run: [8, 70, 'never'],
  sit: [4, 550, 'always'], type: [6, 125, 'always'], sleep: [2, 1000, 'always'],
  drink: [2, 700, 'optional'], use: [2, 380, 'optional'], raise_hand: [2, 320, 'optional'],
  talk: [2, 280, 'optional'], stretch: [2, 800, 'never'], read: [2, 1100, 'optional'],
  play: [2, 200, 'never'], wait: [2, 480, 'always'], cheer: [2, 260, 'optional'],
  laugh: [2, 190, 'optional'], game: [2, 150, 'optional'], rps: [2, 300, 'optional'],
  groom: [2, 420, 'never'], sulk: [2, 1300, 'optional'],
} as const satisfies Record<Pose, Timing>;

function timingColumn(index: 0 | 1): Readonly<Record<Pose, number>> {
  return Object.fromEntries(Object.entries(timeline).map(([pose, timing]) => [pose, timing[index]])) as Record<Pose, number>;
}
export const POSE_FRAMES = timingColumn(0);
export const POSE_DURATION = timingColumn(1);
export function isSeated(pose: Pose, requested = false): boolean {
  const seat = timeline[pose][2];
  return seat === 'always' || (requested && seat === 'optional');
}

export type View = 'down' | 'up' | 'side';
export type Point = readonly [x: number, y: number];
// Two projections of the same hand, in standing coordinates. The side view faces west.
type Placement = readonly [x: number, y: number, sideX: number, sideY: number];
export interface Action {
  view: View;
  frame: number;
  seated: boolean;
  torsoY: number;
  lean: number;
  nod: number;
  headX: number;
  jump: number;
  stride: number;
  swing: number;
  hands: readonly [Point, Point];
}

export const sharedGrip = (item: HeldItem) => ['box', 'laptop', 'papers', 'book', 'controller'].includes(item);

export function actionFor(req: CharacterFrameRequest): Action {
  const { dir, pose, held = 'none' } = req;
  const view = dir === 'left' || dir === 'right' ? 'side' : dir;
  const period = timeline[pose][0];
  const frame = ((Math.floor(req.frame) % period) + period) % period;
  const beat = frame % 2;
  const seated = isSeated(pose, req.seated);
  const moving = pose === 'walk' || pose === 'run';
  // Twice through contact, compression, passing and push-off, with opposite feet.
  const stride = moving ? [3, 2, 0, -2, -3, -2, 0, 2][frame] : 0;
  const swing = moving ? [0, 1, 2, 1, 0, -1, -2, -1][frame] : 0;
  const jump = pose === 'cheer' && !seated ? 3 * beat : 0;
  let torsoY = seated ? SEAT_DROP : -jump;
  let lean = 0, nod = 0, headX = 0;
  let left: Placement = [6, 23, 10, 23];
  let right: Placement = [16, 23, 12, 23];
  switch (pose) {
    case 'stand': nod = beat; break;
    case 'walk':
    case 'run': {
      lean = pose === 'run' && view === 'side' ? -1 : 0;
      torsoY -= Math.abs(swing) === 2 ? 1 : 0;
      const reach = pose === 'run' ? 2 : 1;
      left = [6, 22 + Math.sign(stride), 10 + stride * reach, 22 - Math.abs(swing)];
      right = [16, 22 - Math.sign(stride), 11 - stride * reach, 22 - Math.abs(swing)];
      break;
    }
    case 'sit':
      nod = Number(frame === 2);
      headX = Number(view === 'side' && frame === 1);
      left = [8, 21 + Number(frame === 1), 7, 21 + Number(frame === 1)];
      right = [14, 21 + Number(frame === 3), 9, 21 + Number(frame === 3)];
      break;
    case 'type': {
      const first = [1, 0, 2, 0, 1, 2][frame];
      const second = [0, 1, 0, 2, 2, 1][frame];
      // From behind, the fingertips clear the head on either side of the keyboard.
      left = [view === 'up' ? 3 : 5, 17 + first, 3, 18 + first];
      right = [view === 'up' ? 19 : 17, 17 + second, 5, 19 + second];
      nod = Number(frame === 4);
      break;
    }
    case 'sleep': nod = 2 + beat; headX = -1; left = [9, 20, 6, 20]; right = [13, 19, 8, 19]; break;
    case 'drink': right = [16, 21 - 5 * beat, 5, 21 - 5 * beat]; nod = beat; break;
    case 'use': right = [18, 19 - 2 * beat, 3 + beat, 19 - beat]; break;
    case 'raise_hand': right = [19 - beat, 8 + beat, 4 + beat, 8 + beat]; break;
    case 'talk': left = [7, 23 - beat, 10, 23 - beat]; right = [18, 19 - 2 * beat, 5 - beat, 19 - 2 * beat]; break;
    case 'stretch': left = [5 + beat, 8, 17, 8 + beat]; right = [16 - beat, 6 + beat, 6, 7]; break;
    case 'read': nod = 1 + beat; left = [7, 21, 6, 21]; right = [15, 20 + beat, 5, 20 + beat]; break;
    case 'play': right = [18 - beat * 3, 22 - 6 * beat, 8 - beat * 4, 21 - 5 * beat]; lean = -beat; break;
    case 'wait':
      nod = view === 'up' ? 1 : view === 'down' ? -1 : 0;
      headX = view === 'side' ? 1 : 0;
      left = [13, 18, 9, 18];
      right = [6, 18 - beat, 8 - beat, 18];
      if (held === 'popcorn') {
        left = [5, 19, 4, 19];
        right = beat ? [13, 14, 5, 14] : [8, 18, 6, 19];
      }
      break;
    case 'cheer':
      // The chin tucks on lift-off; even the tallest headwear stays inside the frame.
      nod = jump ? 2 : 0;
      left = [3, 9 + beat, 18, 9 + beat]; right = [19, 9 + beat, 3, 9 + beat]; break;
    case 'laugh': torsoY -= beat; left = [11, 22, 8, 22]; right = [15, 16 + beat, 8, 17 + beat]; break;
    case 'game': nod = beat; left = [7, 21 + beat, 6, 21]; right = [15, 21, 4, 21 + beat]; break;
    case 'rps': right = [19, held === 'none' ? 12 + beat * 7 : 17 + beat, 3, held === 'none' ? 13 + beat * 6 : 17 + beat]; break;
    case 'groom': right = [19 - beat, 13 + beat * 2, 4, 12 + beat * 2]; break;
    case 'sulk': nod = 2 + beat; left = [6, 24, 10, 24]; right = [16, 24, 12, 24]; break;
  }
  if (sharedGrip(held) && (moving || pose === 'stand' || pose === 'sit')) {
    left = [7, 21, 6, 21]; right = [15, 21, 5, 21];
  } else if (held === 'phone' && (pose === 'sit' || pose === 'read')) {
    right = [15, 19 - beat, 5, 19 - beat];
  }
  const project = ([x, y, sideX, sideY]: Placement): Point =>
    view === 'side' ? [sideX + lean, sideY + torsoY] : [x, y + torsoY];
  return { view, frame, seated, torsoY, lean, nod, headX, jump, stride, swing, hands: [project(left), project(right)] };
}
