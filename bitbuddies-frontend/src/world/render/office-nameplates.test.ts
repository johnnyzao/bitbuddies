import { expect, it } from 'vitest';
import type { Character } from '../sim/character';
import type { SpotDef } from '../layout/types';
import { petIds, petNames } from '../sim/office-pet-clips';
import { AGENT_BIT_SLOT } from './agent-label-bits';
import { OfficeInk } from './office-callout-layout';
import { hitWidth, nameplateRank, OfficeNameplates, showDefaultNameplates } from './office-nameplates';
import type { HeadInfo } from './renderer';

it('keeps focus, the visitor and approval visible in an otherwise quiet overview', () => {
  const idle = { focus: 'idle', mode: 'idle', kind: 'main', visiting: false } as const;
  expect([
    nameplateRank(idle, false),
    nameplateRank({ ...idle, focus: 'selected' }, false),
    nameplateRank({ ...idle, visiting: true }, false),
    nameplateRank({ ...idle, mode: 'wait' }, false),
    nameplateRank({ ...idle, kind: 'sub' }, true),
  ]).toEqual([0, 100, 92, 90, 40]);
});

it.each(['claude', 'codex', 'antigravity'] as const)('uses the same compact mark slot for %s at either zoom', provider => {
  const marks = new OfficeNameplates(new OfficeInk((_font, text) => text.length * 5), { account: () => undefined });
  const character = { id: 'fixture', mode: 'idle', info: { id: 'fixture', name: 'Test', kind: 'main', provider } } as Character;
  const widths = [1, 3].map(zoom => {
    const label = marks.plan(character, {} as HeadInfo, false, { agent: null, hover: null, names: true, zoom })!;
    expect(marks.place(label, 140, 80, 280, () => true)).toBe(true);
    expect(label.content).toEqual({ nameWidth: 20, role: '', roleWidth: 0, engine: provider });
    return hitWidth(label);
  });
  expect(widths).toEqual([46, 46]);
});

it('keeps the nameplate under the feet and reserves the actual click target', () => {
  const marks = new OfficeNameplates(new OfficeInk((_font, text) => text.length * 5), {
    account: () => undefined, fixture: () => ({ kind: 'desk' }) as SpotDef,
  });
  const agent = {
    id: 'box', seated: true, dir: 'down', atSpot: 'desk', mode: 'idle',
    info: { name: 'Box', kind: 'sub', provider: 'codex' },
  } as Character;
  const head = {} as HeadInfo;
  const selected = marks.plan(agent, head, false, { agent: 'box', hover: null, names: false, zoom: 3 })!;
  expect(selected).toMatchObject({ focus: 'selected', compact: false });
  expect(marks.place(selected, 140, 80, 280, (_x, y) => y > 45)).toBe(true);
  expect(selected.y).toBe(83);
  expect(marks.place(selected, 140, 80, 280, (_x, y) => y > 90)).toBe(true);
  expect(selected.y).toBe(102);
  expect(selected.content).toMatchObject({ role: 'SUB', engine: 'codex' });
  expect(hitWidth(selected)).toBe(selected.w);
  expect(hitWidth({ ...selected, focus: 'idle' })).toBe(selected.w - AGENT_BIT_SLOT);
});

it('stays centered by dropping a row on collision and ignores the invisible idle bit slot', () => {
  const marks = new OfficeNameplates(new OfficeInk((_font, text) => text.length * 5), {
    account: () => undefined, fixture: () => undefined,
  });
  const makeAgent = (id: string, name: string) => ({
    id, seated: false, dir: 'down', atSpot: null, mode: 'idle',
    info: { name, kind: 'main', provider: 'claude' },
  } as unknown as Character);
  const head = {} as HeadInfo;

  // Two idle neighbours whose visible pills sit 4 px apart: invisible 20 px bit slot must not trigger a shift.
  const left = marks.plan(makeAgent('a', 'Bonifacio'), head, false, { agent: null, hover: null, names: true, zoom: 1.5 })!;
  const right = marks.plan(makeAgent('b', 'Pantaleao'), head, false, { agent: null, hover: null, names: true, zoom: 1.5 })!;
  const placed: { x: number; y: number; w: number; h: number }[] = [];
  const fits = (x: number, y: number, w: number, h: number) =>
    !placed.some(r => x < r.x + r.w && x + w > r.x && y < r.y + r.h && y + h > r.y);

  expect(marks.place(right, 180, 100, 320, fits)).toBe(true);
  placed.push({ x: right.x, y: right.y, w: hitWidth(right), h: right.h });
  expect(marks.place(left, 105, 100, 320, fits)).toBe(true);
  expect(left.y).toBe(103);
  expect(left.x).toBe(Math.round(105 - hitWidth(left) / 2));

  // When the centered row actually overlaps, drop straight down instead of drifting sideways.
  const overlapping = marks.plan(makeAgent('c', 'Zezinha'), head, false, { agent: null, hover: null, names: true, zoom: 1.5 })!;
  expect(marks.place(overlapping, 175, 100, 320, fits)).toBe(true);
  expect(overlapping.x).toBe(Math.round(175 - hitWidth(overlapping) / 2));
  expect(overlapping.y).toBe(122);
});

it('gives both dogs compact nameplates below their paws without covering existing labels', () => {
  const marks = new OfficeNameplates(new OfficeInk((_font, text) => text.length * 5), { account: () => undefined });
  const [maya, rybo] = petIds.map(id => petNames[id]);
  expect([maya, rybo]).toEqual(['Maya', 'Rybo']);
  expect(showDefaultNameplates(true, 1)).toBe(true);
  expect(showDefaultNameplates(true, .98)).toBe(false);
  expect(showDefaultNameplates(false, 2)).toBe(false);

  expect(marks.placePet(maya, 140, 80, 320, () => true)).toEqual({ x: 125, y: 83, w: 30, h: 15 });
  expect(marks.placePet(rybo, 140, 80, 320, (_x, y) => y >= 98)).toEqual({ x: 125, y: 102, w: 30, h: 15 });
  expect(marks.placePet(rybo, 318, 80, 320, () => true)?.x).toBe(288);
  expect(marks.placePet(rybo, 321, 80, 320, () => true)).toBeUndefined();
  expect(marks.placePet(rybo, 140, 80, 320, () => false)).toBeUndefined();
});
