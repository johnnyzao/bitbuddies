import type { Dir } from '../../art/api';
import { TILE } from '../constants';
import { CAFE_ID, LOUNGE_ID, RESTROOM_ID } from '../layout/core';
import { PLANNING_ID, REVIEW_ID } from '../layout/meeting';
import type { PatioLayout } from '../layout/patios';
import type { SpotDef, SpotKind } from '../layout/types';
import { FREE, type WalkGrid } from '../path/grid';
import { facing } from '../sim/character';
import type { SpotRegistry } from '../sim/spots';
import type { GatherKind, Gathering } from './gathering';

export interface SeatPlan {
  seats: SpotDef[];
  pool: SpotDef[];
  patio?: PatioLayout;
}

type ReadSpots = Pick<SpotRegistry, 'ofKind' | 'findFreeGroup' | 'isFree' | 'ownerOf'>;
type Request = {
  spots: ReadSpots;
  actorId: string;
  count: number;
  random: () => number;
  occupied: ReadonlySet<GatherKind>;
  deliveryQueued: boolean;
  presenting: boolean;
};

const byColumn = (a: SpotDef, b: SpotDef) => a.tx - b.tx;
const randomItem = <T>(items: readonly T[], random: () => number): T | undefined =>
  items.length ? items[Math.floor(items.length * random())] : undefined;
const batch = (seats: SpotDef[], pool = seats): SeatPlan => ({ seats, pool });
const section = (pool: SpotDef[], count: number): SeatPlan | null => pool.length < count ? null : batch(pool.slice(0, count), pool);

function adjacent(spots: readonly SpotDef[]): readonly [SpotDef, SpotDef] | undefined {
  const index = spots.findIndex((spot, i) => spots[i + 1]?.tx === spot.tx + 1);
  return index < 0 ? undefined : [spots[index], spots[index + 1]];
}

function tableSeats(spots: readonly SpotDef[], free: (seat: SpotDef) => boolean, count: number, random: () => number): SeatPlan | null {
  const key = (tx: number, ty: number, dir: Dir) => tx + '/' + ty + '/' + dir;
  const cells = new Map<string, SpotDef>();
  const room = spots.filter(spot => spot.areaId === CAFE_ID);
  for (const seat of room) {
    const position = key(seat.tx, seat.ty, seat.dir);
    if (!cells.has(position)) cells.set(position, seat);
  }
  const couples: Array<readonly [SpotDef, SpotDef]> = [];
  for (const first of room) {
    const { tx, ty, dir } = first;
    if (dir !== 'down' && dir !== 'right') continue;
    const second = cells.get(dir === 'down' ? key(tx, ty + 3, 'up') : key(tx + 2, ty, 'left'));
    if (second && free(first) && free(second)) couples.push([first, second]);
  }
  if (count < 3) {
    const selected = randomItem(couples, random);
    return selected ? batch([...selected]) : null;
  }
  const columns = new Map<number, readonly [SpotDef, SpotDef]>();
  for (const pair of couples) if (pair[0].dir === 'down' && !columns.has(pair[0].tx)) columns.set(pair[0].tx, pair);
  const groups = couples.flatMap(pair => {
    const neighbour = columns.get(pair[0].tx + 1);
    return pair[0].dir === 'down' && neighbour ? [[...pair, ...neighbour]] : [];
  });
  const selected = randomItem(groups, random);
  return selected ? batch(selected.slice(0, count), selected) : null;
}

