import { expect, it } from 'vitest';
import type { AgentInfo, OfficeSnapshot, RoomEffect, RoomInfo } from '../../../../shared/types';
import { officeArt } from '../../art/office-art';
import { DEFAULT_WORLD_OPTIONS } from '../api';
import { beaconFacing, beaconFrame, fxFade } from '../render/github-fx';
import { cheerDelay, RoomFxState } from './github';
import { Sim } from './sim';

const browserAt = Date.UTC(2027, 1, 16, 10, 25);
const upstreamAt = browserAt + 5_300;
const studio: RoomInfo = { id: 'studio', name: 'Studio', path: '/test/workshop/studio', seed: 920, slot: 0, createdAt: browserAt };
const dispatch: RoomInfo = { ...studio, id: 'dispatch', name: 'Dispatch', path: '/test/workshop/dispatch', seed: 790, slot: 1 };

it('shows only the remaining lifetime of a signal received from a skewed clock', () => {
  const panel = new RoomFxState();
  const cue: RoomEffect = { kind: 'party', text: 'Collection published', agentId: 'publisher', at: upstreamAt - 830, until: upstreamAt + 6_400 };
  const rooms = [{ ...studio, effect: cue }];
  panel.sync(rooms, upstreamAt, browserAt);
  const event = panel.get(studio.id, browserAt)!;
  expect(event.start).toBe(browserAt - 830);
  expect(event.end).toBe(browserAt + 6_400);
  event.cheered.add('publisher');

  panel.sync(rooms, upstreamAt + 120, browserAt + 120);
  expect(panel.get(studio.id, browserAt + 120)).toBe(event);
  expect(event.cheered.has('publisher')).toBe(true);
  expect(panel.get(studio.id, event.end - 1)).toBe(event);
  expect(panel.get(studio.id, event.end)).toBeUndefined();

  const newCue: RoomEffect = { ...cue, at: upstreamAt + 9_000, until: upstreamAt + 14_500 };
  panel.sync([{ ...studio, effect: newCue }], newCue.at, browserAt + 9_000);
  expect(panel.get(studio.id, browserAt + 9_000)?.cheered.size).toBe(0);
});

it('withdraws a cleared alarm and keeps a local debug cue through ordinary updates', () => {
  const panel = new RoomFxState();
  const alarm: RoomEffect = { kind: 'alarm', text: 'Packaging paused', agentId: 'press-operator', at: upstreamAt, until: upstreamAt + 3_900 };
  panel.sync([{ ...studio, effect: alarm }, { ...dispatch, effect: { ...alarm, agentId: undefined } }], upstreamAt, browserAt);
  expect(panel.alarmOwner('press-operator', browserAt)?.roomId).toBe(studio.id);
  panel.active.get(dispatch.id)!.sticky = true;
  panel.sync([studio, dispatch], upstreamAt + 200, browserAt + 200);
  expect(panel.alarmOwner('press-operator', browserAt + 200)).toBeUndefined();
  expect(panel.get(dispatch.id, browserAt + 200)?.kind).toBe('alarm');
  panel.sync([{ ...studio, effect: alarm }], alarm.until + 1, browserAt + 4_000);
  expect(panel.active.has(studio.id)).toBe(false);
  expect(panel.get(dispatch.id, browserAt + 4_000)).toBeUndefined();
});

it('rotates a beacon through all four facings and fades at both ends of a signal', () => {
  const headings = Array.from({ length: 5 }, (_, quarter) => (quarter + .2) / 4);
  expect(headings.map(beaconFrame)).toEqual([0, 1, 2, 3, 0]);
  expect(beaconFacing(0.01)).toBeGreaterThan(.98);
  expect(beaconFacing(.47)).toBe(0);
  const cue = { start: 345, end: 4_100 };
  expect([345, 495, 1_715, 3_800, 4_100].map(at => fxFade(cue, at))).toEqual([0, .5, 1, .5, 0]);
});

it('celebrates once among the eligible colleagues and returns the owner to work', () => {
  const make = (name: string, home: RoomInfo, status: AgentInfo['status'], seed: number): AgentInfo => ({
    id: name.toLowerCase(), name, status, roomId: home.id, role: 'Lead', kind: 'main', look: 'f', sessionId: name,
    account: 'workshop', seed, startedAt: browserAt, statusSince: browserAt, lastEventAt: browserAt,
    recent: [], tasks: [], stats: { toolCalls: 0, tokensIn: 0, tokensOut: 0, subagents: 0 },
  });
  const scene = new Sim(officeArt, () => ({ ...DEFAULT_WORLD_OPTIONS, liveliness: 'calm' }), null);
  const roster = [make('Rose', studio, 'working', 922), make('Nora', studio, 'idle', 532),
    make('Jules', studio, 'waiting', 173), make('Tomas', dispatch, 'working', 633)];
  const briefing: OfficeSnapshot = {
    rev: 40, serverTime: browserAt, rooms: [studio, dispatch], agents: roster, accounts: [],
    meta: { demo: false, startedAt: browserAt, sources: [], version: 'test-fixture' },
  };
  scene.applySnapshot(briefing, browserAt);
  scene.fastForward(browserAt + 1_000);
  const partyAt = browserAt + 1_000;
  const cue: RoomEffect = { kind: 'party', text: 'The exhibit opened', agentId: 'rose', at: partyAt, until: partyAt + 12_500 };
  const show = { ...briefing, rev: 41, serverTime: partyAt, rooms: [{ ...studio, effect: cue }, dispatch] };
  scene.applySnapshot(show, partyAt);
  const observed = new Set<string>();
  for (let elapsed = 0; elapsed <= 2_500; elapsed += 40) {
    scene.update(.04, partyAt + elapsed);
    for (const actor of scene.chars.values()) if (actor.pose === 'cheer') observed.add(actor.id);
    if (elapsed === 800) {
      expect(scene.person('rose')?.icon).toBe('star');
      expect(scene.effects).toContainEqual(expect.objectContaining({ kind: 'confetti', charId: 'rose' }));
    }
  }
  expect(observed).toEqual(new Set(['rose', 'nora']));
  expect(scene.person('jules')?.pose).toBe('raise_hand');
  const scheduled = roster.map(actor => cheerDelay(actor.id));
  expect(new Set(scheduled).size).toBeGreaterThan(1);
  expect(scheduled.every(delay => delay >= 0 && delay < 700)).toBe(true);

  scene.applySnapshot({ ...show, rev: 42, serverTime: partyAt + 2_520 }, partyAt + 2_520);
  for (let elapsed = 2_520; elapsed <= 7_000; elapsed += 40) {
    scene.update(.04, partyAt + elapsed);
    if (elapsed >= 4_800) expect(scene.person('rose')?.pose).not.toBe('cheer');
  }
  const owner = scene.person('rose')!;
  expect(owner.atSpot).toBe(owner.homeSpot);
  expect(owner.pose).toBe('type');
});
