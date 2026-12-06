import { expect, it, vi } from 'vitest';
import type { AgentInfo, OfficeSnapshot, RoomInfo } from '../../../../shared/types';
import { officeArt } from '../../art/office-art';
import { DEFAULT_WORLD_OPTIONS } from '../api';
import { PLANNING_ID, REVIEW_ID } from '../layout/meeting';
import { Sim } from '../sim/sim';
import { active, ownerTag, type GatherKind, type Gathering } from './gathering';
import { CALLED, REVIEW_TV } from './lines';
import { START_COINS, TASK_REWARD, TURN_REWARD } from './wallet';

const opened = Date.UTC(2028, 3, 5, 14, 30);
const homes: RoomInfo[] = ['Press', 'Bindery', 'Dispatch'].map((name, slot) => ({
  id: name.toLowerCase(), name, slot, path: '/test/printworks/' + name.toLowerCase(), seed: 39 + slot * 171, createdAt: opened,
}));
const agents = ['Ellery', 'Sage', 'Joss', 'Vic'].map((name, index): AgentInfo => ({
  id: name.toLowerCase(), name, roomId: homes[index % 2].id, role: 'Operator', kind: 'main', look: 'f', sessionId: name,
  status: 'idle', account: 'fixture', seed: 59 + 973 * index, recent: [], tasks: [], startedAt: opened, lastEventAt: opened,
  statusSince: opened, stats: { toolCalls: 0, tokensIn: 0, tokensOut: 0, subagents: 0 },
}));

class Printworks {
  now = opened;
  revision = 0;
  readonly scene: Sim;
  readonly staff: AgentInfo[];
  rooms: RoomInfo[];

  constructor(count: number, rooms = homes.slice(0, 2), patioSeed = 0) {
    this.scene = new Sim(officeArt, () => ({ ...DEFAULT_WORLD_OPTIONS, liveliness: 'lively' }), null, { patioSeed });
    this.rooms = rooms;
    this.staff = agents.slice(0, count).map(actor => ({ ...actor, roomId: rooms.some(home => home.id === actor.roomId) ? actor.roomId : rooms[0].id }));
    this.report();
  }

  report() {
    const frame: OfficeSnapshot = {
      rev: ++this.revision, serverTime: this.now, rooms: this.rooms, agents: this.staff, accounts: [],
      meta: { demo: false, startedAt: opened, sources: [], version: 'test-fixture' },
    };
    this.scene.applySnapshot(frame, this.now);
  }

  get social() { return this.scene.social; }

  actor(index: number) { return this.scene.person(this.staff[index].id)!; }

  status(index: number, patch: Partial<AgentInfo>) {
    this.staff[index] = { ...this.staff[index], statusSince: this.now, ...patch };
    this.report();
  }

  advance(seconds: number, until?: () => boolean) {
    for (let tick = 0; tick < seconds * 25 && !until?.(); tick++) {
      this.now += 40;
      this.scene.update(.04, this.now);
    }
    if (until) expect(until()).toBe(true);
  }

  stage(kind: GatherKind) {
    expect(this.social.force(kind, this.now, this.staff.map(actor => actor.id))).toHaveLength(this.staff.length);
    return [...this.social.gatherings].find(group => group.kind === kind)!;
  }

  spotIds(group: Gathering) { return this.scene.spots.reservedBy(ownerTag(group)); }
}

it('takes a single idle colleague outdoors automatically and lets new work reclaim their desk', () => {
  const office = new Printworks(1, homes.slice(0, 2));
  const actor = office.actor(0);
  const randomness = vi.spyOn(actor, 'rng').mockReturnValue(.996);
  actor.nextOutingAt = office.now;
  try {
    office.advance(35, () => actor.gathering?.phase === 'run');
    const outing = actor.gathering!;
    expect(outing.kind).toBe('patio');
    expect(outing.members).toHaveLength(1);
    expect(outing.patio).toBeDefined();
    const place = office.scene.spots.get(outing.members[0].spot)!;
    expect([actor.tx, actor.ty, actor.dir]).toEqual([place.tx, place.ty, place.dir]);
    expect(office.social.info(actor.id)?.doing).toBeTruthy();
    office.status(0, { status: 'working' });
    office.advance(50, () => actor.atSpot === actor.homeSpot);
    expect(actor.gathering).toBeNull();
    expect(office.spotIds(outing)).toHaveLength(0);
  } finally { randomness.mockRestore(); }
});