/** Match attendance needs against the amenities and the gathering-owned leases. */
export function allocateGatheringSeats(kind: GatherKind, request: Request): SeatPlan | null {
  const { spots, actorId, count, random, occupied, deliveryQueued, presenting } = request;
  const free = (spot: SpotDef) => spots.isFree(spot.id, actorId) && !spots.ownerOf(spot.id)?.startsWith('g:');
  const chairs = (kind: SpotKind, room?: string) => spots.ofKind(kind)
    .filter(spot => (room === undefined || spot.areaId === room) && free(spot));
  const spotGroup = (kind: SpotKind, draw?: () => number) => spots.findFreeGroup(kind, { rng: draw, filter: group => group.every(free) });

  if (kind === 'tv' || kind === 'videogame') {
    if (occupied.has('tv') || occupied.has('videogame')) return null;
    const sofa = chairs('sofa', LOUNGE_ID).sort(byColumn);
    const side = chairs('armchair', LOUNGE_ID);
    if (kind === 'tv') return section(sofa.concat(side), count);
    const players = adjacent(sofa);
    if (!players) return null;
    const audience = sofa.filter(spot => !players.includes(spot)).concat(side);
    return count - 2 > audience.length ? null : batch([...players, ...audience.slice(0, count - 2)], [...players, ...audience]);
  }
  if (kind === 'meeting' || kind === 'board') {
    if (occupied.has('meeting') || occupied.has('board')) return null;
    const available = chairs(kind === 'meeting' ? 'meeting_seat' : 'board_talk', PLANNING_ID);
    return available.length >= count ? batch(available.slice(0, count)) : null;
  }
  if (kind === 'review') {
    if (occupied.has('review') || (!presenting && deliveryQueued)) return null;
    const bench = chairs('bench', REVIEW_ID);
    if (!presenting) return bench.length >= count ? batch(bench.slice(0, count)) : null;
    const speaker = chairs('review_presenter')[0];
    const camera = chairs('review_closeup')[0];
    return speaker && bench[0] && camera ? batch([speaker, bench[0]], [speaker, bench[0], camera]) : null;
  }
  if (kind === 'talk' || kind === 'rps') {
    const seats = spotGroup('talk', random);
    return seats ? batch([...seats], [...seats]) : null;
  }

  switch (kind) {
    case 'arcade': {
      const pair = chairs('arcade').slice(0, 2);
      return pair.length === 2 && count <= 2 ? batch(pair, [...pair]) : null;
    }
    case 'pingpong': {
      const court = spotGroup('pingpong');
      if (!court) return null;
      const viewers = chairs('watch');
      return count > 2 + viewers.length ? null : section([...court, ...viewers], count);
    }
    case 'mirror': {
      const sinks = chairs('sink', RESTROOM_ID).sort(byColumn);
      if (count !== 1) {
        const pair = adjacent(sinks);
        return pair ? batch([...pair], []) : null;
      }
      const single = randomItem(sinks, random);
      return single ? batch([single], []) : null;
    }
    case 'kitchen': return tableSeats(spots.ofKind('cafe_seat'), free, count, random);
    case 'patio': return null;
  }
}

const viewingRows = [1.2, 0, 2, 2.5, 4];

export function placeStandingViewer(
  grid: WalkGrid, gathering: Gathering, spotById: (id: string) => SpotDef | undefined, occupied: ReadonlySet<number>,
): { x: number; y: number; dir: Dir } | null {
  const watching = new Set(occupied);
  const players = new Set<number>();
  let dx = 0;
  let dy = 0;
  let total = 0;
  for (const member of gathering.members) {
    if (member.left) continue;
    if (member.tile) watching.add(grid.index(member.tile.x, member.tile.y));
    const seat = member.role === 'player' && member.spot ? spotById(member.spot) : undefined;
    if (seat) {
      players.add(grid.index(seat.tx, seat.ty));
      dx += seat.tx;
      dy += seat.ty;
      total++;
    }
  }
  if (total === 0) return null;
  const focusX = dx / total;
  const focusY = dy / total;
  const left = Math.round(focusX) - 2;
  const top = Math.round(focusY) - 2;
  let place: { x: number; y: number } | null = null;
  let score = Infinity;
  for (const [row, cost] of viewingRows.entries()) {
    const y = top + row;
    for (let x = left; x < left + 6; x++) {
      const index = grid.index(x, y);
      if (grid.get(x, y) !== FREE || watching.has(index) || players.has(index)) continue;
      const grade = Math.abs(x + 0.5 - focusX) + cost + (players.has(grid.index(x, y + 1)) ? 3 : 0);
      if (grade < score) {
        score = grade;
        place = { x, y };
      }
    }
  }
  return place && { ...place, dir: facing(place.x * TILE, place.y * TILE, focusX * TILE, focusY * TILE) };
}
