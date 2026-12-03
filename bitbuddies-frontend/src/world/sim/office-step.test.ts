import { expect, it, vi } from 'vitest';
import { FOOT_DX, FOOT_DY, TILE } from '../constants';
import type { SpotDef } from '../layout/types';
import type { Character } from './character';
import { runOfficeStep, SPOT_TRAVEL_MS } from './office-step';

const desk = { id: 'desk', x: 70, y: 62, tx: 3, ty: 2, seated: true, sortY: 72 } as SpotDef;

function setup() {
  const avatar = {
    x: 50, y: 72, tx: 1, ty: 1, dir: 'down', held: 'book', seated: false,
    sortY: null, atSpot: null, enterFrom: null, stepT: 0, stepStarted: false,
    setPose: vi.fn(), setIcon: vi.fn(), gone: false,
  } as unknown as Character;
  const scene = {
    inspect: vi.fn((id: string | null) => id === desk.id ? desk : undefined),
    dock: vi.fn((actor: Character, fixture: SpotDef) => {
      actor.atSpot = fixture.id;
      actor.seated = Boolean(fixture.seated);
    }),
    emit: vi.fn(),
    route: vi.fn(() => true),
  };
  return { avatar, scene };
}

it('anchors furniture depth during seat entry, then restores the approach tile on exit', () => {
  const { avatar, scene } = setup();
  const enter = { t: 'enter', spot: desk.id } as const;
  const seconds = SPOT_TRAVEL_MS / 2000;
  expect(runOfficeStep(scene, avatar, enter, seconds, 0)).toBe(false);
  expect([avatar.x, avatar.y, avatar.sortY]).toEqual([60, 67, 72]);
  avatar.stepT = SPOT_TRAVEL_MS / 2;
  expect(runOfficeStep(scene, avatar, enter, seconds, 100)).toBe(true);
  expect(scene.dock).toHaveBeenCalledOnce();
  expect(avatar.setPose).toHaveBeenLastCalledWith('sit', 'book');

  avatar.stepStarted = false;
  avatar.stepT = 0;
  const exit = { t: 'exit' } as const;
  expect(runOfficeStep(scene, avatar, exit, SPOT_TRAVEL_MS / 1000, 200)).toBe(true);
  expect([avatar.x, avatar.y, avatar.tx, avatar.ty]).toEqual([desk.tx * TILE + FOOT_DX, desk.ty * TILE + FOOT_DY, desk.tx, desk.ty]);
  expect([avatar.atSpot, avatar.sortY, avatar.seated]).toEqual([null, null, false]);
});

it('starts an animation machine once and skips the condition test before its minimum time', () => {
  const { avatar, scene } = setup();
  const action = { t: 'act', pose: 'type', dir: 'up', held: 'laptop', machine: 'screen', ms: 500 } as const;
  expect(runOfficeStep(scene, avatar, action, .1, 200)).toBe(false);
  expect(runOfficeStep(scene, avatar, action, .1, 300)).toBe(false);
  expect(scene.emit).toHaveBeenCalledExactlyOnceWith('screen', 700);
  expect(avatar.dir).toBe('up');

  avatar.stepStarted = false;
  avatar.stepT = 0;
  const test = vi.fn(() => false);
  const wait = { t: 'until', cond: test, minMs: 200, maxMs: 1_000 } as const;
  expect(runOfficeStep(scene, avatar, wait, .1, 300)).toBe(false);
  expect(test).not.toHaveBeenCalled();
  avatar.stepT = wait.maxMs;
  expect(runOfficeStep(scene, avatar, wait, .1, 1300)).toBe(true);
  expect(test).not.toHaveBeenCalled();
});