it('preserves an occupied chess patio while finding an address for a new project', () => {
  const chessSeed = Array.from({ length: 30 }, (_, seed) => seed + 1).find(seed =>
    new Printworks(2, homes.slice(0, 2), seed).scene.building.patios.some(area => area.kind === 'chess'))!;
  const office = new Printworks(2, homes.slice(0, 2), chessSeed);
  office.advance(.32);
  const location = office.scene.building.patios.find(area => area.kind === 'chess')!;
  expect(location).toBeDefined();
  expect(office.social.tryPatio(office.actor(0), office.now, location.slot)).toBe(true);
  const chess = office.actor(0).gathering!;
  expect(chess.members).toHaveLength(2);
  office.advance(45, () => chess.phase === 'run');
  expect(office.social.chessStartedAt(location.slot)).toBe(chess.startAt);
  office.rooms = homes.slice(0, 3);
  office.report();
  expect(chess.phase).toBe('run');
  expect(office.scene.rooms.get(homes[2].id)?.slot).not.toBe(location.slot);
  expect(office.scene.building.patios.some(area => area.id === location.id)).toBe(true);
  office.advance(70, () => office.scene.rooms.get(homes[2].id)?.slot === location.slot);
  expect(chess.phase).toBe('ended');
  expect(office.spotIds(chess)).toHaveLength(0);
  expect(office.social.chessStartedAt(location.slot)).toBeUndefined();
});

it('gathers idle colleagues without a forced meeting and clears all reservations on wake', () => {
  const office = new Printworks(2);
  office.advance(260, () => [...office.social.gatherings].some(group => group.phase === 'run' && active(group).length === 2));
  const group = [...office.social.gatherings].find(candidate => candidate.phase === 'run' && active(candidate).length === 2)!;
  expect(office.spotIds(group).length).toBeGreaterThan(0);
  for (const actor of office.staff) expect(office.scene.person(actor.id)?.gathering).toBe(group);
  const visitorCard = office.social.info(office.staff[0].id)!;
  expect(visitorCard.coins).toBe(START_COINS.main);
  expect(visitorCard.traits.length).toBeGreaterThanOrEqual(2);
  expect(visitorCard.doing).toContain(office.staff[1].name);
  expect(office.social.info('missing')).toBeNull();
  office.scene.fastForward(office.now + 900_000);
  expect(office.social.gatherings.size).toBe(0);
  expect(office.spotIds(group)).toHaveLength(0);
  for (const actor of office.scene.chars.values()) {
    expect(actor.gathering).toBeNull();
    expect(actor.atSpot).toBe(actor.homeSpot);
  }
});

it('leaves unaccompanied colleagues out of group outings and opens invitations after a sustained wait', () => {
  const office = new Printworks(2);
  office.status(1, { status: 'working' });
  office.advance(145);
  for (const group of office.social.gatherings) {
    expect(['mirror', 'patio']).toContain(group.kind);
    expect(group.members).toHaveLength(1);
  }

  const wait = new Printworks(2);
  const job = { id: 'preserve-press', label: 'Dry ink', background: true, kind: 'shell' as const, startedAt: wait.now };
  wait.status(0, { status: 'shell', shells: [job] });
  wait.scene.fastForward(wait.now + 1_000);
  const waiting = wait.actor(0);
  expect(waiting.mode).toBe('shell');
  expect(wait.social.canJoin(waiting, wait.now + 39_999)).toBe(false);
  expect(wait.social.canJoin(waiting, wait.now + 40_001)).toBe(true);
});

it.each([
  { kind: 'board', guests: 2, place: 'board_talk', seated: false },
  { kind: 'meeting', guests: 4, place: 'meeting_seat', seated: true },
] as const)('uses the dedicated Planning Room for $kind and frees it when finished', ({ kind, guests, place, seated }) => {
  const office = new Printworks(guests);
  office.advance(.36);
  const briefing = office.stage(kind);
  expect(new Set(office.spotIds(briefing)).size).toBe(guests);
  office.advance(55, () => briefing.phase === 'run');
  for (const attendee of briefing.members) {
    expect(office.scene.spots.get(attendee.spot)).toMatchObject({ areaId: PLANNING_ID, kind: place });
    expect(office.scene.person(attendee.id)?.seated).toBe(seated);
  }
  const speakers = new Set<string>();
  for (let frame = 0; frame < 60 && office.social.gatherings.has(briefing); frame++) {
    office.advance(.36);
    if (briefing.lastSpeaker) speakers.add(briefing.lastSpeaker);
  }
  expect(speakers.size).toBeGreaterThan(1);
  expect(briefing.phase).toBe('ended');
  expect(office.spotIds(briefing)).toHaveLength(0);
});

it('stops a two-person board discussion when a participant is called back to work', () => {
  const office = new Printworks(2);
  office.advance(.36);
  const board = office.stage('board');
  office.advance(60, () => board.phase === 'run');
  office.status(1, { status: 'working' });
  expect(office.actor(1).gathering).toBeNull();
  office.advance(8, () => board.phase === 'ended');
  expect(office.spotIds(board)).toHaveLength(0);
});

it('lets the other viewers finish when one person gets called away in the middle of TV', () => {
  const office = new Printworks(3);
  office.advance(.36);
  const tv = office.stage('tv');
  office.advance(60, () => tv.phase === 'run');
  office.status(1, { status: 'working' });
  expect(CALLED).toContain(office.actor(1).sayText);
  expect(tv.phase).toBe('run');
  expect(active(tv).map(member => member.id)).toEqual([office.actor(0).id, office.actor(2).id]);
  office.advance(45, () => office.actor(1).atSpot === office.actor(1).homeSpot);
  expect(office.actor(1).gathering).toBeNull();
});

