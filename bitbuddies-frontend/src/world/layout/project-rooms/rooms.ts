export const TILE = 16;
export const WIDTH = TILE * 16;
export const HEIGHT = TILE * 12;

export type Facing = 'up' | 'down' | 'left' | 'right';
export type Side = 'north' | 'south';
export type Point = { x: number; y: number };
export type Seat = Point & { facing: Facing };
export type PieceKind = 'deskRow' | 'deskLeft' | 'deskRight' | 'workbench' | 'review' | 'cabinet'
  | 'bookcase' | 'bench' | 'plant' | 'planter' | 'drafting' | 'lamp' | 'case' | 'glass';

type Theme = {
  wall: string; trim: string; dark: string; accent: string; textile: string;
  floor: [string, string, string, string]; wood: [string, string, string];
};

type Variant = { name: string; description: string };
export type Family = {
  name: string; short: string; description: string; materials: string[]; theme: Theme; variants: [Variant, Variant, Variant];
};

export const families: Family[] = [
  {
    name: 'Tide Room', short: 'Tides',
    description: 'A work gallery facing the windows, with blue tiles and a low table for reviewing projects.',
    materials: ['Pine floorboards', 'Blue tiles', 'Shutters'],
    theme: { wall: '#eadcc4', trim: '#daeced', dark: '#294c5b', accent: '#4e819c', textile: '#658a9e',
      floor: ['#c5a17a', '#cda981', '#c29c73', '#a88163'], wood: ['#e1ba86', '#b37d55', '#754e3d'] },
    variants: [
      { name: 'Long bench', description: 'The review table and bench sit on the left, with samples and storage on the right.' },
      { name: 'Chart table', description: 'The review area moves to the right, with a sideboard for charts and samples.' },
      { name: 'Lookout', description: 'Two staggered workbenches clear the right-hand window, with the review area on the left.' },
    ],
  },
  {
    name: 'Limewash Workshop', short: 'Workshop',
    description: 'Two staggered workbenches with wall-mounted tools and a model-making table.',
    materials: ['Terracotta tiles', 'Waxed pine', 'Dark iron'],
    theme: { wall: '#e6d6bc', trim: '#e0cfac', dark: '#574434', accent: '#aa6d43', textile: '#966349',
      floor: ['#ba846c', '#c38c71', '#b67e64', '#9d6857'], wood: ['#d7ad75', '#ac754b', '#694839'] },
    variants: [
      { name: 'Twin workbenches', description: 'The left workbench sits near the tool rack, with the model-making table farther back.' },
      { name: 'Assembly station', description: 'The right workbench moves closer to the tools. The assembly table fills the right corner.' },
      { name: 'Model making', description: 'Both workbenches move back to make room for a large table and two cabinets visible from the entrance.' },
    ],
  },
  {
    name: 'Cork Archive', short: 'Archive',
    description: 'Individual workstations line the walls, with reference shelves in the center and aisles on both sides.',
    materials: ['Herringbone parquet', 'Cork', 'Brass'],
    theme: { wall: '#decdb3', trim: '#bb9267', dark: '#443d31', accent: '#7d865d', textile: '#677454',
      floor: ['#ad8764', '#b5926c', '#a5805e', '#977653'], wood: ['#c9a077', '#936647', '#5b4335'] },
    variants: [
      { name: 'Central shelves', description: 'Two central shelves anchor the archive. A low display case keeps the entrance open.' },
      { name: 'Reading wing', description: 'Staggered shelves make room for a reading corner with a bench and lamp.' },
      { name: 'Map collection', description: 'Wide map drawers and a display case replace one of the central shelves.' },
    ],
  },
  {
    name: 'Courtyard Glasshouse', short: 'Glasshouse',
    description: 'A U-shaped layout wraps around pots and planters, with green frames and diffused courtyard light.',
    materials: ['Green ceramic tiles', 'Lioz', 'Fluted glass'],
    theme: { wall: '#e3e1cb', trim: '#c4d2b7', dark: '#3e5b4b', accent: '#67917a', textile: '#8ca089',
      floor: ['#9caf9b', '#a7bba4', '#94a995', '#829885'], wood: ['#d7c19a', '#a88d65', '#675a44'] },
    variants: [
      { name: 'Low planter', description: 'A long planter separates the two work areas, with access on either side.' },
      { name: 'Nursery', description: 'Two staggered planters create an extra aisle down the middle of the room.' },
      { name: 'Winter garden', description: 'The planter lines up with the window. A bench and glass partition define the nook.' },
    ],
  },
];

