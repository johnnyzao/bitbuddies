import { expect, it, vi } from 'vitest';
import type { Activity, AgentInfo, OfficeSnapshot, RoomInfo, ShellJob } from '../../../../shared/types';
import { circuitPlayerAppearance } from '../../art/character/circuit-player';
import { officeArt } from '../../art/office-art';
import { DEFAULT_WORLD_OPTIONS } from '../api';
import { CORE_COLS, TILE } from '../constants';
import { inRect, RECEPTION_DOOR_CENTERS, RECEPTION_DOOR_TILES } from '../layout/geometry';
import type { Character } from './character';
import { SHELL_DONE_TOOL, Sim } from './sim';
import { canStand, RECEPTION_EXIT_Y, VISITOR_ID, visitorInfo } from './visitor';

const opened = Date.UTC(2028, 6, 12, 14, 30);
const homes: RoomInfo[] = ['press', 'paint', 'frame', 'binding', 'stores', 'catalogue'].map((id, i) => ({
  id, name: id, slot: 2 + i * 7, path: '/test/atelier/' + id, seed: 997 + i * 301, createdAt: opened,
}));

function worker(id: string, room = homes[0].id, patch: Partial<AgentInfo> = {}): AgentInfo {
  return {
    id, name: id, roomId: room, role: 'Artist', kind: 'main', look: 'm', sessionId: 'session-' + id,
    status: 'working', account: 'atelier', seed: 71 + Array.from(id).reduce((sum, ch) => sum * 13 + ch.charCodeAt(0), 0) % 400_000,
    recent: [], tasks: [], startedAt: opened, lastEventAt: opened, statusSince: opened,
    stats: { toolCalls: 0, tokensIn: 0, tokensOut: 0, subagents: 0 }, ...patch,
  };
}

class Atelier {
  time = opened;
  revision = 0;
  readonly scene: Sim;
  constructor(art = officeArt) {
    this.scene = new Sim(art, () => ({ ...DEFAULT_WORLD_OPTIONS, liveliness: 'calm' }), null, { patioSeed: 225 });
  }

  send(rooms: readonly RoomInfo[], crew: readonly AgentInfo[]) {
    const report: OfficeSnapshot = { rev: ++this.revision, serverTime: this.time, rooms: [...rooms], agents: [...crew], accounts: [],
      meta: { demo: false, startedAt: opened, version: 'test-fixture', sources: [] } };
    this.scene.applySnapshot(report, this.time);
  }

  advance(seconds: number, done?: () => boolean, observe?: () => void) {
    for (let frame = 0; frame < 60 * seconds && !done?.(); frame++) {
      this.time += 1000 / 60;
      this.scene.update(1 / 60, this.time);
      observe?.();
    }
    if (done) expect(done()).toBe(true);
  }

  area(id: string) { return this.scene.rooms.get(id)!; }
  person(id: string) { return this.scene.person(id)!; }
}

const home = (actor: Character) => actor.homeSpot !== null && actor.atSpot === actor.homeSpot && actor.step === null && actor.queue.length === 0;
const point = (actor: Character) => [actor.x, actor.y] as const;

it('preserves a new Dot arrival when the task completes before the elevator starts', () => {
  const office = new Atelier();
  const requestId = 'dot_1234567890abcdef12345678';
  const workerReport = worker('dot-codex', homes[0].id, { dot: { requestId, name: 'Salazar' } });
  office.send(homes.slice(0, 1), []);
  office.scene.dot.accept({
    name: 'Salazar', linkedAt: opened - 1000,
    requests: [{ requestId, dot: 'Salazar', sessionId: workerReport.sessionId, status: 'working', createdAt: opened }],
  });
  office.advance(.1);
  office.send(homes.slice(0, 1), [workerReport]);
  const receiver = office.person(workerReport.id);
  expect(receiver.queue[0]?.t).toBe('elevOut');
  office.send(homes.slice(0, 1), [{ ...workerReport, status: 'idle' }]);
  expect(receiver.queue[0]?.t).toBe('elevOut');
  office.advance(18, () => office.scene.dot.pass?.requestId === requestId);
  expect(receiver).toMatchObject({ inside: false, arriving: true, tx: 6, ty: 2 });
});

