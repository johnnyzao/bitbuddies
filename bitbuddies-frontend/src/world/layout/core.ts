import type { WallStyle } from '../../art/api';
import { COL_W, NORTH_Y, ROOM_H, SOUTH_Y, TILE } from '../constants';
import { SEATED_SORT_BIAS } from './builder';
import { placeCommon, type CommonFixture, type CommonPlan } from './common-plan';
import { RECEPTION_DOOR_CENTERS, RECEPTION_DOOR_HALF_WIDTH, RECEPTION_DOOR_SILL, RECEPTION_DOOR_TILES } from './geometry';
import type { AreaLayout } from './types';

export const RECEPTION_ID = 'core:recepcao';
export const RESTROOM_ID = 'core:banheiros';
export const CAFE_ID = 'core:copa';
export const LOUNGE_ID = 'core:lounge';

// Finishes for the adapted building: lime plaster, glazed tile, pine and lioz.
export const CORE_WALLS = {
  reception: { base: '#f2fbff', trim: '#687eaa', pattern: 'tiles' },
  restroom: { base: '#cfdee5', trim: '#57929c', pattern: 'tiles' },
  cafe: { base: '#ede2ca', trim: '#8b6550', pattern: 'wood_panel' },
  cafeSplash: { base: '#c4e3df', trim: '#56817e', pattern: 'tiles' },
  lounge: { base: '#e5ecee', trim: '#687eaa', pattern: 'stripes' },
  glass: { base: '#ccf0ef', trim: '#6a95a2', pattern: 'glass' },
} as const satisfies Record<string, WallStyle>;

const floorBounds = (col: number, y: number) => ({ x: col * COL_W, y, w: COL_W, h: ROOM_H });
const openCorridor = [1, 2, COL_W - 2, ROOM_H - 2] as const;
const enclosedFloor = [1, 2, COL_W - 2, ROOM_H - 3] as const;
const partition = (cells: readonly number[]): CommonFixture[] =>
  cells.map(x => ['fixture', 'glass_partition', [x, ROOM_H - 1], .15, 'h']);

function banquette(first: number, length: number, y: number, alias: string, sofa = false): CommonFixture[] {
  const shape = sofa ? 'sofa' : 'bench';
  const face = sofa ? 'up' : 'down';
  return Array.from({ length }, (_, i) => ['seat', shape, shape, [first + i, y], face, sofa ? face : undefined, { shared: alias }]);
}

function conversation(x: number, y: number, group: string): CommonFixture[] {
  return [
    ['approach', 'talk', [x, y], 'right', { group, dx: -1 }],
    ['approach', 'talk', [x + 1, y], 'left', { group, dx: 1 }],
  ];
}

const reception: CommonPlan = {
  id: RECEPTION_ID, kind: 'reception', bounds: floorBounds(0, NORTH_Y), finish: CORE_WALLS.reception,
  floor: ['marble', 101],
  rugs: [
    [[1.5, 2.2, 6.5, 2.6], '#487788', 102],
    [[8.6, 6.4, 5.2, 3.2], '#a77555', 103],
  ],
  front: [{ x: .5, width: 15, gaps: RECEPTION_DOOR_CENTERS.map(cx => [cx - RECEPTION_DOOR_HALF_WIDTH, 2 * RECEPTION_DOOR_HALF_WIDTH]) }],
  access: [...RECEPTION_DOOR_TILES.map(x => [x, 0, 1, 2] as const), openCorridor],
  fixtures: [
    ...RECEPTION_DOOR_CENTERS.flatMap((center, i): CommonFixture[] => [
      ['mount', 'elevator', center, .2 + i * .1, undefined, RECEPTION_DOOR_SILL],
      ['approach', 'elevator', [RECEPTION_DOOR_TILES[i], 2], 'up', { group: 'elevator:' + i }, { feet: { x: center, y: 2, yNudge: 2 } }],
    ]),
    ['mount', 'sign', 11, .9],
    ['mount', 'clock', 8.15, .7],
    ['mount', 'painting', 14.25, .6],
    ['fixture', 'plant_tall', [1, 2], .2, 'monstera'],
    ['fixture', 'plant_tall', [14, 4], .21, 'ficus'],
    ['fixture', 'reception_desk', [9, 5], .4],
    ['fixture', 'plant_small', [12, 5], .45, 'flower'],
    ['fixture', 'filing_cabinet', [8, 5], .42],
    ['seat', 'armchair', 'armchair', [9, 8], 'right', 'right', { order: .6 }],
    ['fixture', 'coffee_table', [10, 8], .58],
    ['seat', 'armchair', 'armchair', [12, 8], 'left', 'left', { order: .61 }],
    ['fixture', 'plant_tall', [14, 9], .22, 'palm'],
    ['fixture', 'bench', [2, 7], .5, undefined, { id: 'waiting seats' }],
    ...banquette(2, 2, 7, 'waiting seats'),
    ['fixture', 'plant_small', [4, 7], .52, 'fern'],
    ['fixture', 'water_cooler', [1, 7], .53],
    ['approach', 'water', [1, 8], 'up', { dy: -3 }],
    ...partition([1, 2, 3, 12, 13, 14]),
    ...conversation(6, 9, 'talk:recepcao'),
  ],
};

