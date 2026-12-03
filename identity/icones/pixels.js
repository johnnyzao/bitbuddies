// Each character occupies a pixel, which preserves the transparency of the fund.
const controls = [
  ['escritorio', 'Office', `
...########...
..##......##..
..##......##..
..##...#..##..
..##......##..
...########...
......##......
.....####.....
##############
##############
.##......####.
.##......#..#.
.##......####.
  `],
  ['agentes', 'Agents', `
........##..
......####..
..#########.
.###########
##.........#
##..#...#..#
##..#...#..#
##.........#
.##########.
....####....
  `],
  ['atividade', 'Activity', `
................
................
..###...........
.##.##.#######..
.#...#.#######..
.##.##..........
..###...........
...#............
..###..#####....
..###..#####....
...#............
...#............
..###..######...
..###..######...
................
................
  `],
  ['terminal', 'Terminal', `
................
................
....##########..
...##........##.
...#..........#.
...#.##.......#.
...#..##......#.
...#...##.....#.
...#..##......#.
...#.##..##...#.
...#..........#.
.###########..#.
.##.......##..#.
..############..
................
................
  `],
  ['centrar', 'Center view', `
......##......
..............
..#........#..
..##......##..
#####.##.#####
#####.##.#####
..##......##..
..#........#..
..............
......##......
  `],
  ['definicoes', 'Settings', `
..#...#...#..
..#...#...#..
.###..#...#..
.#.#..#...#..
.###..#..###.
..#...#..#.#.
..#..###.###.
..#..#.#..#..
..#..###..#..
..#...#...#..
..#...#...#..
..#...#...#..
  `],
];

const states = [
  ['em-execucao', 'Running', 'Updating office map', 'menta', `
......oo....
.....ohbo...
....ohbso...
...ohbbsso..
...ooooooo..
.....olo....
......opo...
.......opo..
.......opo..
......opoo..
...ooopboo..
..ohbbbbso..
..oooooooo..
  `],
  ['em-espera', 'Waiting', 'Waiting for the task result', 'ocre', `
.ooooooooo.
ohbbbbbbbso
ooooooooooo
..olbllso..
...obboo...
....obo....
....obo....
...olbso...
..olbbbsso.
ooooooooooo
ohbbbbbbbso
.ooooooooo.
  `],
  ['revisao', 'In review', 'Waiting for map revision', 'lilas', `
..oooooooo..
.ohhhhhhbso.
ohboooobbsso
ohbohboobsso
ohbbboobbsso
ohbboobbbsso
ohbbbbbbbsso
ohbboobbbsso
.osssssssso.
..oo..oooo..
...oo.......
  `],
  ['concluido', 'Done', 'Updated office map', 'menta', `
....oooo....
..oohbbsoo..
.ohbbbbbsoo.
.obbbbbbbso.
ohbbbbbboboo
ohbbbbbbooso
obobbbboobso
oboobboobsoo
.oboooobbso.
.oosssssso..
..oooooooo..
....oooo....
  `],
  ['bloqueado', 'Blocked', 'Missing to connect repository', 'coral', `
....oooo....
...ohbbso...
..ohbbbsso..
.ohboobbsso.
ohbboobbbsso
ohbboobbbsso
obbboobbbsso
obbbbbbbbsso
.obsoobbsso.
..ossssssso.
...oooooo...
  `],
  ['pausa', 'Paused', 'Pause Session', 'areia', `
...l...l....
..l...l.....
...l...l....
.oooooooo...
ohbbbbbbsoo.
ohbbbbbbsoho
ohbbbsbbso.o
obbbbbbbsoho
.obbbbbsooo.
..oooooo....
.oppppppoo..
oooooooooooo
  `],
];

const colors = {
  menta: { h: '#ceedd8', b: '#8dc4ac', s: '#487f70' },
  ocre: { h: '#ffe1a3', b: '#e8b05b', s: '#a96b34' },
  lilas: { h: '#ebe0fc', b: '#c2a7e7', s: '#8367aa' },
  coral: { h: '#ffded3', b: '#eb9f8c', s: '#a05047' },
  areia: { h: '#fff0cf', b: '#dfbf8c', s: '#9d7450' },
};

const grids = new Map(
  [
    ...controls.map(([id, , drawing]) => [id, drawing]),
    ...states.map(([id, , , shade, drawing]) => [id, drawing, shade]),
  ].map(([id, drawing, shade]) => {
    const rows = drawing.trim().split('\n');
    return [id, {
      rows,
      x: Math.floor((16 - Math.max(...rows.map((row) => row.length))) / 2),
      y: Math.floor((16 - rows.length) / 2),
      palette: shade ? { o: '#222321', l: '#ede5d5', p: '#a49c8b', ...colors[shade] } : null,
    }];
  }),
);

function drawSampleIcon(canvas, color, frame) {
  const id = canvas.dataset.icone;
  const { rows, x, y, palette } = grids.get(id);
  const drawing = frames.get(id)[frame - 1] ?? rows;
  const context = canvas.getContext('2d');
  context.clearRect(0, 0, 16, 16);

  drawing.forEach((row, rowIndex) => {
    Array.from(row).forEach((pixel, column) => {
      if (pixel === '.') return;
      context.fillStyle = palette ? palette[pixel] : color;
      context.fillRect(x + column, y + rowIndex, 1, 1);
    });
  });
}
