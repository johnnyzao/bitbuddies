import { robots } from '../../assets/agents/concept/sprites-escritorio/robots.js';

export const turnMs = 2400;
const fullTurn = Math.PI * 2;

export function pointOnOrbit(turn, color, rx = 16, ry = 5) {
  const theta = turn * fullTurn;
  return { x: Math.round(Math.cos(theta) * rx), y: Math.round(Math.sin(theta) * ry), color };
}

export function ellipsePixels(rx, ry) {
  const pixels = new Map();
  for (let sample = 0; sample < 360; sample++) {
    const turn = sample / 360;
    const { x, y } = pointOnOrbit(turn, '', rx, ry);
    const key = `${x},${y}`;
    if (!pixels.has(key)) pixels.set(key, { x, y, turn });
  }
  return [...pixels.values()];
}

const outer = ellipsePixels(16, 5);
const inner = ellipsePixels(11, 3);

function mix(start, end, ratio) {
  const toRgb = (color) => color.slice(1).match(/../g).map((channel) => parseInt(channel, 16));
  const from = toRgb(start);
  const toward = toRgb(end);
  const channels = from.map((channel, i) => Math.round(channel + (toward[i] - channel) * ratio));
  return `rgb(${channels.join(',')})`;
}

export function createPalette(floor, darkFloor, lightRedacao) {
  const colorsOf = (id) => robots.find((robot) => robot.id === id).colors;
  function ramp(shadow, middle, light, tip) {
    if (darkFloor) return [mix(floor, middle, .55), middle, light, tip];
    return [mix(floor, shadow, .64), shadow, mix(shadow, '#19232b', .25), mix(shadow, '#19232b', .57)];
  }
  const fromRobot = (id) => {
    const [shadow, middle, light, , , tip] = colorsOf(id);
    return ramp(shadow, middle, light, tip);
  };
  const [australShadow, , australLight, , , australTip] = colorsOf('austral');
  return {
    amber: fromRobot('bitbuddies'),
    mint: ramp(...colorsOf('arco').slice(0, 3), '#d9f4de'),
    lilac: ramp(australShadow, australLight, australLight, australTip),
    blue: ramp('#306780', '#69a4b8', lightRedacao, '#d1e3d8'),
    blueTrack: mix(floor, darkFloor ? lightRedacao : '#306780', .30),
    coral: fromRobot('dobra-solar'),
    orange: ramp('#a54e1e', colorsOf('lume')[5], '#ffc479', '#ffe6ad'),
  };
}

function wrap(turn) {
  return ((turn % 1) + 1) % 1;
}

function trace(points, colorAt) {
  const pixels = [];
  for (const point of points) {
    const color = colorAt(point.turn);
    if (color) pixels.push({ ...point, color });
  }
  return pixels;
}

export function arc(points, phase, length, palette, clockwise = 1) {
  return trace(points, (turn) => {
    const distance = wrap((phase - turn) * clockwise);
    if (distance < length) return palette[Math.min(3, Math.floor(4 * (1 - distance / length)))];
    return null;
  });
}

export function ringPixels(id, time, palette) {
  const phase = (time % turnMs) / turnMs + .13;
  switch (id) {
    case 'ambar': {
      const highlight = arc(outer, phase, .27, palette.amber);
      return [
        ...trace(outer, () => palette.amber[0]),
        ...highlight,
        ...highlight.filter(({ color }) => color === palette.amber[3]).map((point) => ({ ...point, y: point.y + 1 })),
      ];
    }
    case 'dois-arcos':
      return [...arc(outer, phase, .20, palette.mint), ...arc(outer, phase + .5, .20, palette.mint)];
    case 'pontilhado':
      return trace(outer, (turn) => {
        const tick = turn * 12;
        if (tick % 1 > .53) return null;
        const distance = wrap(phase - Math.floor(tick) / 12);
        return palette.lilac[Math.max(0, 3 - Math.floor(distance * 11))];
      });
    case 'cometa': {
      const trail = [.16, .11, .07, .035].map((offset, i) => pointOnOrbit(phase - offset, palette.blue[i]));
      const head = pointOnOrbit(phase, palette.blue[3]);
      return [
        ...Array.from({ length: 8 }, (_, i) => pointOnOrbit(i / 8, palette.blueTrack)),
        ...trail,
        ...[[-1, 0], [1, 0], [0, -1], [0, 1]].map(([x, y]) => ({ x: head.x + x, y: head.y + y, color: palette.blue[2] })),
        head,
      ];
    }
    case 'orbita-dupla':
      return [
        ...trace(outer, () => palette.coral[0]),
        ...arc(outer, phase, .30, palette.coral),
        ...arc(inner, .56 - phase, .30, palette.orange, -1),
      ];
  }
}
