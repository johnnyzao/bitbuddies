// Each phase replaces only the lines that move on the grid of the drawing at rest.
const durations = [1250, 200, 250, 330, 570];
const sequences = {
  // The screen lights up with the desk and holder in the same position.
  escritorio: [
    { 3: '..##..##..##..' },
    { 2: '..##...#..##..', 3: '..##..###.##..', 4: '..##...#..##..' },
    { 3: '..##...##.##..' },
    {},
  ],
  // The crest blinks inside the shell.
  agentes: [
    { 5: '##.........#' },
    { 5: '##.........#', 6: '##.##..##..#' },
    { 5: '##.........#' },
    {},
  ],
  // The new event grows with the first marker of chronology.
  atividade: [
    { 3: '.##.##.##.......', 4: '.#.#.#.##.......' },
    { 3: '.##.##.####.....', 4: '.#.#.#.####.....' },
    {},
    {},
  ],
  // The cursor advances and the line rises a pixel over the fixed fold of the paper.
  terminal: [
    { 9: '...#.##...##..#.' },
    { 4: '...#.##.......#.', 5: '...#..##......#.', 6: '...#...##.....#.', 7: '...#..##......#.', 8: '...#.##...##..#.', 9: '...#..........#.' },
    { 9: '...#.##.......#.' },
    {},
  ],
  // The arrows advance a pixel and the center gives a signal of alignment.
  centrar: [
    { 2: '...#......#...', 3: '...##....##...', 4: '.####.##.####.', 5: '.####.##.####.', 6: '...##....##...', 7: '...#......#...' },
    { 2: '...#......#...', 3: '...##.##.##...', 4: '.####.##.####.', 5: '.####.##.####.', 6: '...##.##.##...', 7: '...#......#...' },
    { 3: '..##..##..##..', 6: '..##..##..##..' },
    {},
  ],
  // The central cursor rises along the rail while the others rest.
  definicoes: [
    { 5: '..#..###.#.#.', 6: '..#..#.#.###.', 7: '..#..###..#..', 8: '..#...#...#..' },
    { 3: '.#.#.###..#..', 4: '.###.#.#.###.', 5: '..#..###.#.#.', 6: '..#...#..###.', 7: '..#...#...#..', 8: '..#...#...#..' },
    { 4: '.###.###.###.', 5: '..#..#.#.#.#.', 7: '..#...#...#..', 8: '..#...#...#..' },
    { 5: '..#..###.#.#.', 6: '..#..#.#.###.', 7: '..#..###..#..', 8: '..#...#...#..' },
  ],
  // Light the working light with the base of the fixed lamp.
  'em-execucao': [
    { 2: '....ohhso...', 3: '...ohhhbso..' },
    { 2: '....ohhso...', 3: '...ohhhbso..', 5: '..s..olo.s..', 6: '...s..opos..' },
    { 2: '....ohhso...', 3: '...ohhbsso..', 5: '...s.olo.s..' },
    {},
  ],
  // The two lids are fixed as the sand passes through the neck.
  'em-espera': [
    { 3: '..olhbbso..', 4: '...olhoo...', 5: '....oho....', 6: '....olo....', 7: '...ollso...', 8: '..olllbsso.' },
    { 3: '..ollhbso..', 4: '...olhoo...', 5: '....olo....', 6: '....oho....', 7: '...olhso...', 8: '..ollbbsso.' },
    { 3: '..ollllso..', 4: '...olloo...', 5: '....olo....', 6: '....oho....', 7: '...ohbso...', 8: '..olhbbsso.' },
    { 3: '..ollllso..', 4: '...olloo...', 5: '....olo....', 6: '....olo....', 7: '...ohbso...', 8: '..ohbbbsso.' },
  ],
  revisao: [
    { 1: '.ohhllhhbso.', 7: 'ohbohobbbsso' },
    { 1: '.ohhhhllbso.', 7: 'ohbhhobbbsso' },
    { 1: '.ohhhhhhlso.' },
    {},
  ],
  concluido: [
    { 1: '..oohhbsoo..', 2: '.ohhbbbbsoo.' },
    { 1: '..oohhbhoo..', 2: '.ohbbbbhsoo.', 3: '.obbbbbhbso.' },
    { 2: '.ohbbbbbhso.', 3: '.obbbbbbhso.' },
    {},
  ],
  bloqueado: [
    { 2: '..ohhbbsso..', 4: 'ohhhoobbbsso', 5: 'ohhboobbbsso' },
    { 2: '..ohhhhsso..', 4: 'ohhhoohbbsso', 5: 'ohhboohbbsso', 6: 'obhboohbbsso' },
    { 2: '..ohhbbsso..', 4: 'ohhboobbbsso' },
    {},
  ],
  pausa: [
    { 0: '..p....p....', 1: '...s..s.....', 2: '..s....s....' },
    { 0: '...p..p.....', 1: '..s....s....', 2: '...s..s.....' },
    { 0: '............', 1: '...p..p.....', 2: '..s....s....' },
    { 0: '..p....p....', 1: '...s..s.....', 2: '...s...s....' },
  ],
};

const frames = new Map(Object.entries(sequences).map(([id, steps]) => {
  const { rows } = grids.get(id);
  return [id, steps.map((frame) => rows.map((row, y) => frame[y] ?? row))];
}));
