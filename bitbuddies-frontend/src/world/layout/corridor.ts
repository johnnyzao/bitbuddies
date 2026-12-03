import { COL_W, CORE_COLS, CORRIDOR_H, CORRIDOR_Y } from '../constants';
import { AreaBuilder } from './builder';
import type { AreaLayout } from './types';

export const CORRIDOR_ID = 'core:corredor';

const TALL = ['ficus', 'palm', 'monstera', 'bonsai'] as const;
const SMALL = ['fern', 'succulent', 'flower'] as const;
const RUNNERS = ['#8b9bb0', '#8597ab', '#909fb3'] as const;

type Bay = 'entry' | 'reception' | 'fountain' | 'waiting';
type BayPlan = (room: AreaBuilder, x: number, project: number) => void;

function placeBench(room: AreaBuilder, left: number): void {
  const fixture = room.furn('bench', left, 0);
  const seat = { noFurniture: true, furnitureId: fixture };
  room.seat('bench', 'bench', left, 0, 'down', undefined, seat);
  room.seat('bench', 'bench', left + 1, 0, 'down', undefined, seat);
}

const plans: Record<Bay, BayPlan> = {
  entry(room, x) {
    room.furn('plant_tall', x + 2, 4, 'palm');
    room.furn('plant_small', x + 13, 4, 'flower');
  },
  reception(room, x) {
    placeBench(room, x + 2);
    room.furn('plant_tall', x + 13, 0, 'monstera');
  },
  fountain(room, x, project) {
    room.furn('water_cooler', x + 3, 0);
    room.spot('water', x + 3, 1, 'up', { dy: -3 });
    room.furn('plant_small', x + 4, 0, project < 0 ? 'fern' : SMALL[project % SMALL.length]);
  },
  waiting(room, x, project) {
    placeBench(room, x + 11);
    room.furn('plant_tall', x + 13, 0, TALL[project % TALL.length]);
    room.furn('plant_small', x + 12, 4, SMALL[(project + 1) % SMALL.length]);
  },
};

const coreBays: ReadonlyArray<Bay> = ['entry', 'reception', 'fountain'];
const projectBays: ReadonlyArray<Bay> = ['fountain', 'waiting'];
const talkAnchors = [
  { x: 5, direction: 'right', dx: -1 },
  { x: 6, direction: 'left', dx: 1 },
] as const;

export function layoutCorridor(cols: number): AreaLayout {
  const width = cols * COL_W;
  const room = new AreaBuilder(CORRIDOR_ID, 'corridor', { x: 0, y: CORRIDOR_Y, w: width, h: CORRIDOR_H });
  room.floor('concrete', 0, 0, width, CORRIDOR_H, 501).walk(1, 0, width - 2, CORRIDOR_H);
  const glassColumns = [0, width - 1];
  for (let row = 0; row < CORRIDOR_H; ++row) {
    const variant = row > 0 && row < CORRIDOR_H - 1 ? 'v' : 'end';
    for (const x of glassColumns) room.furn('glass_partition', x, row, variant, { order: .1 });
  }
  for (let column = 0; column < cols; ++column) {
    const x = column * COL_W, project = column - CORE_COLS;
    const plan = coreBays[column] ?? projectBays[project % projectBays.length];
    plans[plan](room, x, project);
    if (column % 2 && column + 1 < cols) room.furn('plant_tall', x + 15, 4, TALL[(column + 1) % TALL.length]);
    room.rug(x + 2, 1.95, COL_W - 4, 1.1, RUNNERS[column % RUNNERS.length], 502 + column);
    const group = 'talk:corredor:' + column;
    for (const anchor of talkAnchors) {
      room.spot('talk', x + anchor.x, 2, anchor.direction, { group, dx: anchor.dx });
    }
  }
  return room.build();
}
