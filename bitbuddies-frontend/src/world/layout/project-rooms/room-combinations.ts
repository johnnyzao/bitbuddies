import type { Piece, PieceKind, Plan, Rug } from './rooms';

export const collaborationOptions = [
  'Original', 'Long table', 'Staggered benches', 'Project display', 'Reading nook',
] as const;

export const supportOptions = [
  'Original', 'Long shelf', 'Archive drawers', 'Planters', 'Sample cabinet',
] as const;

const piece = (kind: PieceKind, x: number, y: number, w = 1, h = 1, detail = 0): Piece =>
  ({ kind, x, y, w, h, detail });

type Bay = { pieces: Piece[]; rugs: Rug[] };

// Coordinates in the two front bays run from the outer wall towards the aisle.
// The second arrangement exchanges the workshop table and the storage wall.
function wing(items: Piece[], right: boolean): Piece[] {
  return right ? items.map(item => ({ ...item, x: 16 - item.x - item.w })) : items;
}

function frontCollaboration(family: number, version: number, option: number): Bay {
  const right = version === 1;
  const workshop = family === 1;
  const table = workshop ? 'drafting' : 'review';
  const motif = workshop ? 'edge' : 'wave';
  const back = workshop ? 7 : 6;
  let items: Piece[];
  let rug: Rug;
  switch (option) {
    case 1:
      items = [piece(table, 1, back + 1, 5, 1, version), piece('lamp', 6, back)];
      rug = { x: 1.05, y: back + .6, w: 5.4, h: 2, motif };
      break;
    case 2:
      items = [piece('bench', 1, back, 3), piece('bench', 3, 10, 3),
        piece(workshop ? 'case' : 'plant', 6, back + 1)];
      rug = { x: 2.2, y: back + .7, w: 2.65, h: 9.9 - back, motif };
      break;
    case 3:
      items = [piece('glass', 2, back, 3), piece('case', 1, back + 2, 2),
        piece(workshop ? 'drafting' : 'review', 4, back + 2, 3, 1, version + 1)];
      rug = { x: 1.15, y: back + 1.5, w: 5.5, h: 2, motif };
      break;
    default:
      items = [piece('bookcase', 1, back, 2, 1, version), piece('lamp', 4, back + 1),
        piece('bench', 2, 10, 3)];
      rug = { x: 1.6, y: 8.3, w: 3.8, h: 2.45, motif };
      break;
  }
  if (right) rug.x = 16 - rug.x - rug.w;
  return { pieces: wing(items, right), rugs: [rug] };
}

function frontSupport(family: number, version: number, option: number): Piece[] {
  const workshop = family === 1;
  const right = version !== 1;
  let items: Piece[];
  switch (option) {
    case 1:
      items = [piece('bookcase', 1, 9, 4, 1, version), piece(workshop ? 'case' : 'plant', 6, 8)];
      break;
    case 2:
      items = [piece('cabinet', 2, 8, 4), piece('case', 1, 10, 2, 1, version)];
      break;
    case 3:
      items = [piece('planter', 2, 10, workshop ? 3 : 4, 1, version),
        piece('plant', 1, 8, 1, 1, 3), piece('lamp', 6, 9)];
      break;
    default:
      items = [piece('glass', 1, 8, 3), piece('case', 2, 9, 2), piece('lamp', 5, 9)];
      break;
  }
  return wing(items, right);
}