it('walks a Circuit visitor through either opening, never through the wall, and keeps it out of the roster', () => {
  const office = new Atelier();
  const resident = worker('printer');
  office.send(homes.slice(0, 1), [resident]);
  const guest = visitorInfo({ name: 'Sculptor', look: circuitPlayerAppearance.look }, office.time);
  const walker = office.scene.setVisitor(guest, office.time, circuitPlayerAppearance)!;
  expect(walker.appearance).toBe(circuitPlayerAppearance);
  expect(walker.tx).toBe(RECEPTION_DOOR_TILES[0]);
  expect(canStand(office.scene.building.grid, walker.x, walker.y)).toBe(true);
  expect(office.scene.chars.has(VISITOR_ID)).toBe(false);
  expect([...office.scene.people()]).toContain(walker);
  const oldX = walker.x;
  office.scene.visitorIntent = { dx: 1, dy: 0, run: false };
  office.advance(.18);
  expect(walker.x).toBeGreaterThan(oldX);
  office.send(homes.slice(0, 1), [resident]);
  expect(office.scene.visitor).toBe(walker);
  expect([...office.scene.chars.keys()]).toEqual([resident.id]);

  office.scene.visitorIntent = { dx: 0, dy: -1, run: true };
  walker.x = RECEPTION_DOOR_CENTERS[0] * TILE - 9;
  walker.y = RECEPTION_EXIT_Y + 7;
  office.advance(.5);
  expect(office.scene.officePlayerAtReceptionExit).toBe(false);
  expect(walker.y).toBeGreaterThanOrEqual(RECEPTION_EXIT_Y);
  for (const center of RECEPTION_DOOR_CENTERS) {
    walker.x = center * TILE;
    walker.y = RECEPTION_EXIT_Y + 4;
    office.scene.visitorIntent = { dx: 0, dy: -1, run: false };
    office.advance(1 / 60);
    expect(office.scene.officePlayerAtReceptionExit).toBe(false);
    office.advance(.25, () => office.scene.officePlayerAtReceptionExit);
    expect(walker.y).toBe(RECEPTION_EXIT_Y);
  }
  office.scene.setVisitor(null, office.time, circuitPlayerAppearance);
  expect(office.scene.visitorIntent).toEqual({ dx: 0, dy: 0, run: false });
  expect(office.scene.person(VISITOR_ID)).toBeUndefined();
  expect([...office.scene.people()]).not.toContain(walker);
});

it('maps a department roster to work, approval, limited board items and ordered accounts', () => {
  const office = new Atelier();
  const records = Array.from({ length: 14 }, (_, i) => ({ id: 'exhibit-' + i, status: 'completed' as const, title: 'Review print ' + i }));
  const proof = worker('proof', 'press', { tasks: records, account: 'west' });
  const press = worker('plate', 'press', { kind: 'sub', parentId: proof.id, tasks: records, account: 'east' });
  const reviewer = worker('heading', 'press', { status: 'waiting', tasks: [{ id: 'wait', title: 'Check size', status: 'pending' }], account: 'west' });
  office.send(homes.slice(0, 2), [proof, press, reviewer, worker('watercolour', 'paint', { account: 'wall' })]);
  office.advance(.28);
  expect(office.person(proof.id).pose).toBe('type');
  expect(office.person(reviewer.id)).toMatchObject({ mode: 'wait', pose: 'raise_hand' });
  const active = office.area('press');
  expect(active).toMatchObject({ phase: 'ready', lightOn: true, accounts: ['east', 'west'] });
  expect(active.board.map(row => row.status)).toEqual([...records.map(row => row.status), 'pending']);
  expect(office.area('paint')).toMatchObject({ accounts: ['wall'], board: [] });
});

