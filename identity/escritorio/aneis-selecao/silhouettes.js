import { arc, ellipsePixels, pointOnOrbit, turnMs } from './rings.js';

// Native matrix, read from the top to the base.
// # contorno, d sombra, m meio-tom, l aresta, * reflexo.
const crest = {
  side: [
    '.......###',
    '.......#*#',
    '....####*#',
    '....#lmmm#',
    '.####*mdm#',
    '.#llmmddm#',
    '##mmdddd##',
    '#########.',
  ],
  quarter: [
    '.....###',
    '.....#*#',
    '...###l#',
    '...#lmd#',
    '.###mdd#',
    '.#lmddd#',
    '##mddd##',
    '#######.',
  ],
  turn: [
    '..###',
    '..#*#',
    '.##l#',
    '.#md#',
    '##md#',
    '#mdd#',
    '####.',
  ],
};

const fin = {
  side: [
    '.......####.',
    '......#l*d#.',
    '.....#lmd#..',
    '.....#lmd#..',
    '....#lmmd#..',
    '...#lmmd##..',
    '..#lmmddm#..',
    '.#lmmddmm###',
    '#mmddddmmm##',
    '.##########.',
  ],
  quarter: [
    '.....###.',
    '....#l*#.',
    '....#ld#.',
    '...#lmd#.',
    '..#lmdd#.',
    '.#lmddd##',
    '#mmdddmm#',
    '.#######.',
  ],
  turn: [
    '...###.',
    '..#l*#.',
    '..#lm#.',
    '..#ld#.',
    '..#md#.',
    '.#mdd#.',
    '.#mdd#.',
    '#mmmd##',
    '.#####.',
  ],
};

const smallFin = {
  side: [
    '.....###.',
    '....#l*#.',
    '...#lm#..',
    '..#lmd#..',
    '.#lmdd##.',
    '#mmdddmm#',
    '.#######.',
  ],
  turn: [
    '..###',
    '..#*#',
    '.#ld#',
    '.#md#',
    '#mdd#',
    '.###.',
  ],
  back: [
    '....##.',
    '..##*#.',
    '.#lmdd#',
    '#mdddd#',
    '.#####.',
  ],
};

const smallCrest = {
  side: [
    '....###',
    '....#*#',
    '..###l#',
    '###lmd#',
    '#lmddd#',
    '#######',
  ],
  turn: [
    '...###',
    '...#*#',
    '.###l#',
    '##lmd#',
    '#mddd#',
    '######',
  ],
};

const steel = {
  front: { '#': '#252930', d: '#676e78', m: '#a1a4aa', l: '#d3dce2', '*': '#f4f2df' },
  back: { '#': '#252930', d: '#4c5661', m: '#7a848e', l: '#9daebc', '*': '#c7d9dd' },
};
const teal = {
  front: { '#': '#18313b', d: '#277986', m: '#5fbbbd', l: '#9fe8d5', '*': '#e2fff2' },
  back: { '#': '#162e3a', d: '#28596e', m: '#438997', l: '#6ab3b7', '*': '#bbe4dc' },
};
const steelWarm = {
  front: { ...steel.front, l: '#dedbd0', '*': '#ffe9b2' },
  back: steel.back,
};

const trails = {
  dark: {
    steel: ['#728b96', '#91abb5', '#bdd4d9', '#e4e9e3'],
    water: ['#65909d', '#73b3b9', '#a0ddd6', '#d6f7e9'],
    blue: ['#658299', '#789db7', '#a3c3d5', '#d5e6e9'],
    warm: ['#8c887b', '#ab9e81', '#ddc498', '#ffe9b2'],
    track: '#495e6b',
  },
  light: {
    steel: ['#81858c', '#687784', '#4c6570', '#304854'],
    water: ['#70969b', '#52868d', '#337784', '#1a5662'],
    blue: ['#798698', '#6b7e98', '#536a85', '#445678'],
    warm: ['#9a826c', '#8c6d55', '#755541', '#584237'],
    track: '#817d79',
  },
};

function orbit(rx, ry) {
  return { rx, ry, pixels: ellipsePixels(rx, ry) };
}

const main = orbit(18, 6);
const wide = orbit(21, 7);
const inner = orbit(12, 4);

function point(phase, path, color = '') {
  return pointOnOrbit(phase, color, path.rx, path.ry);
}