export type Piece = { kind: PieceKind; x: number; y: number; w: number; h: number; detail?: number };
export type Chair = Seat & { kind: 'chair' | 'stool' };
export type Rug = { x: number; y: number; w: number; h: number; motif: 'wave' | 'edge' | 'leaf' };
export type Plan = { pieces: Piece[]; seats: Seat[]; rugs: Rug[] };

// Keep space in the north face for the working Kanban board and both door jambs.
export const architecture = [
  { windows: [[12, 15], [85, 21], [150, 28], [214, 28]], board: 56 },
  { windows: [[151, 39]], board: 218 },
  { windows: [[156, 37]], board: 219 },
  { windows: [[15, 51], [153, 87]], board: 88 },
] as const;

export function planRoom(family: number, version: number): Plan {
  const pieces: Piece[] = [];
  const seats: Seat[] = [];
  const rugs: Rug[] = [];
  const put = (kind: PieceKind, x: number, y: number, w = 1, h = 1, detail?: number) => {
    pieces.push({ kind, x, y, w, h, detail });
  };
  const seat = (x: number, y: number, facing: Facing = 'up') => { seats.push({ x, y, facing }); };
  const rug = (x: number, y: number, w: number, h: number, motif: Rug['motif']) => { rugs.push({ x, y, w, h, motif }); };

  if (family === 0) {
    put('deskRow', 2, 3, 5, 1, 0);
    const rightY = version === 2 ? 5 : 3;
    put('deskRow', 9, rightY, 5, 1, 1);
    for (const x of [2, 4, 6]) seat(x, 4);
    for (const x of [9, 11, 13]) seat(x, rightY + 1);
    const left = version !== 1;
    const tableX = left ? 2 : 10;
    rug(tableX - .25, 6.72, 4.5, 3.4, 'wave');
    put('review', tableX, 7, 4, 1, version);
    put('bench', tableX, 9, 4);
    put('cabinet', left ? 11 : 2, 8, 3, 1, version);
    put(version === 2 ? 'lamp' : 'plant', left ? 14 : 1, 10, 1, 1, version);
    put('plant', 1, 5, 1, 1, 2);
  } else if (family === 1) {
    const leftY = version === 1 ? 6 : version === 2 ? 3 : 4;
    const rightY = version === 0 ? 6 : 3;
    put('workbench', 2, leftY, 5, 1, version);
    put('workbench', 9, rightY, 5, 1, version + 1);
    for (const x of [2, 4, 6]) seat(x, leftY + 1);
    for (const x of [9, 11, 13]) seat(x, rightY + 1);
    const projectX = version === 1 ? 10 : 2;
    rug(projectX - .25, 8.1, 4.5, 1.8, 'edge');
    put('drafting', projectX, 8, 4, 1, version);
    put('cabinet', version === 1 ? 1 : 12, 9, 3, 1, version);
    put('case', 14, 3, 1, 1, version);
    if (version === 2) put('case', 1, 6, 1, 1, 2);
    put('lamp', 1, 10);
  } else if (family === 2) {
    for (const y of [3, 6, 9]) {
      put('deskLeft', 1, y, 2, 1, y);
      put('deskRight', 13, y, 2, 1, y + 1);
      seat(3, y, 'left');
      seat(12, y, 'right');
    }
    rug(4.65, 3.3, 6.7, 6.65, 'leaf');
    put('bookcase', version === 1 ? 5 : 6, 4, 4, 1, version);
    put(version === 2 ? 'cabinet' : 'bookcase', version === 1 ? 7 : 6, 6, 4, 1, version + 1);
    put(version === 1 ? 'bench' : 'review', version === 1 ? 6 : 7, 8, 3, 1, 3 + version);
    put('lamp', 5, 8);
    put('plant', 11, 10, 1, 1, 3);
  } else {
    put('deskRow', 6, 3, 4, 1, version);
    seat(6, 4);
    seat(9, 4);
    for (const y of [5, 8]) {
      put('deskLeft', 1, y, 2, 1, y);
      put('deskRight', 13, y, 2, 1, y + 1);
      seat(3, y, 'left');
      seat(12, y, 'right');
    }
    if (version === 0) {
      put('planter', 6, 6, 4, 2, 0);
    } else if (version === 1) {
      put('planter', 5, 6, 3, 1, 1);
      put('planter', 9, 8, 3, 1, 2);
    } else {
      put('planter', 7, 5, 3, 1, 2);
      put('bench', 6, 7, 3, 1, 1);
      put('glass', 10, 7, 2);
    }
    put('plant', 2, 3, 1, 1, 0);
    put('plant', 13, 3, 1, 1, 3);
    put('lamp', 14, 10);
  }
  return { pieces, seats, rugs };
}


// Approved floor plan for the BitBuddies project rooms.
