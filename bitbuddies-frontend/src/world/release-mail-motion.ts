import type { Dir, Pose, Rect } from '../art/api';
import { RECEPTION_PATH, STREET_SIDEWALK_Y, rectPx } from './layout/geometry';
import { TILE } from './constants';

export const MAIL_TIMING = {
  brake: 1380, park: 2200, doorOpen: 2640, stepOut: 2740, sidewalk: 3490,
  shut: 3770, carLeaves: 3920, joinPath: 4800, walkEnds: 9350, deposit: 9950,
  turn: 10240, end: 12400,
} as const;

const path = rectPx(RECEPTION_PATH);
const foot = { x: path.x - 18, y: 7 };
const walkwayX = path.x + path.w / 2;
const streetY = (STREET_SIDEWALK_Y + 2) * TILE;
const sidewalkY = streetY - 26;
const parkedX = walkwayX + 130;
const laneY = streetY + 29;
const parkedY = streetY + 20;
const startX = -229;
const stopY = foot.y + 6;

export const MAILBOX_FOOT = foot;
export const MAILBOX_BOUNDS: Rect = { x: foot.x - 15, y: foot.y - 52, w: 30, h: 54 };

export interface OfficeReleaseMailFrame {
  tripAt: number | null;
  unreadAt: number | null;
}

const clamp = (value: number) => Math.max(0, Math.min(1, value));
const blend = (from: number, to: number, value: number) => from + (to - from) * clamp(value);
function ease(value: number) {
  const p = clamp(value);
  return p * p * (3 - 2 * p);
}

export function releaseCarAt(age: number) {
  if (age < 0 || age > 6330) return null;
  const t = MAIL_TIMING;
  const brakeX = parkedX - 49;
  let x = blend(startX, brakeX, age / t.brake);
  let y = laneY;
  if (age >= t.brake && age < t.park) {
    const p = (age - t.brake) / (t.park - t.brake);
    x = blend(brakeX, parkedX, Math.sin(p * Math.PI / 2));
    // Straighten before the final part of braking. The sprite stays just inside the kerb.
    y = blend(laneY, parkedY, ease(p / .72));
  } else if (age >= t.park) {
    const seconds = Math.max(0, (age - t.carLeaves) / 1000);
    x = parkedX + seconds * (28 + 29 * seconds);
    y = blend(parkedY, laneY, ease(seconds / .8));
  }
  const opening = ease((age - t.park) / (t.doorOpen - t.park));
  const closing = 1 - ease((age - t.sidewalk) / (t.shut - t.sidewalk));
  return { x, y, distance: x - startX, braking: age >= t.brake && age < t.carLeaves, door: Math.min(opening, closing) };
}

export function releaseCourierAt(age: number): {
  x: number; y: number; dir: Dir; pose: Pose; elapsed: number; carrying: boolean; alpha: number;
} | null {
  const t = MAIL_TIMING;
  if (age < t.stepOut || age >= t.end) return null;
  if (age < t.sidewalk) {
    const p = (age - t.stepOut) / (t.sidewalk - t.stepOut);
    return { x: blend(parkedX - 3, parkedX - 8, ease(p)), y: blend(parkedY + 1, sidewalkY, p),
      dir: 'up', pose: 'walk', elapsed: age - t.stepOut, carrying: true, alpha: clamp((age - t.stepOut) / 170) };
  }
  if (age < t.joinPath) return { x: blend(parkedX - 8, walkwayX, (age - t.sidewalk) / (t.joinPath - t.sidewalk)),
    y: sidewalkY, dir: 'left', pose: 'walk', elapsed: age - t.sidewalk, carrying: true, alpha: 1 };
  if (age < t.walkEnds) return { x: blend(walkwayX, walkwayX - 2, (age - t.walkEnds + 280) / 280),
    y: blend(sidewalkY, stopY, (age - t.joinPath) / (t.walkEnds - t.joinPath)),
    dir: age > t.walkEnds - 95 ? 'left' : 'up', pose: 'walk', elapsed: age - t.joinPath, carrying: true, alpha: 1 };
  if (age < t.turn) return { x: walkwayX - 2, y: stopY, dir: 'left', pose: 'use', elapsed: age - t.walkEnds, carrying: false, alpha: 1 };
  return { x: walkwayX, y: blend(stopY, 190, (age - t.turn) / (t.end - t.turn)), dir: 'down', pose: 'walk',
    elapsed: age - t.turn, carrying: false, alpha: clamp((t.end - age) / 245) };
}

export function releaseEnvelopeAt(age: number) {
  const t = MAIL_TIMING;
  if (age < t.walkEnds || age >= t.deposit) return null;
  const p = clamp((age - t.walkEnds - 145) / (t.deposit - t.walkEnds - 145));
  return { x: blend(walkwayX - 12, foot.x + 1, p), y: blend(stopY - 13, foot.y - 20, p) - Math.sin(Math.PI * p) * 8,
    elapsed: age - t.walkEnds };
}
