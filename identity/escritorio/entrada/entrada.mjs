import { agents, states } from '../painel/demo.mjs';
import { createSpriteAtlas, drawRobot, robots } from '../../assets/agents/concept/sprites-escritorio/robots.js';
import { paintStudio, studioRooms } from '../../assets/workspace/concept/interior-escritorio.js';

const $ = id => document.getElementById(id);
const root = document.documentElement;
const trigger = $('office-button');
const summary = $('summary');
const reviewCard = $('review-card');
const plan = $('plan');
const ctx = plan.getContext('2d');
const atlas = createSpriteAtlas();
const brandPath = '../../assets/brand/crista/crista-animada.svg';
const portraits = '../../assets/agents/portraits/';
const projectRooms = new Map([
  ['mapa', { ...studioRooms[0], focusX: 195, focusY: 95 }],
  ['terminal', { ...studioRooms[1], focusX: 478, focusY: 95 }],
]);
const posts = {
  bitbuddies: { x: 194, y: 145, dir: 'sul' },
  lume: { x: 123, y: 129, dir: 'norte' },
  arco: { x: 266, y: 129, dir: 'norte' },
  'dobra-solar': { x: 271, y: 154, dir: 'oeste' },
  austral: { x: 194, y: 107, dir: 'este' },
  latina: { x: 450, y: 95, dir: 'sul' },
};
const params = new URLSearchParams(location.search);
const state = { room: null, focus: null, members: [] };

function paintIcons() {
  document.querySelectorAll('canvas[data-icone]').forEach(canvas => {
    window.drawSampleIcon(canvas, getComputedStyle(canvas).color, 1);
  });
}

function position(element, x, y) {
  element.style.setProperty('--x', `${x / plan.width * 100}%`);
  element.style.setProperty('--y', `${y / plan.height * 100}%`);
}

function drawOffice() {
  paintStudio(ctx, 'estudio');
  for (const agent of [...state.members].sort((a, b) => posts[a.id].y - posts[b.id].y)) {
    const { x, y, dir } = posts[agent.id];
    drawRobot(ctx, atlas, robots.findIndex(robot => robot.id === agent.art), dir, 'idle', 0, x, y);
  }
}

function glyph(name) {
  const canvas = document.createElement('canvas');
  canvas.dataset.icone = name;
  canvas.width = 16;
  canvas.height = 16;
  canvas.setAttribute('aria-hidden', 'true');
  return canvas;
}

function renderRooms() {
  const list = $('rooms');
  list.replaceChildren();
  for (const [project, room] of projectRooms) {
    const count = state.members.filter(agent => agent.project === project).length;
    if (!count) continue;

    const item = document.createElement('li');
    const button = document.createElement('button');
    const name = document.createElement('strong');
    const caption = document.createElement('small');
    button.type = 'button';
    button.dataset.room = project;
    name.textContent = room.name;
    caption.textContent = count === 1 ? '1 agent' : `${count} agentes`;
    button.append(glyph('escritorio'), name, caption);
    item.append(button);
    list.append(item);
  }
}

function showLocation(project = null, agent = null) {
  state.room = project;
  state.focus = agent;
  const room = projectRooms.get(project);
  const post = agent && posts[agent.id];
  const floor = $('floor');
  floor.style.setProperty('--pan-x', `${-100 * (post?.x ?? room?.focusX ?? plan.width / 2) / plan.width}%`);
  floor.style.setProperty('--pan-y', `${-100 * (post?.y ?? room?.focusY ?? plan.height / 2) / plan.height}%`);
  floor.style.setProperty('--map-center', room ? 'clamp(50%, 58vw, calc(100% - 90px))' : '50%');

  const ring = $('agent-ring');
  if (post) position(ring, post.x, post.y - 2);
  ring.hidden = !post;
  $('map-place').textContent = agent ? `${agent.name} · ${room.name}` : room?.name ?? 'Ground floor';
  $('reset-map').hidden = !room;

  const markers = studioRooms.map(label => {
    const marker = document.createElement('span');
    marker.className = 'room-marker';
    marker.textContent = label.name;
    marker.toggleAttribute('data-current', room?.name === label.name);
    position(marker, label.x, label.y + 4);
    return marker;
  });
  $('markers').replaceChildren(...markers);

  for (const button of $('rooms').querySelectorAll('button')) {
    button.setAttribute('aria-current', String(button.dataset.room === project));
  }
}

