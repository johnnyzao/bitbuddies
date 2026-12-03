import { arc, ellipsePixels, pointOnOrbit, turnMs } from './rings.js';
import { silhouettePixels } from './silhouettes.js';

const circle = Math.PI * 2;
const returnPath = ellipsePixels(18, 6);
const sailPoses = {
  full: [
    '.........v..',
    '.......vvv..',
    '.....vvlls..',
    '...vvlllms..',
    '.vvllllmms..',
    'vslllmmmss..',
    '.ssmdddss...',
    '..sssssv....',
    '......vv....',
  ],
  quarter: [
    '.......v..',
    '.....vvv..',
    '....vlls..',
    '..vvllms..',
    '.vllmmss..',
    'vsmmddss..',
    '..ssssv...',
    '.....vv...',
  ],
  edge: [
    '...v.',
    '..vv.',
    '..vs.',
    '.vls.',
    '.vms.',
    'vms..',
    '.vs..',
    '.v...',
  ],
};

const linen = {
  front: { v: '#65472e', s: '#4a5860', d: '#a48564', m: '#e1c6a0', l: '#fff3d7' },
  back: { v: '#48372b', s: '#34434e', d: '#7d746a', m: '#aabec5', l: '#e0e5db' },
};

// b gleam of the beam, the tie, c seam, p fold illuminated.
const detailedSailPoses = {
  full: [
    '.........b..',
    '.......vav..',
    '.....vvpls..',
    '...vbllcms..',
    '.vvllcpmms..',
    'vslpcmmmss..',
    '.ssmcdmss...',
    '..sssssa....',
    '......vv....',
  ],
  quarter: [
    '.......b..',
    '.....vav..',
    '....vpls..',
    '..vvpcms..',
    '.vllcmss..',
    'vsmcddss..',
    '..ssssv...',
    '.....vv...',
  ],
  edge: [
    '...b.',
    '..va.',
    '..vs.',
    '.vps.',
    '.vms.',
    'vcs..',
    '.vs..',
    '.v...',
  ],
};

const detailedLinen = {
  front: { ...linen.front, b: '#997449', a: '#be9566', c: '#b9956e', p: '#fff9e8' },
  back: { ...linen.back, b: '#7b6552', a: '#99806a', c: '#88989d', p: '#e8efec' },
};

const needleStencils = [
  ['.ss....', 'ssmss..', 'smmllss', 'ssmss..', '.ss....'],
  ['...ss', '..sls', '.slls', 'smmss', 'sss..'],
];

const needle = {
  brass: { s: '#47341f', m: '#be894c', l: '#f6c660' },
  glass: { s: '#153549', m: '#78a6b9', l: '#e5f4f4' },
};

const tones = {
  slate: {
    sail: ['#718893', '#91a7b0', '#bbcdc9', '#e8dfc1'],
    wake: ['#698491', '#7aa7b7', '#adcdd3', '#e1eee5'],
    brass: ['#a88c59', '#c5a16a', '#e7ba73', '#ffe2a0'],
    rail: '#a08458', shadow: '#645442', cardinal: '#a3b8bc',
    limestone: ['#a1aaa6', '#cad1c5', '#f4ead2'],
    basalt: ['#354853', '#2b404b', '#1d303c'],
  },
  light: {
    sail: ['#8a8172', '#736b5d', '#625848', '#4a4035'],
    wake: ['#929181', '#737e76', '#4f717a', '#315563'],
    brass: ['#8f6f46', '#805e38', '#674929', '#56361e'],
    rail: '#8f775a', shadow: '#75644b', cardinal: '#675b49',
    limestone: ['#c9bea6', '#e5d8bc', '#fff2d4'],
    basalt: ['#676862', '#505650', '#2f3937'],
  },
};

function mod(turn) {
  return ((turn % 1) + 1) % 1;
}

function sprite(rows, colors, x, y, foreground, mapPoint) {
  const pixels = [];
  const center = Math.floor(rows[0].length / 2);
  for (const [row, cells] of rows.entries()) {
    for (const [column, mark] of [...cells].entries()) {
      if (!colors[mark]) continue;
      const [dx, dy] = mapPoint(column - center, row);
      pixels.push({ x: x + dx, y: y + dy, color: colors[mark], foreground });
    }
  }
  return pixels;
}

function sail(turn, detailed) {
  const depth = Math.sin(turn * circle);
  const profile = Math.abs(depth);
  // The beam reaches the curve before the free end of the cloth.
  const cloth = Math.abs(Math.sin((turn - .022) * circle));
  const pose = profile < .24 ? 'edge' : cloth < .72 ? 'quarter' : 'full';
  const rows = (detailed ? detailedSailPoses : sailPoses)[pose];
  const palette = detailed ? detailedLinen : linen;
  const { x, y } = pointOnOrbit(turn, '', 18, 6);
  const mirror = depth > 0 ? -1 : 1;
  return sprite(rows, depth > 0 ? palette.front : palette.back, x, y, depth > 0,
    (column, row) => [mirror * column, row - rows.length + 1]);
}

function sailWake(turn, colors) {
  const foam = [];
  // The outer line opens from the treadmill and loses pixels at the tip.
  for (let i = 17; i >= 0; i--) {
    if (i >= 10 && i % 3 !== 1) continue;
    const lag = .035 + .008 * i;
    const spread = .6 + .17 * i;
    const tone = Math.max(0, 2 - Math.floor(i / 5));
    foam.push(pointOnOrbit(turn - lag, colors[tone], 18 + spread, 6 + spread * .65));
  }
  return [...foam, ...arc(returnPath, turn, .22, colors)];
}