const restroom: CommonPlan = {
  id: RESTROOM_ID, kind: 'restroom', bounds: floorBounds(0, SOUTH_Y), finish: CORE_WALLS.restroom,
  floor: ['tile_white', 201],
  rugs: [
    [[2, 3.15, 3, .85], '#517e8b', 202],
    [[2.5, 9.9, 3, .9], '#78a7a5', 203],
  ],
  front: [{ x: .5, width: 15, gaps: [[7, 2]] }],
  behind: true,
  door: [7, 0, 2, 2],
  access: [enclosedFloor, [7, 0, 2, 2]],
  fixtures: [
    ['mount', 'door_frame', 8, .05],
    ...[2, 3, 4].flatMap((x): CommonFixture[] => [
      ['mount', 'mirror', x + .5, .3],
      ['fixture', 'sink', [x, 2], .35],
      ['approach', 'sink', [x, 3], 'up', { dy: -3 }],
    ]),
    ['fixture', 'trash_bin', [5, 2], .4],
    ['fixture', 'plant_small', [1, 2], .2, 'fern'],
    ['mount', 'clock', 6, .5],
    ...[9, 11, 13].flatMap((x, i): CommonFixture[] => [
      ['fixture', 'toilet_stall', [x, 2], .3 + i * .05, undefined, { id: 'stall-' + x }],
      ['approach', 'stall', [x, 4], 'up', {}, { fixture: 'stall-' + x, feet: { x: x + 1, y: 4, yNudge: -3, sort: { tile: 4, nudge: -.5 } } }],
    ]),
    ['mount', 'poster', 1.5, .5, 'cat'],
    ['fixture', 'plant_small', [14, 6], .2, 'succulent'],
    ['fixture', 'plant_tall', [1, 10], .21, 'ficus'],
    ['fixture', 'plant_tall', [14, 10], .22, 'monstera'],
    ['fixture', 'bench', [3, 9], .5, undefined, { id: 'rear bench' }],
    ...banquette(3, 2, 9, 'rear bench'),
    ['fixture', 'trash_bin', [9, 10], .6],
    ['fixture', 'plant_small', [1, 6], .24, 'flower'],
    ['fixture', 'plant_small', [12, 10], .25, 'fern'],
  ],
};

function cafeChair(x: number, y: number, face: 'right' | 'left' | 'up' | 'down', order: number): CommonFixture {
  return ['seat', 'cafe_seat', 'cafe_chair', [x, y], face, face, { order }];
}

const kitchen: CommonPlan = {
  id: CAFE_ID, kind: 'cafe', bounds: floorBounds(1, NORTH_Y), finish: CORE_WALLS.cafe,
  floor: ['tile_check', 301],
  rugs: [[[2.6, 4.15, 8.8, 3.7], '#8c6853', 302]],
  front: [{ x: .5, width: 9, finish: CORE_WALLS.cafeSplash }, { x: 9.5, width: 6 }],
  access: [openCorridor],
  fixtures: [
    ['fixture', 'fridge', [1, 2], .2],
    ['approach', 'fridge', [1, 3], 'up', { dy: -3 }],
    ['fixture', 'counter', [2, 2], .22, 'drawers'],
    ['fixture', 'counter_sink', [3, 2], .24],
    ['approach', 'sink', [3, 3], 'up', { dy: -3 }],
    ['fixture', 'counter', [4, 2], .26, 'plain'],
    ...[5, 6].flatMap((x): CommonFixture[] => [
      ['fixture', 'coffee_machine', [x, 2], .28, undefined, { id: 'coffee-' + x }],
      ['approach', 'coffee', [x, 3], 'up', { dy: -3 }, { fixture: 'coffee-' + x }],
    ]),
    ['fixture', 'microwave', [7, 2], .3],
    ['fixture', 'counter', [8, 2], .32, 'drawers'],
    ['mount', 'shelf_wall', 3, .4],
    ['mount', 'poster', 5.5, .45, 'coffee'],
    ['mount', 'clock', 7.5, .6],
    ['fixture', 'vending_machine', [9, 2], .34, undefined, { id: 'snacks' }],
    ['approach', 'snack', [9, 3], 'up', { dy: -3 }, { fixture: 'snacks' }],
    ['fixture', 'water_cooler', [10, 2], .36],
    ['approach', 'water', [10, 3], 'up', { dy: -3 }],
    ['mount', 'window', 12, .4],
    ['mount', 'window', 14.25, .45],
    ['approach', 'window', [11, 2], 'up', { dx: 8, dy: 1 }],
    ['approach', 'window', [13, 2], 'up', { dx: 12, dy: 1 }],
    ['fixture', 'meeting_table', [4, 5], .5],
    ['fixture', 'meeting_table', [7, 5], .51],
    ...Array.from({ length: 6 }, (_, i) => [cafeChair(4 + i, 4, 'down', .55 + i * .01), cafeChair(4 + i, 7, 'up', .62 + i * .01)]).flat(),
    ['fixture', 'plant_small', [3, 5], .52, 'flower'],
    ...[5, 8].flatMap((y, i): CommonFixture[] => [
      ['fixture', 'cafe_table', [12, y], .7 + i * .03],
      cafeChair(11, y, 'right', .72 + i * .03),
      cafeChair(13, y, 'left', .73 + i * .03),
    ]),
    ['fixture', 'plant_tall', [1, 10], .2, 'monstera'],
    ['fixture', 'plant_tall', [14, 10], .21, 'ficus'],
    ['fixture', 'trash_bin', [1, 6], .6],
    ...partition([1, 2, 3, 4, 5, 10, 11, 12, 13, 14]),
    ...conversation(7, 9, 'talk:copa'),
  ],
};

