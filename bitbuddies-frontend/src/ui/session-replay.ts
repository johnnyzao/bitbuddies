import { hash32 } from '../../../shared/hash';
import { intlLocale, tr } from '../../../shared/i18n';
import { bitbuddiesAppearance as appearanceFromSeed } from '../art/character/cast';
import { officeCharacterSprite } from '../art/office-portraits';
import type { Pose } from '../art/api';
import { attachRangeMotion, ChoiceMenu } from './component-motion';
import { h } from './dom';
import { PopupShell } from './popup-shell';
import { replaySessions, type ReplayArchive, type ReplayEvent, type SessionReplay } from './session-replay-model';
import './session-replay.css';

const EVENT_INTERVAL = 1250;

function poseFor(event: ReplayEvent): Pose {
  switch (event.kind) {
    case 'Question for the user':
    case 'Approval requested': return 'raise_hand';
    case 'Agent response': return 'talk';
    case 'Reading files': return 'read';
    case 'Writing files':
    case 'Files updated': return 'type';
    default: return 'stand';
  }
}

export function createSessionReplay() {
  const date = new Intl.DateTimeFormat(intlLocale(), { dateStyle: 'medium', timeStyle: 'medium' });
  let sessions: SessionReplay[] = [];
  let current: SessionReplay | undefined;
  let position = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let request: AbortController | undefined;
  let painted: ReplayEvent | undefined;

  const title = h('h2', { text: tr("Session replay"), attrs: { id: 'session-replay-title' } });
  const close = h('button', { type: 'button', text: tr("Close"), attrs: { autofocus: true }, on: { click: () => shell.close() } });
  const choices = new ChoiceMenu('session-replay-select', tr("Session"), [], (value) => {
    const picked = sessions[Number(value)];
    if (picked) selectSession(picked);
  });
  const picker = h('div', { class: 'session-replay-picker' }, h('span', { text: tr("Session") }), choices.el);
  const message = h('p', { class: 'session-replay-message', role: 'status' });
  const actor = h('div', { class: 'session-replay-portrait', attrs: { 'aria-hidden': 'true' } });
  const event = h('div', { class: 'session-replay-event', attrs: { 'aria-live': 'polite', 'aria-atomic': 'true' } });
  const frame = h('div', { class: 'session-replay-frame' }, actor, event);
  const seek = h('input', {
    type: 'range', attrs: { min: '0', step: '1', 'aria-label': tr("Replay position") },
    on: { input: () => jump(Number(seek.value)) },
  });
  const count = h('span', { class: 'session-replay-count' });
  const syncRangeMotion = attachRangeMotion(seek, count);
  const previous = h('button', { type: 'button', text: tr("Previous"), on: { click: () => jump(position - 1) } });
  const next = h('button', { type: 'button', text: tr("Continue"), on: { click: () => jump(position + 1) } });
  const play = h('button', { type: 'button', class: 'session-replay-play', on: { click: togglePlayback } });
  const controls = h('div', { class: 'session-replay-controls' }, previous, play, next);
  const player = h('div', { class: 'session-replay-player', hidden: true },
    picker, frame, h('div', { class: 'session-replay-progress' }, seek, count), controls);
  const dialog = h('dialog', { class: 'session-replay', attrs: { 'aria-labelledby': title.id } },
    h('header', {}, title, close), message, player);
  const shell = new PopupShell(dialog, () => shell.close());
  dialog.addEventListener('keydown', e => e.stopPropagation());
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    request?.abort();
    stop();
    current = undefined;
    painted = undefined;
    sessions = [];
    actor.replaceChildren();
    event.replaceChildren();
    choices.close(false, true);
    choices.setOptions([]);
  });

  function stop() {
    clearTimeout(timer);
    timer = undefined;
  }

  function render() {
    if (!current) return;
    const active = current.events[position];
    const last = current.events.length - 1;
    const step = tr("Event {0} of {1}", [position + 1, last + 1]);
    seek.max = String(last);
    seek.value = String(position);
    seek.disabled = last === 0;
    seek.setAttribute('aria-valuetext', step);
    syncRangeMotion();
    count.textContent = step;
    previous.disabled = position === 0;
    next.disabled = position === last;
    play.disabled = last === 0;
    play.textContent = timer !== undefined ? tr("Pause") : position === last ? tr("Play again") : tr("Play");
    event.setAttribute('aria-live', timer === undefined ? 'polite' : 'off');
    if (active === painted) return;
    painted = active;
    const appearance = appearanceFromSeed(hash32(current.actor.id), { sub: Boolean(current.actor.parent) });
    const sprite = officeCharacterSprite({ appearance, dir: 'down', pose: poseFor(active), frame: 0 });
    const portrait = h('canvas', { attrs: { width: sprite.canvas.width, height: sprite.canvas.height } });
    portrait.getContext('2d')?.drawImage(sprite.canvas, 0, 0);
    actor.replaceChildren(portrait);
    const label = active.kind === 'Approval confirmed' ? tr("Approval confirmed")
      : active.kind === 'Denial confirmed' ? tr("Denial confirmed")
      : active.kind === 'Response received' ? tr("Response received")
      : active.kind === 'Question dismissed' ? tr("Question dismissed") : active.kind;
    frame.classList.toggle('has-intervention', active.confirmed);
    event.replaceChildren(
      h('div', { class: 'session-replay-step' },
        h('time', { text: date.format(active.at), attrs: { datetime: active.time } }),
        active.confirmed ? h('span', { class: 'session-replay-intervention', text: tr("Intervention") }) : null,
        h('strong', { text: label }),
        active.detail ? h('p', { text: active.detail }) : null),
    );
  }

  function selectSession(session: SessionReplay) {
    current = session;
    jump(0);
  }

  function jump(index: number) {
    stop();
    position = index;
    render();
  }

  function advance() {
    if (!current || !dialog.open) return;
    position++;
    timer = position < current.events.length - 1 ? setTimeout(advance, EVENT_INTERVAL) : undefined;
    render();
  }

  function togglePlayback() {
    if (!current || current.events.length < 2) return;
    if (timer !== undefined) stop();
    else {
      if (position === current.events.length - 1) position = 0;
      timer = setTimeout(advance, EVENT_INTERVAL);
    }
    render();
  }

  return {
    async open() {
      if (dialog.open) return;
      stop();
      request?.abort();
      const controller = new AbortController();
      request = controller;
      if (!dialog.isConnected) document.body.append(dialog);
      player.hidden = true;
      message.hidden = false;
      message.textContent = tr("Loading recordings…");
      shell.show();
      try {
        const response = await fetch('/api/bitbuddies/office/snapshot', { cache: 'no-store', signal: controller.signal });
        if (!response.ok) throw new Error(String(response.status));
        const archive = await response.json() as ReplayArchive;
        if (controller.signal.aborted || !dialog.open) return;
        if (!archive.ready) throw new Error('not ready');
        sessions = replaySessions(archive);
        if (!sessions.length) {
          message.textContent = tr("There are no session events to replay.");
          return;
        }
        choices.setOptions(
          sessions.map(({ actor }, index) => ({
            value: String(index),
            label: `${actor.project} · ${actor.account ?? actor.provider} · ${actor.id.slice(-6)}`,
          })),
          '0',
        );
        message.hidden = true;
        player.hidden = false;
        selectSession(sessions[0]);
      } catch {
        if (!controller.signal.aborted && dialog.open) message.textContent = tr("Could not load the recordings.");
      }
    },
  };
}
