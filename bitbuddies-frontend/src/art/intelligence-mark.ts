// Approved Brain of Bits from the Intelligence Center. The toolbar and the
// tabletop terminal use the same 16 × 16 pixel grid.
export const BRAIN_BODY = [
  '................',
  '................',
  '................',
  '................',
  '..####...####...',
  '.######.######..',
  '##..###.###..##.',
  '###.#.#.#.#.###.',
  '##.##.#.#.##.##.',
  '#.###.#.#.###.#.',
  '###..##.##..###.',
  '.##.###.###.##..',
  '.###.##.##.###..',
  '..##..#.#..##...',
  '...####.####....',
  '.....#...#......',
];

export const BRAIN_RAYS = [
  { cells: [[3, 1], [4, 2]], bit: 'one', dx: -1, dy: -1 },
  { cells: [[7, 0], [7, 1]], bit: 'zero', dx: 0, dy: -1 },
  { cells: [[11, 1], [10, 2]], bit: 'one', dx: 1, dy: -1 },
] as const;