it.each(['resume', 'depart'] as const)('settles first-arrival lighting through a mid-switch %s', outcome => {
  const office = new Atelier();
  const host = worker('studio-chief');
  const visitor = worker('newbook', 'paint');
  office.send(homes.slice(0, 1), [host]);
  office.advance(.34);
  office.send(homes.slice(0, 2), [host, visitor]);
  const entrant = office.person(visitor.id);
  const room = office.area('paint');
  expect(room).toMatchObject({ phase: 'building', lightOn: false });
  expect(entrant.step?.t ?? entrant.queue.at(0)?.t).toBe('elevOut');
  office.advance(90, () => entrant.step?.t === 'switch');
  expect(room.switchClaim).toBe(entrant.id);
  if (outcome === 'resume') {
    office.send(homes.slice(0, 2), [host, { ...visitor, status: 'waiting' }]);
    office.advance(.33);
    office.send(homes.slice(0, 2), [host, visitor]);
    office.advance(90, () => home(entrant) && entrant.pose === 'type');
    expect(entrant.pose).toBe('type');
    expect(room).toMatchObject({ phase: 'ready', lightOn: true });
  } else {
    office.send(homes.slice(0, 1), [host, { ...visitor, status: 'offline' }]);
    office.advance(60, () => entrant.leaving && !room.lightOn);
    expect(office.scene.person(entrant.id)).toBe(entrant);
    office.advance(90, () => !office.scene.rooms.has('paint'));
    office.advance(90, () => !office.scene.person(entrant.id));
    expect(office.scene.person(entrant.id)).toBeUndefined();
  }
});

it('finishes a delayed arrival after wake, and only dismantles after both colleagues have left', () => {
  const office = new Atelier();
  const press = worker('binder');
  const a = worker('illustrator', 'paint'), b = worker('colorist', 'paint', { status: 'idle' });
  office.send(homes.slice(0, 1), [press]);
  office.send(homes.slice(0, 2), [press, a, b]);
  office.time += 18_000;
  office.scene.fastForward(office.time);
  expect(office.person(a.id)).toMatchObject({ alpha: 1, atSpot: office.person(a.id).homeSpot });
  const atelier = office.area('paint');
  expect(atelier).toMatchObject({ phase: 'ready', lightOn: true });
  office.send(homes.slice(0, 1), [press, { ...a, status: 'offline' }]);
  expect(office.person(a.id).mode).toBe('leave');
  office.advance(1.2);
  expect(office.person(b.id).leaving).toBe(false);
  office.advance(3.2);
  expect(office.person(b.id).leaving).toBe(true);
  expect(atelier.switchClaim).not.toBeNull();
  office.advance(100, () => !atelier.lightOn);
  office.advance(125, () => !office.scene.rooms.has('paint') && !office.scene.person(a.id) && !office.scene.person(b.id));
  expect(office.scene.person(a.id)).toBeUndefined();
  expect(office.scene.person(b.id)).toBeUndefined();
  expect(office.area('press').lightOn).toBe(true);
});

it('delivers a finished child task to its parent, with a briefing gesture on delegation', () => {
  const office = new Atelier();
  const lead = worker('lead', 'press', { activity: { id: 'old-brief', at: opened, kind: 'edit', icon: '#', text: 'Draw the exhibit' } });
  const assistant = worker('apprentice', 'press', { kind: 'sub', parentId: lead.id, title: 'Index the collection' });
  office.send(homes.slice(0, 1), [lead, assistant]);
  office.advance(.28);
  const delegate: Activity = { id: 'new-brief', at: office.time, kind: 'delegate', icon: '#', text: 'Assign cataloguing' };
  office.send(homes.slice(0, 1), [{ ...lead, activity: delegate }, assistant]);
  expect(office.person(lead.id).icon).toBe('chat');
  office.advance(3, () => office.person(lead.id).pose === 'talk');
  office.send(homes.slice(0, 1), [lead, { ...assistant, status: 'done' }]);
  const child = office.person(assistant.id);
  expect(child.mode).toBe('deliver');
  office.advance(50, () => child.bubbleText?.includes(assistant.title!) === true);
  expect(office.person(lead.id).icon).toMatch(/check|heart/);
  office.advance(80, () => !office.scene.person(assistant.id));
});