// The archive keeps both side aisles; its reference shelves live behind the
// consultation area. The glasshouse has a deeper central bay between its desks.
function centralCollaboration(family: number, version: number, option: number): Bay {
  const archive = family === 2;
  const left = [5, 4, 6][version];
  const back = archive ? 7 : 5;
  const front = archive ? 9 : 8;
  const width = version === 2 ? 4 : 5;
  let items: Piece[];
  let rug: Rug;
  switch (option) {
    case 1:
      items = [piece(archive ? 'review' : 'drafting', left, back + 1, width, 1, version),
        piece(archive ? 'lamp' : 'plant', left + width, back, 1, 1, 2)];
      rug = { x: left - .25, y: back + .45, w: width + .5, h: 2.3, motif: 'leaf' };
      break;
    case 2:
      items = [piece('bench', left, back, 3), piece('bench', left + 2, front, 3),
        piece(archive ? 'lamp' : 'planter', left, front, 1, 1, 3)];
      rug = { x: left + .55, y: back + .6, w: 3.3, h: front - back + .25, motif: 'edge' };
      break;
    case 3:
      items = [piece('glass', left, back, width), piece('case', left, front, 2),
        piece(archive ? 'review' : 'planter', left + 3, front, 3, 1, version + 1)];
      rug = { x: left - .15, y: front - .4, w: 5.9, h: 1.85, motif: 'leaf' };
      break;
    default:
      items = [piece(archive ? 'bookcase' : 'planter', left, back, 3, 1, version),
        piece('lamp', left + 4, back + 1), piece('bench', left + 1, front, 3)];
      rug = { x: left + .4, y: front - .45, w: 3.95, h: 1.85, motif: 'leaf' };
      break;
  }
  return { pieces: items, rugs: [rug] };
}

function archiveSupport(version: number, option: number): Piece[] {
  const left = [5, 4, 6][version];
  switch (option) {
    case 1:
      return [piece('bookcase', left, 4, 5, 1, version), piece('lamp', left + 5, 5)];
    case 2:
      return [piece('cabinet', left, 3, 4), piece('case', left + 2, 5, 3, 1, version)];
    case 3:
      return [piece('planter', left, 4, 3, 1, version), piece('plant', left + 4, 6, 1, 1, 2),
        piece('lamp', left - 1, 5)];
    default:
      return [piece('glass', left + 2, 4, 3), piece('case', left, 6, 2),
        piece('case', left + 3, 6, 2, 1, version)];
  }
}

function glasshouseSupport(version: number, option: number): Piece[] {
  const right = version === 1;
  let items: Piece[];
  switch (option) {
    case 1:
      items = [piece('bookcase', 1, 3, version === 2 ? 3 : 4, 1, version),
        piece('planter', 12, 10, 3, 1, 3)];
      break;
    case 2:
      items = [piece('cabinet', 1, 10, 4), piece('case', 12, 3, 2, 1, version)];
      break;
    case 3:
      items = [piece('planter', 1, 3, 3, 1, version), piece('plant', 14, 3, 1, 1, 3),
        piece('planter', 11, 10, 3, 1, version + 1)];
      break;
    default:
      items = [piece('glass', 11, 3, 4), piece('case', 12, 4, 2),
        piece('lamp', 2, 10), piece('case', 3, 10, 2, 1, version)];
      break;
  }
  return wing(items, right);
}

function originalZone(family: number, item: Piece): 'fixed' | 'collaboration' | 'support' {
  if (item.kind === 'deskRow' || item.kind === 'deskLeft' || item.kind === 'deskRight' || item.kind === 'workbench') return 'fixed';
  if (family === 0 && item.kind === 'plant' && item.y === 5) return 'fixed';
  if (family === 3) return ['planter', 'bench', 'glass'].includes(item.kind) ? 'collaboration' : 'support';
  if (family === 2 && item.kind === 'lamp') return 'collaboration';
  return ['review', 'drafting', 'bench'].includes(item.kind) ? 'collaboration' : 'support';
}

export function composeRoom(base: Plan, family: number, version: number, collaboration: number, support: number): Plan {
  if (collaboration === 0 && support === 0) return base;
  const pieces = base.pieces.filter(item => {
    const zone = originalZone(family, item);
    return zone === 'fixed' || (zone === 'collaboration' ? collaboration === 0 : support === 0);
  });
  let rugs = base.rugs;
  if (collaboration !== 0) {
    const bay = family < 2 ? frontCollaboration(family, version, collaboration)
      : centralCollaboration(family, version, collaboration);
    pieces.push(...bay.pieces);
    rugs = bay.rugs;
  }
  if (support !== 0) {
    const storage = family < 2 ? frontSupport(family, version, support)
      : family === 2 ? archiveSupport(version, support) : glasshouseSupport(version, support);
    pieces.push(...storage);
  }
  return { pieces, seats: base.seats, rugs };
}