function band(rx, ry, inclination) {
  const projection = new Map();
  for (let i = 0; i < 180; i++) {
    const turn = i / 180;
    const angle = turn * circle;
    const lateral = rx * Math.cos(angle);
    const depth = ry * Math.sin(angle);
    const x = Math.round(lateral * Math.cos(inclination) - depth * Math.sin(inclination));
    const y = Math.round(lateral * Math.sin(inclination) + depth * Math.cos(inclination));
    const foreground = depth > .01;
    const key = x + ',' + y + ',' + foreground;
    if (!projection.has(key)) projection.set(key, { x, y, turn, foreground });
  }
  return [...projection.values()];
}

const equator = band(20, 5, -.055);
const ecliptic = band(18, 6, .43);
const eclipticPole = ecliptic.reduce((highest, pixel) => pixel.y < highest.y ? pixel : highest);

function metalBand(points, phase, colors, clockwise) {
  const rail = points.map((pixel) => ({ ...pixel, color: pixel.foreground ? colors.rail : colors.shadow }));
  const light = arc(points, phase, .24, colors.brass, clockwise);
  const bevel = light.filter(({ color }) => color === colors.brass[3]);
  return [...rail, ...bevel.map((pixel) => ({ ...pixel, y: pixel.y + 1, color: colors.brass[1] })), ...light];
}

function armillary(phase, colors) {
  return [
    ...metalBand(equator, phase, colors, 1),
    ...metalBand(ecliptic, .59 - phase, colors, -1),
    { ...eclipticPole, color: colors.brass[2] },
    { ...eclipticPole, y: eclipticPole.y - 1, color: colors.brass[0] },
  ];
}

const roseMarks = [
  [[24, 0], [23, 0], [22, 0], [23, -1], [23, 1]],
  [[0, 11], [0, 10], [0, 9], [-1, 10], [1, 10]],
  [[-24, 0], [-23, 0], [-22, 0], [-23, -1], [-23, 1]],
  [[0, -11], [0, -10], [0, -9], [-1, -10], [1, -10]],
];
const notches = [[16, 7], [-16, 7], [-16, -7], [16, -7]];
const compassRim = ellipsePixels(23, 10).filter(({ turn }) => Math.round(turn * 36) % 3 === 0);

function pointer(turn, colors) {
  const octant = Math.round(mod(turn) * 8) % 8;
  const rows = needleStencils[octant % 2];
  const centerY = Math.floor(rows.length / 2);
  const { x, y } = pointOnOrbit(turn, '', 18, 6);
  const angle = Math.floor(octant / 2) * Math.PI / 2;
  const cos = Math.round(Math.cos(angle));
  const sin = Math.round(Math.sin(angle));
  return sprite(rows, colors, x, y, y > 0, (column, row) => {
    const dy = row - centerY;
    return [column * cos - dy * sin, column * sin + dy * cos];
  });
}

function windRose(phase, colors) {
  const nearest = Math.round(phase * 4);
  const focused = Math.abs(phase * 4 - nearest) < .16 ? nearest % 4 : -1;
  const marks = roseMarks.flatMap((group, index) => group.map(([x, y]) => ({
    x, y, color: index === focused ? colors.brass[3] : colors.cardinal,
  })));
  return [
    ...compassRim.map((pixel) => ({ ...pixel, color: colors.shadow })),
    ...notches.map(([x, y]) => ({ x, y, color: colors.shadow })),
    ...marks,
    ...pointer(phase, needle.brass),
    ...pointer(phase + .5, needle.glass),
  ];
}

const pavement = Array.from({ length: 32 }, (_, index) => {
  const turn = index / 32;
  const { x, y } = pointOnOrbit(turn, '', 20, 7);
  const crest = Math.round(Math.sin(turn * circle * 3) * 1.6);
  return { turn, x, y: y + crest, foreground: y > 0 };
});

function cobbles(phase, colors) {
  const stones = [];
  for (const stone of pavement) {
    const age = mod((phase - stone.turn) * 2);
    if (age > .68) continue;
    const tone = age < .37 ? 2 : age < .53 ? 1 : 0;
    const tileWidth = tone === 0 ? 1 : 3;
    for (let edge = 0; edge < tileWidth; edge++) {
      const x = stone.x + edge - 1;
      stones.push({ ...stone, x, color: colors.limestone[tone] });
      if (tone > 0) stones.push({ ...stone, x, y: stone.y + 2, color: colors.basalt[tone] });
    }
    if (tone === 2) {
      stones.push({ ...stone, y: stone.y - 1, color: colors.limestone[1] });
      stones.push({ ...stone, y: stone.y + 3, color: colors.basalt[1] });
    }
  }
  return stones;
}

export function portuguesePixels(id, time, darkFloor) {
  const phase = (time % turnMs) / turnMs + .13;
  const colors = darkFloor ? tones.slate : tones.light;
  switch (id) {
    case 'ambar':
      return [
        ...sailWake(phase, colors.wake),
        ...sailWake(phase + .5, colors.wake),
        ...sail(phase, true), ...sail(phase + .5, true),
      ];
    case 'velas-originais':
      return [
        ...arc(returnPath, phase, .16, colors.sail),
        ...arc(returnPath, phase + .5, .16, colors.sail),
        ...sail(phase, false), ...sail(phase + .5, false),
      ];
    case 'dois-arcos': return armillary(phase, colors);
    case 'pontilhado': return windRose(phase, colors);
    case 'cometa': return cobbles(phase, colors);
    case 'orbita-dupla': return silhouettePixels('pontilhado', time, darkFloor);
  }
}