it('keeps restored idle workers at their desks and clears the nap mark when standing', () => {
  const office = new Atelier();
  const crew = Array.from({ length: 8 }, (_, i) => worker('idle-' + i, homes[i % 2].id, { status: 'idle' }));
  office.send(homes.slice(0, 2), crew);
  office.advance(3);
  for (const actor of office.scene.chars.values()) {
    expect(actor.atSpot).toBe(actor.homeSpot);
    expect(office.scene.spots.get(actor.homeSpot)?.kind).not.toBe('bench');
    expect(actor.speedK).toBeGreaterThanOrEqual(.92);
    expect(actor.speedK).toBeLessThanOrEqual(1.08);
    expect(Math.abs(actor.lane)).toBeLessThanOrEqual(4);
  }
  expect(new Set([...office.scene.chars.values()].map(actor => actor.speedK.toFixed(3))).size).toBeGreaterThan(1);
  expect(new Set([...office.scene.chars.values()].map(actor => actor.lane)).size).toBeGreaterThan(1);
  const rest = new Atelier();
  const nap = worker('nap', 'press', { status: 'idle', statusSince: opened - 1_100_000 });
  rest.send(homes.slice(0, 1), [nap]);
  const sleeper = rest.person(nap.id);
  rest.advance(50, () => sleeper.icon === 'zzz' && sleeper.pose === 'sleep');
  sleeper.queue.push({ t: 'exit' }, { t: 'act', pose: 'stand', ms: 3_000 });
  rest.advance(1.5);
  expect(sleeper.pose).toBe('stand');
  expect(sleeper.icon).toBeNull();
});

it('gives overflow artists distinct working space and moves one to a chair when it frees', () => {
  const office = new Atelier();
  const crew = Array.from({ length: 25 }, (_, i) => worker('at-atelier-' + i));
  office.send(homes.slice(0, 1), crew);
  office.advance(22);
  const roster = [...office.scene.chars.values()];
  const overflow = roster.filter(person => !person.homeSpot);
  expect(overflow.length).toBeGreaterThan(1);
  const occupants = overflow.map(person => {
    expect(person.pose).toBe('read');
    expect(person.held).toBe('laptop');
    expect(inRect(office.area('press').layout.rect, person.tx, person.ty)).toBe(true);
    expect(person.standTile).not.toBeNull();
    return [person.tx, person.ty].join(',');
  });
  expect(new Set(occupants).size).toBe(overflow.length);
  office.advance(10);
  expect(overflow.map(person => [person.tx, person.ty].join(','))).toEqual(occupants);
  const free = roster.find(home)!;
  office.send(homes.slice(0, 1), crew.filter(person => person.id !== free.id));
  office.advance(70, () => overflow.some(home));
});