function render() {
  const scenario = $('scenario').value;
  const offline = scenario === 'offline';
  const source = scenario === 'empty' || offline ? [] : agents;
  state.members = source.filter(agent => agent.state !== 'offline' && Object.hasOwn(posts, agent.id)).map(agent => {
    return scenario === 'clear' && agent.state === 'waiting' ? { ...agent, state: 'working' } : agent;
  });

  const members = state.members;
  const pending = members.filter(agent => agent.state === 'waiting');
  const working = members.filter(agent => agent.state === 'working').length;
  const counts = {
    rooms: new Set(members.map(agent => agent.project)).size,
    agents: members.length,
    working,
    subagents: members.filter(agent => agent.parent && agent.state !== 'done').length,
    shells: members.filter(agent => agent.state === 'shell').length,
    waiting: pending.length,
  };
  for (const [metric, count] of Object.entries(counts)) {
    $(`count-${metric}`).textContent = offline ? '—' : count;
  }
  $('count-waiting').toggleAttribute('data-alert', pending.length > 0);

  $('office-signal').dataset.state = pending.length ? 'waiting' : scenario;
  $('office-signal').querySelector('canvas').hidden = !pending.length;
  $('office-state').textContent = offline ? 'No connection'
    : pending.length ? (pending.length === 1 ? '1 pending revision' : `${pending.length} pending revisions`)
    : working ? (working === 1 ? '1 staff member in progress' : `${working} Agents in progress`)
    : 'No sessions';
  $('connection').toggleAttribute('data-offline', offline);
  $('connection-text').textContent = offline ? 'No connection' : 'Local Connection';

  const request = pending[0];
  $('request').hidden = !request;
  if (request) {
    $('request-portrait').src = `${portraits}${request.art}.png`;
    $('request-title').textContent = `${request.name} asks for revision`;
    $('request-room').textContent = projectRooms.get(request.project).name;
  }

  $('empty-rooms').hidden = counts.rooms > 0;
  $('empty-rooms').textContent = offline ? 'The rooms will show up when the call comes back.' : 'There are no project rooms open yet.';
  renderRooms();
  showLocation();
  drawOffice();
  paintIcons();
}

function setOpen(open, returnFocus = false) {
  trigger.setAttribute('aria-expanded', String(open));
  summary.hidden = !open;
  if (open) summary.scrollTop = 0;
  if (returnFocus) trigger.focus();
}

function closeRequest(returnFocus = false) {
  reviewCard.hidden = true;
  if (state.focus) showLocation(state.room);
  if (returnFocus) trigger.focus();
}

function setTheme(theme) {
  root.dataset.theme = theme;
  $('brand').src = `${brandPath}#${theme}`;
  document.querySelectorAll('[data-theme-choice]').forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.themeChoice === theme));
  });
  paintIcons();
}

trigger.addEventListener('click', () => {
  const opening = summary.hidden;
  if (opening) closeRequest();
  setOpen(opening);
});
$('close-summary').addEventListener('click', () => setOpen(false, true));
$('close-review').addEventListener('click', () => closeRequest(true));
$('reset-map').addEventListener('click', () => {
  closeRequest();
  showLocation();
  trigger.focus();
});
$('rooms').addEventListener('click', event => {
  const button = event.target.closest('[data-room]');
  if (!button) return;

  showLocation(button.dataset.room);
  setOpen(false, true);
});
$('review').addEventListener('click', () => {
  const agent = state.members.find(member => member.state === 'waiting');
  if (!agent) return;

  showLocation(agent.project, agent);
  $('review-title').textContent = `${agent.name} · ${states[agent.state].name}`;
  $('review-message').textContent = `${agent.activity} the connection to the terminal.`;
  setOpen(false);
  reviewCard.hidden = false;
  reviewCard.focus();
});
$('scenario').addEventListener('change', () => {
  closeRequest();
  render();
});
document.querySelectorAll('[data-theme-choice]').forEach(button => {
  button.addEventListener('click', () => setTheme(button.dataset.themeChoice));
});
document.addEventListener('pointerdown', event => {
  if (!summary.hidden && !event.target.closest('.entry, .preview-tools')) setOpen(false);
});
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || event.defaultPrevented) return;
  if (!summary.hidden) setOpen(false, true);
  else if (!reviewCard.hidden) closeRequest(true);
});

if ([...$('scenario').options].some(option => option.value === params.get('cenario'))) {
  $('scenario').value = params.get('cenario');
}
setTheme(params.get('tema') === 'dia' ? 'dia' : 'noite');
render();
setOpen(params.get('aberto') === '1');
