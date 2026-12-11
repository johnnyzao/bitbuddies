import { INTELLIGENCE_CUBE_PHASES } from './intelligence-cube';

type Mount = 'floor' | 'wall';
type Placement = 'solid' | 'seat' | 'wall';

export interface FurnitureDef {
  mount: Mount;
  footprint: { w: number; h: number };
  blocks: boolean;
  seat?: boolean;
  variants?: readonly string[];
  states?: number;
  variantStates?: Readonly<Record<string, number>>;
}

type Finish = Pick<FurnitureDef, 'variants' | 'states' | 'variantStates'>;

function fixture(placement: Placement, w = 1, h = 1, finish?: Finish): FurnitureDef {
  const isWall = placement === 'wall';
  return {
    mount: isWall ? 'wall' : 'floor',
    footprint: { w, h: isWall ? 0 : h },
    blocks: placement === 'solid',
    ...(placement === 'seat' ? { seat: true } : {}),
    ...finish,
  };
}

const solid = (w?: number, h?: number, finish?: Finish) => fixture('solid', w, h, finish);
const seating = (w?: number, finish?: Finish) => fixture('seat', w, 1, finish);
const hanging = (w?: number, finish?: Finish) => fixture('wall', w, 0, finish);

function finishes(...variants: string[]): Finish {
  return { variants };
}

const worktops = finishes('wood', 'white', 'dark');
const upholstery = finishes('black', 'blue', 'red', 'green', 'gray');
const rotations = finishes('up', 'down', 'left', 'right');

// Grid sizes describe the room editor's tiles, not the sprite's pixel bounds.
// The first finish is the fallback when a saved room asks for an unknown finish.
const fixtures = {
  // Architecture and room boundaries
  door_frame: hanging(2),
  elevator: hanging(2, { states: 5 }),
  glass_partition: solid(1, 1, finishes('h', 'v', 'end')),
  light_switch: hanging(1, finishes('on', 'off')),
  sign: hanging(3),
  window: hanging(2),

  // Desk islands, storage and meeting rooms
  binder_shelf: solid(),
  bookshelf: solid(2),
  charging_station: solid(2),
  desk: solid(2, 1, worktops),
  desk_back: solid(2, 1, worktops),
  filing_cabinet: solid(),
  meeting_table: solid(3, 2, {
    ...finishes('standard', 'oak', 'intelligence', 'planning'),
    variantStates: { intelligence: INTELLIGENCE_CUBE_PHASES * 2 },
  }),
  office_chair: seating(1, upholstery),
  office_chair_front: seating(1, upholstery),
  printer: solid(),
  stool: seating(),
  trash_bin: solid(),
  whiteboard: hanging(3, finishes('standard', 'meeting', 'projection')),

  // Service counters and drinks
  cafe_chair: seating(1, rotations),
  cafe_table: solid(),
  coffee_machine: solid(1, 1, { states: 2 }),
  counter: solid(1, 1, finishes('plain', 'drawers')),
  counter_sink: solid(),
  fridge: solid(),
  microwave: solid(),
  vending_machine: solid(),
  water_cooler: solid(),

  // Shared and quiet rooms
  arcade: solid(),
  armchair: seating(1, rotations),
  beanbag: seating(1, finishes('red', 'blue', 'yellow', 'green')),
  bench: seating(2),
  coffee_table: solid(2),
  mirror: hanging(),
  pingpong_table: solid(3, 2),
  reception_desk: solid(3),
  sink: solid(),
  sofa: seating(3, finishes('down', 'up')),
  toilet_stall: solid(2, 2, { states: 2 }),
  tv: hanging(2),

  // Finishing touches
  clock: hanging(),
  floor_lamp: solid(),
  painting: hanging(2),
  plant_small: solid(1, 1, finishes('fern', 'succulent', 'flower')),
  plant_tall: solid(1, 1, finishes('palm', 'ficus', 'monstera', 'bonsai')),
  poster: hanging(1, finishes('code', 'coffee', 'rocket', 'cat', 'bug', 'ship_it')),
  shelf_wall: hanging(2),
};

export type FurnitureKind = keyof typeof fixtures;
export const FURNITURE: Readonly<Record<FurnitureKind, FurnitureDef>> = fixtures;