it('reuses appearance across equivalent reports and recomposes only for a changed look, seed or customization', () => {
  const paint = vi.fn(officeArt.appearanceFromSeed);
  const office = new Atelier({ ...officeArt, appearanceFromSeed: paint });
  const base = worker('colour-painter', 'press', { seed: 82, parts: { hairStyle: 'bob' } });
  office.send(homes.slice(0, 1), [base]);
  const actor = office.person(base.id);
  const initial = actor.appearance;
  const count = paint.mock.calls.length;
  office.send(homes.slice(0, 1), [{ ...base, status: 'idle', parts: { hairStyle: 'bob' } }]);
  expect(paint).toHaveBeenCalledTimes(count);
  expect(actor.appearance).toBe(initial);
  office.send(homes.slice(0, 1), [{ ...base, look: 'f' }]);
  expect(actor.appearance.look).toBe('f');
  expect(paint).toHaveBeenCalledTimes(count + 1);
  office.send(homes.slice(0, 1), [{ ...base, parts: { hairStyle: 'buzz' } }]);
  expect(actor.appearance.hairStyle).toBe('buzz');
  office.send(homes.slice(0, 1), [{ ...base, parts: undefined, seed: 763 }]);
  expect(actor.appearance).toEqual(officeArt.appearanceFromSeed(763, { look: 'm' }));
  expect(paint).toHaveBeenCalledTimes(count + 3);
});

it('compacts sparse reports at a walking pace while retaining the former room until its occupant leaves', () => {
  const office = new Atelier();
  const stay = worker('sculptor'), remove = worker('paint-removal', 'paint'), move = worker('framer', 'frame');
  office.send([homes[2], homes[0], homes[1]], [stay, remove, move]);
  expect(homes.slice(0, 3).map(room => office.area(room.id).slot)).toEqual([0, 2, 3]);
  expect(office.scene.building.cols).toBe(CORE_COLS + 2);
  const actor = office.person(move.id), room = office.area(move.roomId), chair = actor.homeSpot!;
  office.send([homes[0], homes[2]], [stay, { ...remove, status: 'offline' }, move]);
  office.advance(130, () => !office.scene.rooms.has(remove.roomId));
  expect(room.slot).toBe(3);

  let maximum = 0, previous = point(actor);
  const observe = () => {
    const fresh = point(actor);
    if (actor.visible && !actor.inside && office.time >= actor.hiddenUntil) {
      maximum = Math.max(maximum, Math.hypot(fresh[0] - previous[0], fresh[1] - previous[1]));
    }
    previous = fresh;
  };
  office.advance(6, () => room.slot === 2, observe);
  const ghost = [...office.scene.rooms.values()].find(candidate => candidate.ghost)!;
  expect(ghost).toMatchObject({ slot: 3, listed: false, lightOn: true });
  expect(room).toMatchObject({ slot: 2, phase: 'building', lightOn: false });
  expect(actor.homeSpot).toBe(chair);
  expect(actor.atSpot).not.toBe(chair);
  expect(office.scene.spots.ownerOf(chair)).toBe(actor.id);
  expect(office.scene.spots.ownerOf(actor.atSpot!)).toBe('@move');

  office.advance(80, () => !office.scene.rooms.has(ghost.id) && home(actor), observe);
  expect(maximum).toBeGreaterThan(0);
  expect(maximum).toBeLessThan(12);
  expect(inRect(room.layout.rect, actor.tx, actor.ty)).toBe(true);
  expect(room).toMatchObject({ phase: 'ready', lightOn: true });
  office.advance(10, () => office.scene.building.cols === CORE_COLS + 2);
});

it('does not compact rooms already retiring, and reuses a low address for a new high-slot report', () => {
  const office = new Atelier();
  const keep = worker('keep'), retire = worker('retire', 'paint'), another = worker('skip', 'frame');
  office.send(homes.slice(0, 3), [keep, retire, another]);
  const old = office.area('frame');
  office.send(homes.slice(0, 1), [keep, { ...retire, status: 'offline' }, { ...another, status: 'offline' }]);
  const ghosts = new Set<string>();
  office.advance(200, () => office.scene.rooms.size === 1, () => {
    expect(old.slot).toBe(3);
    for (const room of office.scene.rooms.values()) if (room.ghost) ghosts.add(room.id);
  });
  expect(ghosts.size).toBe(0);
  office.send([homes[0], homes[4]], [keep, worker('arrival', 'stores')]);
  expect(office.area('stores')).toMatchObject({ slot: 2, phase: 'building' });
});