it.each([[.12, 'dance'], [.88, 'wave']] as const)('plays one Review TV programme at draw %s and turns it off on departure', (draw, programme) => {
  const office = new Printworks(2);
  office.advance(.36);
  const review = office.stage('review');
  review.rng = vi.fn(() => draw);
  expect(office.social.reviewTvScreen()).toBeUndefined();
  office.advance(45, () => review.phase === 'run');
  expect(office.social.reviewTvScreen()).toEqual({ programme, startedAt: review.startAt });
  expect(office.social.reviewScreen()).toBeUndefined();
  expect(review.lastLine).toBe(REVIEW_TV.on);
  for (const attendee of review.members) expect(office.scene.spots.get(attendee.spot)?.areaId).toBe(REVIEW_ID);
  office.advance(7, () => review.step === 2);
  expect(REVIEW_TV[programme]).toContain(review.lastLine);
  expect(review.rng).toHaveBeenCalledOnce();
  office.advance(20, () => review.phase === 'final');
  expect(review.lastLine).toBe(REVIEW_TV.off);
  expect(office.social.reviewTvScreen()).toBeUndefined();
  office.advance(9, () => review.phase === 'ended');
  expect(office.spotIds(review)).toHaveLength(0);
});

it.each([1, 2])('materializes a %s-image delivery on the Review screen and returns its guest to the bench', imageCount => {
  const office = new Printworks(2);
  office.advance(.36);
  const id = 'local-exhibit-plan';
  office.social.setReviewDeliveries([{ id, agentId: office.actor(1).id, images: Array<string | null>(imageCount).fill(null) }], office.now);
  office.advance(75, () => office.social.reviewScreen()?.delivery.id === id);
  const showing = office.actor(1).gathering!;
  expect(showing.host).toBe(office.actor(1).id);
  expect(office.social.reviewTvScreen()).toBeUndefined();
  const guest = office.actor(0);
  const bench = guest.atSpot!;
  expect(office.scene.spots.get(bench)).toMatchObject({ kind: 'bench', areaId: REVIEW_ID });
  expect(guest.seated).toBe(true);
  office.advance(8, () => showing.step === 2);
  expect(office.social.reviewScreen()?.version).toBe(imageCount - 1);
  const closeup = office.scene.spots.ofKind('review_closeup')[0];
  office.advance(20, () => guest.tx === closeup.tx && guest.ty === closeup.ty && guest.step?.t === 'act');
  expect(guest.seated).toBe(false);
  expect(office.social.reviewScreen()?.version).toBe(0);
  office.advance(20, () => guest.atSpot === bench);
  expect(guest.seated).toBe(true);
  office.advance(25, () => showing.phase === 'ended');
  expect(office.spotIds(showing)).toHaveLength(0);
  expect(office.social.reviewScreen()).toBeUndefined();
});

it.each(['rps', 'pingpong'] as const)('books a completed %s result, publishes it and releases the playing area', kind => {
  const office = new Printworks(2);
  office.advance(.36);
  const game = office.stage(kind);
  const budget = office.staff.reduce((sum, actor) => sum + office.social.wallets.coins(actor.id), 0);
  if (kind === 'rps') expect(game.bet).toBeGreaterThan(0);
  office.advance(185, () => game.phase === 'ended');
  expect(office.spotIds(game)).toHaveLength(0);
  expect(office.staff.reduce((sum, actor) => sum + office.social.wallets.coins(actor.id), 0)).toBe(budget);
  const topic = kind === 'pingpong' ? /ping-pong \(5-\d\)/ : /rock-paper-scissors/;
  const event = office.social.events.find(record => topic.test(record.text) && !!record.place);
  expect(event).toBeDefined();
  expect(office.social.wallets.get(event!.agentId)?.wins).toBeGreaterThan(0);
  if (kind === 'pingpong') {
    expect(Math.max(...game.score)).toBe(5);
    expect(game.winner).toBe(event!.agentId);
  }
});

it('changes the visible award once when a work item and its enclosing turn finish together', () => {
  const office = new Printworks(1);
  const task = { id: 'illustrate', title: 'Draw cover', status: 'in_progress' as const };
  office.status(0, { status: 'working', tasks: [task],
    activity: { id: 'ink', text: 'Drawing', kind: 'edit', at: office.now, icon: '#' } });
  office.advance(.48);
  const actor = office.actor(0);
  expect(office.social.wallets.coins(actor.id)).toBe(START_COINS.main);
  office.status(0, { status: 'idle', tasks: [{ ...task, status: 'completed' }],
    activity: { id: 'ink-dry', text: 'Finished the cover', kind: 'done', at: office.now, icon: '#' } });
  office.report();
  const award = TASK_REWARD + TURN_REWARD;
  expect(office.social.wallets.coins(actor.id)).toBe(START_COINS.main + award);
  expect(office.social.floaters.filter(floater => floater.charId === actor.id).map(floater => floater.delta)).toEqual([award]);
});