function stamp(pattern, colors, anchor, facing, shineRow) {
  const pixels = [];
  const center = Math.floor(pattern[0].length / 2);
  const foreground = anchor.y > 0;
  for (const [row, cells] of pattern.entries()) {
    for (const [column, mark] of [...cells].entries()) {
      const color = colors[mark === '*' && Math.abs(row - shineRow) > 1 ? 'l' : mark];
      if (!color) continue;
      pixels.push({
        x: anchor.x + (column - center) * facing,
        y: anchor.y + row - pattern.length + 1,
        color,
        foreground,
      });
    }
  }
  return pixels;
}

function glyph(phase, path, frames, tones, followDirection = false) {
  const depth = Math.sin(phase * Math.PI * 2);
  const sideAngle = Math.abs(depth);
  const turning = sideAngle < .23;
  const anchor = point(phase, path);
  let pose = frames.side;
  if (turning) pose = frames.turn;
  else if (depth < 0 && frames.back) pose = frames.back;
  else if (sideAngle < .58 && frames.quarter) pose = frames.quarter;
  const facing = followDirection && !turning && depth > 0 ? -1 : 1;
  const ramp = depth > 0 ? tones.front : tones.back;
  const shineRow = Math.round(1 + ((1 - Math.cos(phase * Math.PI * 2)) / 2) * 3);
  return { depth: anchor.y, pixels: stamp(pose, ramp, anchor, facing, shineRow) };
}

function paintGlyphs(...glyphs) {
  return glyphs.sort((a, b) => a.depth - b.depth).flatMap(({ pixels }) => pixels);
}

function ribbon(path, phase, length, colors, clockwise = 1, thick = false) {
  const line = arc(path.pixels, phase, length, colors, clockwise);
  if (!thick) return line;
  const lip = line.filter(({ color }) => color === colors[3]);
  return [...line, ...lip.map((pixel) => ({ ...pixel, y: pixel.y + 1, color: colors[1] }))];
}

function foam(phase, path, colors) {
  return [-1, 1].flatMap((arm) => [0, 1, 2, 3, 4, 5].map((i) => {
    const pixel = point(phase - .035 - .018 * i, path, colors[Math.max(0, 3 - Math.floor(i / 2))]);
    return { ...pixel, y: pixel.y + arm * Math.round(i / 2) };
  }));
}

function scatteredLight(phase, colors) {
  const echoes = [
    ['...ll', '..lmm', '.lmmm', 'mmmmm'],
    ['..l', 'lmm'],
  ];
  const fragments = [.25, .33].map((lag, index) => {
    const pixel = point(phase - lag, wide, colors[2 - index]);
    return { ...pixel, y: pixel.y - index % 2 * 2 };
  });
  return [
    ...fragments,
    ...stamp(echoes[1], { l: colors[1], m: colors[0] }, point(phase - .18, wide), 1, 0),
    ...stamp(echoes[0], { l: colors[2], m: colors[1] }, point(phase - .10, wide), 1, 0),
  ];
}

export function silhouettePixels(id, time, darkFloor) {
  const phase = (time % turnMs) / turnMs + .13;
  const colors = darkFloor ? trails.dark : trails.light;
  switch (id) {
    case 'ambar':
      return [
        ...main.pixels.filter(({ y }) => y >= 0).map((pixel) => ({ ...pixel, color: colors.track })),
        ...ribbon(main, phase, .27, colors.steel, 1, true),
        ...glyph(phase, main, crest, steel).pixels,
      ];
    case 'dois-arcos':
      return [
        ...ribbon(main, phase, .24, colors.water, 1, true),
        ...foam(phase, main, colors.water),
        ...glyph(phase, main, fin, teal, true).pixels,
      ];
    case 'pontilhado':
      return [
        ...ribbon(main, phase, .17, colors.water),
        ...ribbon(main, phase + .5, .17, colors.blue),
        ...paintGlyphs(glyph(phase, main, smallFin, teal, true), glyph(phase + .5, main, smallFin, teal, true)),
      ];
    case 'cometa': {
      const spread = Math.max(0, Math.sin(phase * Math.PI * 2));
      return [
        ...ribbon(wide, phase, .18 + .13 * spread, colors.warm, 1, spread > .4),
        ...scatteredLight(phase, colors.warm),
        ...glyph(phase, wide, crest, steelWarm).pixels,
      ];
    }
    case 'orbita-dupla': {
      const reverse = .56 - phase;
      return [
        ...ribbon(wide, phase, .23, colors.water),
        ...ribbon(inner, reverse, .30, colors.warm, -1),
        ...paintGlyphs(glyph(reverse, inner, smallCrest, steelWarm), glyph(phase, wide, smallFin, teal, true)),
      ];
    }
  }
}