it('reclaims the dense set of addresses after successive office changes without teleporting its visible roster', () => {
  const office = new Atelier();
  const waves = [[0, 1, 2, 3], [0, 2, 3], [0, 2, 3, 5], [2, 3, 5], [1, 2, 4, 5], [1, 4, 5]];
  const keep = new WeakMap<Character, ReturnType<typeof point>>();
  let max = 0;
  const watch = () => {
    for (const actor of office.scene.chars.values()) {
      if (!actor.visible || actor.inside || office.time < actor.hiddenUntil) {
        keep.delete(actor);
        continue;
      }
      const current = point(actor), earlier = keep.get(actor);
      if (earlier) max = Math.max(max, Math.hypot(current[0] - earlier[0], current[1] - earlier[1]));
      keep.set(actor, current);
    }
  };
  for (const [phase, active] of waves.entries()) {
    office.send(active.map(i => homes[i]), homes.flatMap((room, i) => [
      worker('custodian-' + i, room.id, { status: active.includes(i) ? 'working' : 'offline' }),
      worker('helper-' + i, room.id, { status: active.includes(i) ? 'idle' : 'offline' }),
    ]));
    office.advance(11 + phase * .8, undefined, watch);
  }
  const last = waves.at(-1)!;
  const remaining = () => [...office.scene.rooms.values()];
  office.advance(350, () => remaining().length === last.length && remaining().every(room =>
    room.listed && !room.ghost && room.phase === 'ready' && room.slot <= last.length), watch);
  expect(remaining().map(room => room.slot).sort((a, b) => a - b)).toEqual([0, 2, 3]);
  expect(new Set(remaining().map(room => room.id))).toEqual(new Set(last.map(i => homes[i].id)));
  expect(max).toBeGreaterThan(1);
  expect(max).toBeLessThan(12);
  office.advance(30, () => office.scene.building.cols === CORE_COLS + 2);
});

it('does not strand the office after an unknown project and a missing parent are reported', () => {
  const office = new Atelier();
  office.send(homes.slice(0, 1), [worker('unknown-address', 'unknown'), worker('orphan', 'press', { kind: 'sub', parentId: 'not-listed' })]);
  office.advance(4.5);
  expect(office.scene.chars.size).toBe(2);
  office.send([], []);
  office.advance(18);
  const replacement = worker('next-exhibit');
  office.send(homes.slice(0, 1), [replacement]);
  office.advance(90, () => office.area('press')?.phase === 'ready' && home(office.person(replacement.id)));
  expect(office.area('press').lightOn).toBe(true);
});

function shell(id: string, startedAt: number, background = true): ShellJob {
  return { id, startedAt, background, label: 'Render the exhibit', kind: 'shell' };
}
function result(id: string, at: number, error = false): Activity {
  return { id, at, kind: 'run', icon: '#', text: 'Render finished', tool: SHELL_DONE_TOOL, error };
}

it('keeps early background waits seated and switches a slow foreground command from work to wait', () => {
  const office = new Atelier();
  const background = worker('plate-wait', 'press', { status: 'shell', shells: [shell('press', opened - 15_000)] });
  const origin = worker('proof-wait', 'press', { shells: [shell('proof', opened, false)] });
  office.send(homes.slice(0, 1), [background, origin]);
  office.person(background.id).nextOutingAt = 1;
  office.advance(4.5);
  expect(office.person(origin.id)).toMatchObject({ mode: 'work', pose: 'type' });
  office.advance(7.5);
  expect(office.person(origin.id)).toMatchObject({ mode: 'shell', pose: 'wait' });
  const waiting = office.person(background.id);
  expect(waiting).toMatchObject({ atSpot: waiting.homeSpot, shellStage: 'popcorn', pose: 'wait', held: 'popcorn', shellCount: 1 });
  office.send(homes.slice(0, 1), [background, { ...origin, shells: [] }]);
  office.advance(.6);
  expect(office.person(origin.id)).toMatchObject({ mode: 'work', pose: 'type' });
});

