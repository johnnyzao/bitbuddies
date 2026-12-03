import { expect, it } from 'vitest';
import type { Character } from '../sim/character';
import type { SpotDef } from '../layout/types';
import { AGENT_BIT_SLOT } from './agent-label-bits';
import { OfficeInk } from './office-callout-layout';
import { hitWidth, nameplateRank, OfficeNameplates } from './office-nameplates';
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
  expect(selected.content).toMatchObject({ role: 'SUB', provider: 'CODEX' });
  expect(hitWidth(selected)).toBe(selected.w);
  expect(hitWidth({ ...selected, focus: 'idle' })).toBe(selected.w - AGENT_BIT_SLOT);
});
