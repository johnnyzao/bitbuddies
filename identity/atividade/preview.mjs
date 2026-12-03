import { createSpriteAtlas, drawRobot, drawRobotPortrait, robots, sprite } from '../assets/agents/concept/sprites-escritorio/robots.js';
import { activityTypes, agents, demoEvent, firstLiveIndex, projects, rooms } from './demo.mjs';
import { ActivityFeed } from '../assets/workspace/atividade/feed.mjs';

const byId = id => document.getElementById(id);
const root = document.documentElement;
const office = byId('office');
const scroller = byId('feed-scroll');
const list = byId('events');
const toggle = byId('feed-toggle');
const resume = byId('resume');
const play = byId('play');
const map = byId('map-art');
const mapViewport = map.parentElement;
const selection = byId('map-selection');
const rows = new Map();
const markers = new Map();
const atlas = createSpriteAtlas();
const robotById = new Map(robots.map((robot, index) => [robot.id, { ...robot, index }]));
const clock = new Intl.DateTimeFormat('pt-PT', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Europe/Lisbon' });
const variants = { diario: 'Activity log', mesa: 'Signals desk' };
const params = new URLSearchParams(location.search);
const preferredVariant = params.get('vista');
let variant = Object.hasOwn(variants, preferredVariant) ? preferredVariant : 'diario';
let feed = new ActivityFeed();
let cursor = firstLiveIndex;
let playback = 0;
let selected = null;
let signalId = null;

function paintIcon(canvas, color, icon = canvas.dataset.icone) {
  canvas.dataset.icone = icon;
  window.drawSampleIcon(canvas, color, 1);
}

function paintFace(canvas, id) {
  drawRobotPortrait(canvas, robotById.get(id).index);
}

function paintControls() {
  paintIcon(toggle.querySelector('canvas'), getComputedStyle(toggle.querySelector('.feed-emblem')).color);
  paintIcon(byId('centre').firstElementChild, getComputedStyle(byId('centre')).color);
  for (const row of rows.values()) paintRowIcons(row);
}

function paintRowIcons(row) {
  const colors = getComputedStyle(root);
  paintIcon(row.querySelector('.event-icon'), colors.getPropertyValue('--bitbuddies-color-text').trim());
  paintIcon(row.querySelector('.project-icon'), colors.getPropertyValue('--bitbuddies-color-text-muted').trim());
}

function renderMap() {
  for (const robot of robots) {
    const agent = agents[robot.id];
    if (agent.departed) continue;
    const marker = document.createElement('button');
    marker.type = 'button';
    marker.className = 'map-marker';
    marker.title = `${robot.name} · ${rooms[agent.room].name}`;
    marker.setAttribute('aria-label', marker.title);
    marker.setAttribute('aria-pressed', 'false');
    marker.style.setProperty('--x', `${agent.x}%`);
    marker.style.setProperty('--y', `${agent.y}%`);
    const canvas = document.createElement('canvas');
    canvas.width = sprite.width;
    canvas.height = sprite.height;
    canvas.setAttribute('aria-hidden', 'true');
    drawRobot(canvas.getContext('2d'), atlas, robotById.get(robot.id).index, 'sul', 'idle', 0, sprite.footX, sprite.footY);
    marker.append(canvas);
    marker.addEventListener('click', () => selectOnMap(robot.id, agent.room));
    markers.set(robot.id, marker);
    map.append(marker);
  }
}

const roomMarker = document.createElement('div');
roomMarker.className = 'map-room';
roomMarker.hidden = true;
roomMarker.setAttribute('aria-hidden', 'true');
map.append(roomMarker);

function selectOnMap(agentId, roomId, eventId = null) {
  const agent = agents[agentId];
  const room = rooms[roomId];
  if (agent && !agent.departed) {
    selected = { ...agent, eventId, agentId, label: `${robotById.get(agentId).name} · ${room.name}` };
  } else if (room) {
    selected = { ...room, eventId, roomId, label: `${room.name} · ${robotById.get(agentId).name} It's out.` };
  } else {
    selected = null;
  }
  selection.hidden = !selected;
  selection.textContent = selected?.label ?? '';
  roomMarker.hidden = !selected?.roomId;
  if (selected?.roomId) {
    roomMarker.style.setProperty('--x', `${selected.x}%`);
    roomMarker.style.setProperty('--y', `${selected.y}%`);
  }
  for (const [id, marker] of markers) marker.setAttribute('aria-pressed', String(id === selected?.agentId));
  updateSelectedRows();
  positionMap();
}

function positionMap() {
  office.classList.toggle('has-map-focus', Boolean(selected));
  map.classList.toggle('is-focused', Boolean(selected));
  if (!selected) {
    map.style.removeProperty('--map-x');
    map.style.removeProperty('--map-y');
    updateMarkerTabOrder();
    return;
  }
  const panel = byId('feed').getBoundingClientRect();
  office.style.setProperty('--map-gap', `${Math.ceil(panel.height) + 12}px`);
  office.style.setProperty('--map-inline-gap', `${Math.ceil(panel.width) + 22}px`);
  const width = mapViewport.clientWidth;
  const height = mapViewport.clientHeight;
  const outsidePanel = height < office.clientHeight;
  let aimY = height / 2 + 20;
  if (variant === 'mesa' && !outsidePanel) aimY += panel.height / 2;
  for (const [axis, frame, size, target, aim] of [
    ['x', width, map.offsetWidth, selected.x, width / 2],
    ['y', height, map.offsetHeight, selected.y, aimY],
  ]) {
    const maxShift = Math.max(0, (size - frame) / 2);
    const shift = Math.max(-maxShift, Math.min(maxShift, aim - frame / 2 - size * (target / 100 - .5)));
    map.style.setProperty(`--map-${axis}`, `${Math.round(shift)}px`);
  }
  updateMarkerTabOrder();
}

function updateMarkerTabOrder() {
  const area = mapViewport.getBoundingClientRect();
  const panel = byId('feed').getBoundingClientRect();
  for (const marker of markers.values()) {
    const rect = marker.getBoundingClientRect();
    const inside = rect.left >= area.left && rect.right <= area.right && rect.top >= area.top && rect.bottom <= area.bottom;
    const overlaps = rect.left < panel.right && rect.right > panel.left && rect.top < panel.bottom && rect.bottom > panel.top;
    marker.tabIndex = inside && !overlaps ? 0 : -1;
  }
}

function filterMap() {
  for (const [id, marker] of markers) marker.hidden = feed.hiddenAccounts.has(agents[id].account);
  if (selected?.agentId && feed.hiddenAccounts.has(agents[selected.agentId].account)) selectOnMap(null, null);
  updateMarkerTabOrder();
}

function createRow(event) {
  const row = byId('event-template').content.firstElementChild.cloneNode(true);
  const button = row.firstElementChild;
  const time = row.querySelector('time');
  const robot = robotById.get(event.agent);
  const room = rooms[event.room];
  const project = projects[event.project];
  const activity = activityTypes[event.kind];
  row.dataset.eventId = event.id;
  time.dateTime = new Date(event.at).toISOString();
  time.textContent = clock.format(event.at);
  row.querySelector('.event-name').textContent = robot.name;
  row.querySelector('.event-account').textContent = event.account;
  row.querySelector('.project-name').textContent = project.name;
  row.querySelector('.action-type').textContent = activity.label;
  row.querySelector('.action-detail').textContent = event.text;
  row.querySelector('.event-icon').dataset.icone = activity.icon;
  if (activity.attention) row.dataset.tone = 'alert';
  button.title = `${time.textContent} · ${robot.name} · ${project.name}\n${activity.label} · ${event.text}\nRoom on the map · ${room.name}`;
  button.addEventListener('click', () => selectOnMap(event.agent, event.room, event.id));
  paintFace(row.querySelector('.event-face'), event.agent);
  paintRowIcons(row);
  return row;
}

function updateSelectedRows() {
  for (const [id, row] of rows) row.firstElementChild.setAttribute('aria-pressed', String(id === selected?.eventId));
}

function syncRows(events) {
  const ids = new Set(events.map(event => event.id));
  for (const [id, row] of rows) {
    if (ids.has(id)) continue;
    if (row.contains(document.activeElement)) scroller.focus({ preventScroll: true });
    row.remove();
    rows.delete(id);
  }
  let next = list.firstElementChild;
  for (const event of events) {
    let row = rows.get(event.id);
    if (!row) {
      row = createRow(event);
      rows.set(event.id, row);
    }
    if (row === next) next = next.nextElementSibling;
    else list.insertBefore(row, next);
  }
  updateSelectedRows();
}

function render({ follow = false } = {}) {
  office.dataset.variant = variant;
  office.dataset.open = feed.open;
  toggle.setAttribute('aria-expanded', String(feed.open));
  byId('feed-title').textContent = variants[variant];
  byId('feed-body').hidden = !feed.open;
  byId('signal').hidden = variant !== 'mesa';
  const latest = feed.latest;
  const author = latest && robotById.get(latest.agent).name;
  const summary = latest ? `${activityTypes[latest.kind].label} · ${latest.text}` : 'No visible events';
  byId('ticker').textContent = latest ? `${author} · ${summary}` : summary;
  if (latest?.id !== signalId) {
    signalId = latest?.id;
    byId('signal-text').textContent = summary;
    byId('signal-agent').textContent = latest ? `${author} · ${projects[latest.project].name}` : '';
    byId('signal-face').hidden = !latest;
    if (latest) paintFace(byId('signal-face'), latest.agent);
  }
  const events = feed.visible;
  if (feed.open) {
    syncRows(events);
    if (follow) scroller.scrollTop = scroller.scrollHeight;
  }
  const empty = byId('empty');
  empty.hidden = events.length > 0;
  empty.textContent = feed.hiddenAccounts.size ? 'No events from the selected accounts.' : 'The events show up here as soon as they arrive.';
  byId('follow-state').dataset.paused = feed.paused;
  byId('follow-state').textContent = feed.paused ? 'Pause Reading' : 'Tracking';
  const count = feed.newCount;
  resume.hidden = !feed.paused || count === 0;
  resume.textContent = count === 1 ? 'View 1 novo evento' : `Ver ${count > 99 ? '99+' : count} novos eventos`;
}

function setOpen(open) {
  feed.open = open;
  feed.hovering = feed.readingHistory = false;
  feed.follow();
  render({ follow: open });
  paintControls();
  positionMap();
}

function setVariant(value) {
  const previousTop = scroller.scrollTop;
  const firstVisible = feed.readingHistory && [...list.children].find(row => row.offsetTop + row.offsetHeight > previousTop);
  variant = value;
  for (const button of document.querySelectorAll('button[data-variant]')) button.setAttribute('aria-pressed', String(button.dataset.variant === variant));
  render({ follow: !feed.readingHistory });
  if (firstVisible) scroller.scrollTop = firstVisible.offsetTop;
  positionMap();
}

function setTheme(theme) {
  root.dataset.theme = theme;
  for (const button of document.querySelectorAll('[data-theme-choice]')) button.setAttribute('aria-pressed', String(button.dataset.themeChoice === theme));
  paintControls();
}

function sendDemoEvent() {
  const follow = feed.receive([demoEvent(cursor++)]);
  render({ follow });
}

function setPlayback(running) {
  clearInterval(playback);
  playback = running ? setInterval(sendDemoEvent, 1600) : 0;
  play.textContent = running ? 'Pause' : 'Play sound';
  play.setAttribute('aria-pressed', String(running));
}

function resetDemo() {
  setPlayback(false);
  feed = new ActivityFeed();
  cursor = firstLiveIndex;
  for (const checkbox of document.querySelectorAll('.accounts input')) checkbox.checked = true;
  feed.receive(Array.from({ length: firstLiveIndex }, (_, index) => demoEvent(index)));
  selectOnMap(null, null);
  filterMap();
  setOpen(true);
}

scroller.addEventListener('pointerenter', event => {
  if (event.pointerType !== 'mouse') return;
  feed.hovering = true;
  render();
});
scroller.addEventListener('pointerleave', event => {
  if (event.pointerType !== 'mouse') return;
  feed.hovering = false;
  render({ follow: feed.follow() });
});
scroller.addEventListener('scroll', () => {
  if (!feed.open) return;
  feed.readingHistory = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight > 24;
  render({ follow: feed.follow() });
}, { passive: true });
resume.addEventListener('click', () => {
  feed.hovering = feed.readingHistory = false;
  toggle.focus({ preventScroll: true });
  feed.follow();
  render({ follow: true });
});
toggle.addEventListener('click', () => setOpen(!feed.open));
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && feed.open && byId('feed-body').contains(event.target)) {
    toggle.focus();
    setOpen(false);
  } else if (event.key === ']' && !event.repeat && !event.altKey && !event.ctrlKey && !event.metaKey) {
    setOpen(!feed.open);
  }
});

for (const checkbox of document.querySelectorAll('.accounts input')) {
  checkbox.addEventListener('change', () => {
    if (checkbox.checked) feed.hiddenAccounts.delete(checkbox.value);
    else feed.hiddenAccounts.add(checkbox.value);
    filterMap();
    render({ follow: !feed.paused });
  });
}
for (const button of document.querySelectorAll('button[data-variant]')) button.addEventListener('click', () => setVariant(button.dataset.variant));
for (const button of document.querySelectorAll('[data-theme-choice]')) button.addEventListener('click', () => setTheme(button.dataset.themeChoice));
byId('centre').addEventListener('click', () => selectOnMap(null, null));
byId('emit').addEventListener('click', sendDemoEvent);
byId('reset').addEventListener('click', resetDemo);
play.addEventListener('click', () => setPlayback(!playback));
new ResizeObserver(positionMap).observe(office);

renderMap();
resetDemo();
setVariant(variant);
setTheme(params.get('tema') === 'dia' ? 'dia' : 'noite');