it('animates the oldest pending command and changes from lunchtime restlessness to a yawn and nap', () => {
  const office = new Atelier();
  const workerId = 'lino-carver';
  const send = (...age: number[]) => office.send(homes.slice(0, 1), [worker(workerId, 'press', {
    status: 'shell', shells: age.map((minutes, i) => shell('queue-' + i, office.time - minutes * 60_000)),
  })]);
  send(3.1, .2);
  const actor = office.person(workerId);
  office.advance(.18);
  expect(actor).toMatchObject({ shellCount: 2, shellStage: 'restless', held: 'none' });
  const facings = new Set<string>();
  office.advance(29, undefined, () => facings.add(actor.dir));
  expect(facings.size).toBe(4);
  office.advance(8, () => actor.dir === office.scene.spots.get(actor.homeSpot)?.dir);
  send(10.03);
  office.advance(.08);
  expect(actor.shellStage).toBe('cobweb');
  office.advance(38, () => actor.chatEmoji?.codePointAt(0) === 0x1f971 && actor.pose === 'sleep');
  send(26.5);
  office.advance(.08);
  expect(actor).toMatchObject({ shellStage: 'nap', pose: 'sleep' });
});

it('walks an idle artist back from a break for a newly reported background command', () => {
  const office = new Atelier();
  const artist = worker('book-artist', 'press', { status: 'idle' });
  office.send(homes.slice(0, 1), [artist]);
  const actor = office.person(artist.id);
  actor.nextOutingAt = 1;
  office.advance(80, () => actor.atSpot !== actor.homeSpot && actor.step?.t === 'go');
  office.send(homes.slice(0, 1), [{ ...artist, status: 'shell', shells: [shell('keep-drying', office.time - 800)] }]);
  const poses = new Set<string>();
  office.advance(65, () => home(actor) && actor.pose === 'wait', () => poses.add(actor.pose));
  expect(poses.has('run')).toBe(false);
  expect(actor).toMatchObject({ mode: 'shell', pose: 'wait', atSpot: actor.homeSpot });
});

it('ignores stored shell receipts, celebrates a fresh one once and signals another failure without confetti', () => {
  const office = new Atelier();
  const job = shell('layout', opened - 60_000), remaining = shell('print', opened - 30_000);
  const painter = worker('success', 'press', { status: 'shell', shells: [job], recent: [result('archived', opened - 1_000)] });
  const assistant = worker('failure', 'press', { status: 'shell', shells: [job, remaining] });
  office.send(homes.slice(0, 1), [painter, assistant]);
  office.advance(.52);
  expect(office.scene.effects).toHaveLength(0);
  const update = { ...painter, status: 'working' as const, shells: [], recent: [result('fresh', office.time - 20)],
    activity: { id: 'proof-read', tool: 'Read', at: office.time, kind: 'read' as const, text: 'Read the proof', icon: '#' } };
  const failed = { ...assistant, shells: [remaining], activity: result('paper-jam', office.time, true) };
  office.send(homes.slice(0, 1), [update, failed]);
  expect(office.person(painter.id).icon).toBe('star');
  expect(office.person(assistant.id).icon).toBe('storm');
  const confetti = () => office.scene.effects.filter(effect => effect.kind === 'confetti').map(effect => effect.charId);
  expect(confetti()).toEqual([painter.id]);
  office.send(homes.slice(0, 1), [update, failed]);
  expect(confetti()).toEqual([painter.id]);
  office.advance(3, () => office.person(painter.id).pose === 'stretch');
  office.advance(7, () => office.person(painter.id).pose === 'type' && office.person(assistant.id).pose === 'wait');
  expect(office.person(assistant.id)).toMatchObject({ shellCount: 1, mode: 'shell', icon: null });
});
