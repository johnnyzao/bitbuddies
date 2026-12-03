import { expect, it } from 'vitest';
import type { CharacterFrameRequest, Pose } from './api';
import { bitbuddiesAppearance } from './character/cast';
import { isSeated, POSE_DURATION, POSE_FRAMES, renderOfficeHuman } from './character/office-human-render';
import { roomTheme, THEME_COUNT } from './theme';

const who = bitbuddiesAppearance(766, { look: 'f', parts: { hairStyle: 'bob', accessory: 'none' } });
const directions = ['up', 'right', 'down', 'left'] as const;
const sprite = (req: Omit<CharacterFrameRequest, 'appearance'>, appearance = who) => renderOfficeHuman({ ...req, appearance });
const draw = (pose: Pose, dir: CharacterFrameRequest['dir'], frame = 0) => sprite({ pose, dir, frame });

function pixel(view: ReturnType<typeof sprite>, x: number, y: number) {
  const offset = (y * view.buf.w + x) * 4;
  return Array.from(view.buf.data.slice(offset, offset + 4));
}

const rgb = (shade: string) => shade.slice(1).match(/../g)!.map(pair => parseInt(pair, 16));
const hasShade = (view: ReturnType<typeof sprite>, shade: string, bound = view.buf.h) => {
  const [r, g, b] = rgb(shade);
  for (let y = 0; y < bound; y++) for (let x = 0; x < view.buf.w; x++) {
    const [pr, pg, pb, alpha] = pixel(view, x, y);
    if (alpha >= 240 && r === pr && g === pg && b === pb) return true;
  }
  return false;
};

it('shows a readable pass for a delegate in the front and profiles, with the cord also visible from behind', () => {
  const role = bitbuddiesAppearance(766, { sub: true, parts: { hairStyle: 'bald', accessory: 'none' } });
  for (const dir of directions) {
    const req = { dir, pose: 'stand', frame: 0 } as const;
    const tagged = sprite(req, role);
    const plain = sprite(req, { ...role, lanyard: null });
    expect(tagged.buf.data).not.toEqual(plain.buf.data);
    expect(hasShade(tagged, '#f6f4ee')).toBe(dir !== 'up');
  }
  const front = { dir: 'down', pose: 'stand', frame: 0 } as const;
  expect(hasShade(sprite(front, { ...role, top: '#fff3d4' }), '#0c1b28')).toBe(true);
  expect(hasShade(sprite(front, { ...role, top: '#192536' }), '#ffd16d')).toBe(true);
  expect(who.lanyard).toBeNull();
});

it('keeps mirrored stride pixels on the same foot grid and lifts the standing character when cheering', () => {
  const left = draw('walk', 'left', 6);
  const right = draw('walk', 'right', 6);
  for (let y = 0; y < left.buf.h; y++) for (let x = 0; x < left.buf.w; x++) {
    expect(pixel(left, x, y)).toEqual(pixel(right, right.buf.w - 1 - x, y));
  }
  for (const dir of directions) {
    const contact = draw('cheer', dir, 0);
    const airborne = draw('cheer', dir, 1);
    expect([contact.ax, contact.ay]).toEqual([airborne.ax, airborne.ay]);
    const groundedFeet = (image: ReturnType<typeof sprite>) => Array.from({ length: image.buf.w }, (_, x) =>
      image.buf.alpha(x, image.ay - 1)).filter(alpha => alpha >= 240).length;
    expect(groundedFeet(contact)).toBeGreaterThan(0);
    expect(groundedFeet(airborne)).toBe(0);
    expect(draw('sulk', dir).buf.bounds()!.y).toBeGreaterThan(draw('stand', dir).buf.bounds()!.y);
  }
});

it('seats waiting actors, alternates the popcorn hand and keeps personal props visible from the intended angles', () => {
  expect(isSeated('wait', false)).toBe(true);
  expect(POSE_FRAMES.wait).toBe(2);
  expect(POSE_DURATION.wait).toBeGreaterThan(300);
  expect(POSE_DURATION.wait).toBeLessThan(800);
  for (const dir of ['down', 'right'] as const) {
    const waiting = (frame: number) => sprite({ pose: 'wait', dir, frame, held: 'popcorn' });
    expect(hasShade(waiting(0), '#fff9e6', 20)).toBe(false);
    expect(hasShade(waiting(1), '#fff9e6', 20)).toBe(true);
  }
  for (const pose of ['stand', 'walk'] as const) for (const dir of directions) {
    expect(hasShade(sprite({ pose, dir, frame: 0, held: 'popcorn' }), '#fff9e6')).toBe(true);
  }
  const game = (dir: CharacterFrameRequest['dir']) => sprite({ pose: 'game', dir, frame: 1, seated: true, held: 'controller' });
  expect(hasShade(game('down'), '#e8545a')).toBe(true);
  expect(hasShade(game('up'), '#e8545a')).toBe(false);
  for (const seat of [true, false]) {
    expect(hasShade(sprite({ pose: 'read', dir: 'down', frame: 0, seated: seat, held: 'phone' }), '#6fbdf0')).toBe(true);
  }
  for (const pose of ['cheer', 'laugh', 'game', 'rps', 'groom', 'sulk'] as const) {
    expect(POSE_FRAMES[pose]).toBe(2);
    expect(POSE_DURATION[pose]).toBeGreaterThan(100);
    expect(isSeated(pose, true)).toBe(pose !== 'groom');
  }
});

it('keeps pupils distinct from the face across a synthetic gradient of skin tones', () => {
  const brightness = ([r, g, b]: number[]) => (.2126 * r + .7152 * g + .0722 * b) / 255;
  for (const skin of ['#ffdcc0', '#e19d73', '#a16b47', '#784828', '#533121']) {
    const view = sprite({ pose: 'stand', dir: 'down', frame: 0 }, { ...who, skin, hairStyle: 'buzz', eyes: '#394951' });
    const adjacent = brightness(pixel(view, 8, 13));
    const nearPupil = [13, 14].map(y => Math.abs(brightness(pixel(view, 9, y)) - adjacent));
    expect(Math.max(...nearPupil), skin).toBeGreaterThan(.25);
  }
});

it('provides varied valid room finishes with a periodic seed and a stable wall and rug vocabulary', () => {
  expect(THEME_COUNT).toBeGreaterThan(1);
  const colors = new Set<string>();
  for (let offset = 0; offset < THEME_COUNT; offset++) {
    const base = roomTheme(offset);
    expect(roomTheme(offset - THEME_COUNT * 3)).toEqual(base);
    expect(roomTheme(offset + THEME_COUNT * 2 + .75)).toEqual(base);
    for (const color of [base.carpet, base.carpet2, base.accent, base.wall.base, base.wall.trim]) {
      expect(color).toMatch(/^#[a-f\d]{6}$/i);
    }
    colors.add(base.carpet);
  }
  expect(colors.size).toBeGreaterThan(1);
});
