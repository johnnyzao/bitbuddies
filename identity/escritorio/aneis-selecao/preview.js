import { createSpriteAtlas, drawRobot, idleMs, robots } from '../../assets/agents/concept/sprites-escritorio/robots.js';
import { canvasSurface, createFloor, drawProp, maps } from '../../assets/workspace/concept/office-maps.js';
import { createPalette, ringPixels } from './rings.js';
import { silhouettePixels } from './silhouettes.js';
import { portuguesePixels } from './portuguese.js';

const width = 104;
const height = 56;
const feet = { x: 52, y: 36 };
const frameMs = 50;
const cropAnchors = { redacao: [200, 90], arquivo: [200, 153], central: [264, 137] };
const atlas = createSpriteAtlas();

const gallery = document.querySelector('.gallery');
const sections = [...gallery.querySelectorAll('article')].map((article) => {
  const canvas = article.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  return { article, canvas, ctx };
});

const byId = (id) => document.getElementById(id);
const playback = byId('playback');
const scene = byId('scene');
const robot = byId('robot');
const direction = byId('direction');
const scale = byId('scale');
const requestedSet = new URLSearchParams(location.search).get('formas');
const effectSet = ['arcos', 'portuguesas'].includes(requestedSet) ? requestedSet : 'silhuetas';
for (const [index, agent] of robots.entries()) robot.add(new Option(agent.name, index));

const captions = {
  arcos: [
    ['Âmbar', 'A bow runs through the ring in the ochre of the BitBuddies mascot.', '#f1b95e'],
    ['Dois arcos', 'Two opposite segments rotate in the green of the arch.', '#9fe6bc'],
    ['Pontilhado', 'Short traces light on the violet of the Southern BitBuddies.', '#9faeea'],
    ['Cometa', 'A blue light from the newsroom leaves a pixel trail.', '#8ccee0'],
    ['Double orbit', 'Dobra Solar’s coral crosses the orange of Lume’s core.', '#eea393'],
  ],
  portuguesas: [
    ['Duas velas latinas', 'Reference approved for selection, with a treadmill that breaks in foam.', '#fff3d7'],
    ['Esfera armilar', 'The light runs two rims of brass in inclined planes.', '#f6c660'],
    ['Wind rose', 'Two opposite hands light up the cardinal marks as it passes.', '#a9defe'],
    ['Wave-pattern paving', 'Two waves of light and dark stones are made up under the feet.', '#f4ead2'],
    ['Duas barbatanas', 'Two opposite mats to compare movement.', '#5fbbbd'],
  ],
};

if (effectSet !== 'silhuetas') {
  for (const [index, [title, copy, color]] of captions[effectSet].entries()) {
    const { article } = sections[index];
    article.querySelector('h2').textContent = title;
    article.querySelector('p').textContent = copy;
    article.style.setProperty('--signal', color);
  }
  byId('intro-copy').textContent = effectSet === 'arcos'
    ? 'Five orbits to highlight the selected agent in BitBuddies\' office.'
    : 'Four Portuguese reasons for selection, with the two versions of the candles compared.';
}

if (effectSet === 'portuguesas') {
  const originalSails = byId('velas-originais');
  byId('ambar').after(originalSails);
  originalSails.hidden = false;
}

for (const link of document.querySelectorAll('.preview-sets a')) {
  if (link.search === `?formas=${effectSet}`) link.setAttribute('aria-current', 'page');
  else link.removeAttribute('aria-current');
}

const boards = new Map();
function getBoard(id) {
  if (boards.has(id)) return boards.get(id);
  const map = maps[id];
  const [x, y] = cropAnchors[id];
  const { canvas: floor } = createFloor(map);
  const canvas = canvasSurface(width, height);
  const ctx = canvas.getContext('2d');
  ctx.translate(feet.x - x, feet.y - y);
  ctx.drawImage(floor, 0, 0);
  const props = [...map.props].sort((a, b) => (a.y + a.h) - (b.y + b.h));
  for (const prop of props) drawProp(ctx, map, prop);
  const board = { canvas, palette: createPalette(map.floor[1], id === 'redacao', maps.redacao.color) };
  boards.set(id, board);
  return board;
}

function paintPixels(ctx, pixels, foreground) {
  for (const { x, y, color, foreground: inFront = y > 0 } of pixels) {
    if (inFront !== foreground) continue;
    ctx.fillStyle = color;
    ctx.fillRect(feet.x + x, feet.y + y, 1, 1);
  }
}

let playing = false;
let startedAt = 0;
let elapsed = 0;
let frame = 0;
let drawnAt = 0;

function effectPixels(id, time, palette) {
  if (effectSet === 'arcos') return ringPixels(id, time, palette);
  const darkFloor = scene.value === 'redacao';
  if (effectSet === 'portuguesas') return portuguesePixels(id, time, darkFloor);
  return silhouettePixels(id, time, darkFloor);
}

function draw(time) {
  const { canvas: board, palette } = getBoard(scene.value);
  const pose = Math.floor(time / idleMs);
  for (const { article, ctx } of sections) {
    if (article.hidden) continue;
    const pixels = effectPixels(article.id, time, palette);
    ctx.drawImage(board, 0, 0);
    ctx.fillStyle = '#15202450';
    ctx.fillRect(feet.x - 7, feet.y - 1, 14, 2);
    ctx.fillRect(feet.x - 5, feet.y + 1, 10, 1);
    paintPixels(ctx, pixels, false);
    drawRobot(ctx, atlas, Number(robot.value), direction.value, 'idle', pose, feet.x, feet.y);
    paintPixels(ctx, pixels, true);
  }
  drawnAt = time;
}

function fitCanvases() {
  const available = Math.max(1, Math.min(3, Math.floor(sections[0].article.clientWidth / width)));
  for (const option of scale.options) option.disabled = Number(option.value) > available;
  if (scale.selectedOptions[0].disabled) scale.value = 'auto';
  const zoom = scale.value === 'auto' ? available : Number(scale.value);
  for (const { canvas } of sections) {
    canvas.style.width = `${width * zoom}px`;
    canvas.style.height = `${height * zoom}px`;
  }
}

function tick(now) {
  const time = Math.floor((elapsed + now - startedAt) / frameMs) * frameMs;
  if (time !== drawnAt) draw(time);
  frame = requestAnimationFrame(tick);
}

function setPlaying(value) {
  if (playing && !value) elapsed = drawnAt;
  playing = value;
  playback.textContent = playing ? 'Pause' : 'Play sound';
  cancelAnimationFrame(frame);
  if (playing) {
    startedAt = performance.now();
    frame = requestAnimationFrame(tick);
  }
}

playback.addEventListener('click', () => setPlaying(!playing));
byId('step').addEventListener('click', () => {
  setPlaying(false);
  elapsed += frameMs;
  draw(elapsed);
});
for (const control of [scene, robot, direction]) control.addEventListener('change', () => draw(drawnAt));
scale.addEventListener('change', fitCanvases);
new ResizeObserver(fitCanvases).observe(sections[0].article);
fitCanvases();
draw(0);
setPlaying(true);
