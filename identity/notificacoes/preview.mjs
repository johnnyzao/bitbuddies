import { drawRobotPortrait, robots } from '../assets/agents/concept/sprites-escritorio/robots.js';
import { EXIT_MS, LIFETIME, noticesAt, timeLeft } from './avisos.mjs';

const samples = {
  info: { level: 'info', agent: 'bitbuddies', icon: 'em-execucao', label: 'Information', message: 'updated the map.' },
  success: { level: 'success', agent: 'lume', icon: 'concluido', label: 'Done', message: 'finished the tests.' },
  warn: { level: 'warn', agent: 'arco', icon: 'bloqueado', label: 'Blocked', message: 'He lost his connection to the terminal.' },
  alert: { level: 'alert', agent: 'latina', icon: 'em-espera', label: 'Waiting', message: 'Waiting for permission to open the terminal.' },
  permission: { level: 'alert', agent: 'latina', icon: 'em-espera', label: 'Waiting', message: 'He asked permission to run the tests.' },
  review: { level: 'info', agent: 'austral', icon: 'revisao', label: 'In review', message: 'left the map ready for review.' },
};
const opening = ['warn', 'alert', 'success', 'info'].map(key => ({
  type: 'push', sample: samples[key], at: 0,
}));
const BASE_DURATION = 12_000;
const root = document.documentElement;
const list = document.querySelector('#notices');
const template = document.querySelector('#notice-template');
const play = document.querySelector('#play');
const replay = document.querySelector('#replay');
const speed = document.querySelector('#speed');
const timeline = document.querySelector('#timeline');
const time = document.querySelector('#time');
const resolve = document.querySelector('#resolve');
const sampleForm = document.querySelector('#sample');
const formatTime = new Intl.NumberFormat('pt-PT', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const views = new Map();
let events = [...opening];
let playhead = 0;
let duration = BASE_DURATION;
let frameId = 0;
let lastFrame = 0;

function drawAvatar(canvas, robot) {
  drawRobotPortrait(canvas, robots.indexOf(robot), 3);
}

function createView(notice) {
  const slot = template.content.firstElementChild.cloneNode(true);
  const card = slot.querySelector('.notice');
  const icon = slot.querySelector('.status-icon');
  const close = slot.querySelector('.close');
  const robot = robots.find(robot => robot.id === notice.agent);
  card.dataset.level = notice.level;
  slot.dataset.noticeId = notice.id;
  slot.querySelector('.status-label').textContent = notice.label;
  slot.querySelector('.message strong').textContent = robot.name;
  slot.querySelector('.message-text').textContent = ' ' + notice.message;
  close.setAttribute('aria-label', 'Close warning of ' + robot.name);
  icon.dataset.icone = notice.icon;
  drawSampleIcon(icon, '', 1);
  drawAvatar(slot.querySelector('.avatar'), robot);

  close.addEventListener('click', () => {
    if (document.activeElement === close) play.focus();
    dispatch({ type: 'close', id: notice.id });
  });
  card.addEventListener('pointerenter', event => {
    if (event.pointerType === 'mouse') dispatch({ type: 'pause', id: notice.id });
  });
  card.addEventListener('pointerleave', event => {
    if (event.pointerType === 'mouse') dispatch({ type: 'resume', id: notice.id });
  });

  return { slot, card, count: slot.querySelector('.count'), fill: slot.querySelector('.countdown-fill') };
}

function paintNotice(view, notice) {
  const { slot, card, count, fill } = view;
  const leaving = notice.dismissedAt !== null;
  if (slot.inert !== leaving) {
    slot.inert = leaving;
    slot.classList.toggle('is-leaving', leaving);
  }
  const remaining = timeLeft(notice, notice.dismissedAt ?? playhead);
  const fraction = Number.isFinite(remaining) ? Math.min(1, remaining / LIFETIME[notice.level]) : 1;
  fill.style.transform = 'scaleX(' + fraction + ')';
  count.hidden = notice.repeats < 2;
  if (!count.hidden && count.textContent !== '×' + notice.repeats) count.textContent = '×' + notice.repeats;

  if (leaving) {
    const phase = (playhead - notice.dismissedAt) / EXIT_MS;
    const fade = Math.min(1, phase / 0.6);
    const space = Math.max(0, (1 - phase) / 0.4);
    card.style.transform = 'translateX(' + Math.round(24 * fade) + 'px)';
    card.style.opacity = 1 - fade;
    if (phase > 0.6) {
      slot.style.height = card.offsetHeight * space + 'px';
      slot.style.marginBlockStart = 8 * space + 'px';
    }
  } else {
    card.style.removeProperty('transform');
    card.style.removeProperty('opacity');
  }
  if (!leaving || playhead - notice.dismissedAt <= EXIT_MS * 0.6) {
    slot.style.removeProperty('height');
    slot.style.removeProperty('margin-block-start');
  }
}

function render() {
  const notices = noticesAt(events, playhead);
  const visibleIds = new Set(notices.map(notice => notice.id));
  for (const [id, view] of views) {
    if (visibleIds.has(id)) continue;
    view.slot.remove();
    views.delete(id);
  }

  let next = list.firstElementChild;
  for (const notice of notices.toReversed()) {
    let view = views.get(notice.id);
    if (!view) {
      view = createView(notice);
      views.set(notice.id, view);
    }
    if (view.slot !== next) list.insertBefore(view.slot, next);
    paintNotice(view, notice);
    next = view.slot.nextElementSibling;
  }

  resolve.disabled = !notices.some(notice => notice.level === 'alert' && notice.agent === 'latina' && notice.dismissedAt === null);
  timeline.max = duration;
  timeline.value = Math.round(playhead);
  const label = formatTime.format(playhead / 1_000) + ' s';
  if (time.textContent !== label) {
    time.textContent = label;
    timeline.setAttribute('aria-valuetext', label);
  }
}

function dispatch(event) {
  // Ignore pointer entries on cards without counting or already leaving.
  if (event.type === 'pause' || event.type === 'resume') {
    const notice = noticesAt(events, playhead).find(notice => notice.id === event.id);
    if (!notice || notice.dismissedAt !== null) return;
    if (event.type === 'pause' && !Number.isFinite(notice.deadline)) return;
    if (event.type === 'resume' && notice.pausedFor === null) return;
  }

  events = events.filter(previous => previous.at <= playhead);
  events.push({ ...event, at: playhead });
  const deadlines = noticesAt(events, playhead)
    .filter(notice => notice.dismissedAt === null && Number.isFinite(notice.deadline))
    .map(notice => notice.deadline);
  const end = Math.max(playhead, ...deadlines) + EXIT_MS;
  duration = Math.max(duration, Math.ceil(end / 1_000) * 1_000);
  render();
}

function tick(now) {
  const next = playhead + (now - lastFrame) * Number(speed.value);
  if (next >= duration && noticesAt(events, playhead).some(notice => notice.dismissedAt === null && notice.pausedFor !== null)) {
    duration += 5_000;
  }
  playhead = Math.min(next, duration);
  lastFrame = now;
  render();
  if (playhead < duration) frameId = requestAnimationFrame(tick);
  else stop();
}

function start() {
  if (frameId) return;
  lastFrame = performance.now();
  frameId = requestAnimationFrame(tick);
  play.textContent = 'Pause';
}

function stop() {
  cancelAnimationFrame(frameId);
  frameId = 0;
  play.textContent = 'Play sound';
}

function restart() {
  stop();
  events = [...opening];
  playhead = 0;
  duration = BASE_DURATION;
  render();
  start();
}

function init() {
  play.addEventListener('click', () => {
    if (frameId) stop();
    else if (playhead >= duration) restart();
    else start();
  });
  replay.addEventListener('click', restart);
  timeline.addEventListener('input', () => {
    stop();
    playhead = Number(timeline.value);
    render();
  });
  sampleForm.addEventListener('submit', event => {
    event.preventDefault();
    dispatch({ type: 'push', sample: samples[sampleForm.elements.notice.value] });
  });
  resolve.addEventListener('click', () => dispatch({ type: 'resolve', agent: 'latina' }));

  const params = new URLSearchParams(location.search);
  const themes = [...document.querySelectorAll('[data-theme-choice]')];
  function setTheme(value) {
    root.dataset.theme = value;
    for (const button of themes) button.setAttribute('aria-pressed', button.dataset.themeChoice === value);
  }
  setTheme(params.get('tema') === 'dia' ? 'dia' : 'noite');
  for (const button of themes) {
    button.addEventListener('click', () => {
      setTheme(button.dataset.themeChoice);
      params.set('tema', button.dataset.themeChoice);
      history.replaceState(null, '', '?' + params);
    });
  }
  render();
}

// The icon's canonical renderer is available after loading the board.
if (document.readyState === 'complete') init();
else window.addEventListener('load', init, { once: true });