const lounge: CommonPlan = {
  id: LOUNGE_ID, kind: 'lounge', bounds: floorBounds(1, SOUTH_Y), finish: CORE_WALLS.lounge,
  floor: ['wood', 401],
  rugs: [
    [[1.5, 3.2, 7, 5.2], '#43746a', 402],
    [[9.2, 4.6, 5.6, 4.4], '#bcaa87', 403],
  ],
  front: [{ x: .5, width: 6.5 }, { x: 10, width: 5.5, finish: CORE_WALLS.glass }],
  behind: true,
  door: [7, 0, 3, 2],
  access: [enclosedFloor, [7, 0, 3, 2]],
  blocked: [[5, 4, 1, 1]],
  fixtures: [
    ['mount', 'tv', 4.5, .4],
    ['mount', 'painting', 1.75, .5],
    ['fixture', 'sofa', [3, 6], .5, 'up', { id: 'television sofa' }],
    ...banquette(3, 3, 6, 'television sofa', true),
    ['fixture', 'coffee_table', [3, 4], .45, undefined, { dx: TILE / 2 }],
    ['seat', 'armchair', 'armchair', [2, 4], 'right', 'right', { order: .55 }],
    ['seat', 'armchair', 'armchair', [6, 4], 'left', 'left', { order: .56 }],
    ['fixture', 'pingpong_table', [10, 6], .4],
    ...([[9, 10, -8, 'right'], [13, 13, 8, 'left']] as const).map(([tile, center, nudge, face]): CommonFixture => [
      'approach', 'pingpong', [tile, 7], face, { group: 'pingpong' },
      { feet: { x: center, y: 7, xNudge: nudge, yNudge: 5, sort: { tile: 8, nudge: SEATED_SORT_BIAS } } },
    ]),
    ...[13, 14].flatMap((x): CommonFixture[] => [
      ['fixture', 'arcade', [x, 2], .3],
      ['approach', 'arcade', [x, 3], 'up', { dy: -3 }],
    ]),
    ['fixture', 'bookshelf', [10, 2], .3],
    ['approach', 'shelf', [10, 3], 'up', { dx: 8, dy: -2 }],
    ['fixture', 'binder_shelf', [12, 2], .31],
    ['fixture', 'plant_small', [1, 2], .2, 'fern'],
    ['fixture', 'plant_tall', [6, 2], .21, 'palm'],
    ['fixture', 'printer', [1, 10], .3],
    ['fixture', 'floor_lamp', [1, 7], .32],
    ['fixture', 'plant_tall', [14, 10], .22, 'monstera'],
    ...['red', 'blue', 'yellow'].map((color, i): CommonFixture => ['seat', 'beanbag', 'beanbag', [6 + i * 2, 9], 'down', color, { order: .6 + i * .02 }]),
    ...conversation(11, 9, 'talk:lounge'),
    ['approach', 'watch', [10, 5], 'down', { group: 'watch:pingpong', dx: 2 }],
    ['approach', 'watch', [12, 5], 'down', { group: 'watch:pingpong', dx: -2 }],
  ],
};

export const layoutReception = (): AreaLayout => placeCommon(reception);
export const layoutRestroom = (): AreaLayout => placeCommon(restroom);
export const layoutCafe = (): AreaLayout => placeCommon(kitchen);
export const layoutLounge = (): AreaLayout => placeCommon(lounge);
