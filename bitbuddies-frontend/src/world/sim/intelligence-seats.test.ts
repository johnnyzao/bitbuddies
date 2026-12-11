import { expect, it } from 'vitest';
import cast from '../../../../shared/bitbuddies-human-cast.json';
import { drawIntelligenceCharacters, MAX_INTELLIGENCE_AGENTS, type IntelligenceCharacter, type IntelligenceRun } from '../../../../shared/intelligence';
import type { AgentInfo, OfficeSnapshot } from '../../../../shared/types';
import { officeArt } from '../../art/office-art';
import { INTELLIGENCE_STATIONS } from '../../art/intelligence-table-spec';
import { DEFAULT_WORLD_OPTIONS } from '../api';
import { INTELLIGENCE_ID } from '../layout/intelligence';
import { Sim } from './sim';

const characters = cast as IntelligenceCharacter[];

it('draws five free characters per pull and stops at ten reserved seats', () => {
  const taken = new Set([characters[0].seed]);
  const first = drawIntelligenceCharacters(characters.filter(c => !taken.has(c.seed)), new Set(), () => 0);
  const second = drawIntelligenceCharacters(characters.filter(c => !taken.has(c.seed)), new Set(first.map(c => c.seed)), () => 0);
  const crew = new Set(first.concat(second).map(c => c.seed));
  expect([first.length, second.length, crew.size]).toEqual([5, 5, 10]);
  expect(crew.has(characters[0].seed)).toBe(false);
  expect(drawIntelligenceCharacters(characters, crew)).toEqual([]);
  expect(drawIntelligenceCharacters(characters.slice(0, 3), new Set(characters.slice(0, 2).map(c => c.seed)))).toEqual([characters[2]]);
});

it('brings ten distinct actors through the real office door, sets laptops down, and releases the chairs', () => {
  const sim = new Sim(officeArt, () => DEFAULT_WORLD_OPTIONS, null, { replay: true });
  let time = Date.UTC(2026, 11, 11, 12);
  const room = { id: 'test', name: 'Test', slot: 2, path: '/test', seed: 33, createdAt: time };
  const agents = characters.slice(0, 11).map((c, i): AgentInfo => ({
    ...c, id: 'a' + i, sessionId: 's' + i, account: 'test', roomId: room.id, role: 'Test',
    kind: 'main', status: 'working', startedAt: time, statusSince: time, lastEventAt: time,
    recent: [], tasks: [], stats: { toolCalls: 0, tokensIn: 0, tokensOut: 0, subagents: 0 },
  }));
  const snapshot: OfficeSnapshot = { rev: 1, serverTime: time, rooms: [room], agents, accounts: [],
    meta: { demo: false, startedAt: time, sources: [], version: 'test' } };
  sim.applySnapshot(snapshot, time);
  const run: IntelligenceRun = { id: 'team-one', project: room.name, busy: true, failed: false, leader: 2, revision: 1,
    events: [], members: agents.slice(0, 10).map((a, seat) => ({
      seat, character: characters[seat], agentId: a.id, engine: 'codex', phase: 'working',
    })) };
  sim.setIntelligence(run);
  const roomLayout = sim.building.core.find(area => area.id === INTELLIGENCE_ID)!;
  const spots = sim.spots.group(INTELLIGENCE_ID);
  expect(INTELLIGENCE_STATIONS).toHaveLength(MAX_INTELLIGENCE_AGENTS);
  expect(spots).toHaveLength(MAX_INTELLIGENCE_AGENTS);
  expect(new Set(spots.map(s => s.furnitureId)).size).toBe(MAX_INTELLIGENCE_AGENTS);
  for (const spot of spots) {
    expect(sim.finder.find(roomLayout.door!.x, roomLayout.door!.y, spot.tx, spot.ty, []), `seat ${spot.rank}`).toBe(true);
  }
  const advance = (n: number) => {
    for (let i = 0; i < n; i++) { time += 40; sim.update(.04, time); }
  };
  const seen = new Set<string>();
  for (let i = 0; i < 1000; i++) {
    advance(1);
    seen.add(sim.chars.get('a0')!.held);
    sim.intelligence.laptops().forEach(state => seen.add(state));
    if (sim.intelligence.laptops().every(s => s === 'typing')) break;
  }
  expect(seen).toEqual(new Set(['laptop', 'none', 'empty', 'closed', 'open', 'typing']));
  for (const spot of spots) {
    const actor = sim.chars.get('a' + spot.rank)!;
    expect([actor.atSpot, actor.dir, actor.held, actor.pose]).toEqual([spot.id, spot.dir, 'none', 'type']);
    expect(sim.spots.ownerOf(spot.id)).toBe(actor.id);
  }
  expect(sim.chars.get('a10')?.atSpot).not.toBeOneOf(spots.map(s => s.id));
  run.events.push({ id: 2, from: 0, to: 2, at: time, kind: 'team', text: 'Ready for review' });
  sim.setIntelligence(run);
  advance(2);
  expect(sim.chars.get('a0')?.pose).toBe('talk');
  sim.setIntelligence(null);
  expect(spots.map(s => sim.spots.ownerOf(s.id))).toEqual(Array(10).fill(undefined));
  expect(sim.intelligence.laptops()).toEqual(Array(10).fill('empty'));
});
