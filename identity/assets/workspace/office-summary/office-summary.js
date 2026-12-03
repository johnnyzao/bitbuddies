const number = new Intl.NumberFormat('pt-PT');
const portraitRoot = '/identity/assets/agents/portraits/';
const connectionLabels = {
  connecting: 'A ligar', open: 'Local Connection', reconnecting: 'Reconnecting', closed: 'No connection',
};
const foregroundWait = 10_000;
const attentionLabels = { permission: 'asks for permission', question: 'He asked a question.' };

function backgroundOwner(session, sessions) {
  const visited = new Set([session.id]);
  for (let id = session.parent; id && !visited.has(id); ) {
    visited.add(id);
    const parent = sessions.get(id);
    if (parent?.status === 'shell' && !parent.shells?.length) return id;
    id = parent?.parent;
  }
  return session.id;
}

export function summarizeOffice(projects, now = Date.now()) {
  const byWaitAge = (a, b) => (a.status_since ?? a.updated_at) - (b.status_since ?? b.updated_at) || a.id.localeCompare(b.id);
  const rooms = projects.map(project => ({
    ...project,
    sessions: project.sessions.filter(session => session.status !== 'offline' && session.status !== 'departing'),
  }));
  const sessions = rooms.flatMap(project => project.sessions);
  const byId = new Map(sessions.map(session => [session.id, session]));
  const waiting = sessions.filter(session => session.status === 'waiting').sort(byWaitAge);
  const background = new Map();
  for (const session of sessions) {
    const jobs = session.shells?.filter(job => job.background);
    if (!jobs?.length) continue;
    const owner = backgroundOwner(session, byId);
    background.set(owner, (background.get(owner) ?? []).concat(jobs));
  }
  const shells = [];
  let working = 0;
  let nextShellAt = Infinity;
  for (const session of sessions) {
    let jobs = background.get(session.id) ?? [];
    if (session.status === 'working') {
      const foreground = (session.shells ?? []).filter(job => !job.background).map(job => ({
        ...job, started_at: Math.max(job.started_at, session.status_since ?? 0),
      })).filter(job => {
        const cutoff = job.started_at + foregroundWait;
        if (cutoff <= now) return true;
        nextShellAt = Math.min(cutoff, nextShellAt);
        return false;
      });
      if (!foreground.length) working++;
      jobs = jobs.concat(foreground);
    } else if (session.status === 'shell') {
      jobs = jobs.concat((session.shells ?? []).filter(job => !job.background));
    }
    if (!jobs.length && (session.status !== 'shell' || session.shells?.length)) continue;
    const clocks = jobs.some(job => !job.monitor) ? jobs.filter(job => !job.monitor) : jobs;
    const since = clocks.length ? Math.min(...clocks.map(job => job.started_at)) : session.status_since ?? session.updated_at;
    shells.push({ session, since, count: Math.max(1, jobs.length) });
  }
  shells.sort((a, b) => a.since - b.since || byWaitAge(a.session, b.session));
  return {
    rooms, waiting, shells, nextShellAt,
    counts: {
      rooms: rooms.length,
      agents: sessions.length,
      working,
      subagents: sessions.filter(session => session.parent && session.status !== 'done').length,
      waiting: waiting.length,
    },
  };
}

function nextRequest(waiting, selected) {
  const reported = waiting.filter(session => session.attention);
  if (!reported.length) return waiting[0];
  return reported[(reported.findIndex(session => session.id === selected) + 1) % reported.length];
}

export function createOfficeSummary(entry, actions) {
  const get = name => entry.querySelector(`#entry-${name}`);
  const trigger = entry.querySelector('#office-entry-button');
  const panel = entry.querySelector('#office-entry-summary');
  const roomList = get('rooms');
  let waiting = [];
  let shells = [];
  let selected;
  let roomsKey;
  let portraitKey;
  let rerender;

  function setText(node, text) {
    if (node.textContent !== text) node.textContent = text;
  }

  function setOpen(open, returnFocus = false) {
    trigger.setAttribute('aria-expanded', String(open));
    panel.hidden = !open;
    if (open) panel.scrollTop = 0;
    if (returnFocus) trigger.focus({ preventScroll: true });
  }

  function renderRooms(rooms, currentRoom) {
    const key = JSON.stringify(rooms.map(room => [room.id, room.sessions.length, room.closing]));
    if (roomsKey !== key) {
      roomsKey = key;
      const focused = roomList.contains(document.activeElement) ? document.activeElement.dataset.room : null;
      roomList.replaceChildren(...rooms.map(room => {
        const item = document.createElement('li');
        const button = document.createElement('button');
        const glyph = document.createElement('canvas');
        const name = document.createElement('strong');
        const count = document.createElement('small');
        button.type = 'button';
        button.dataset.room = room.id;
        glyph.className = 'doca-icon';
        glyph.dataset.icone = 'escritorio';
        glyph.width = glyph.height = 16;
        glyph.setAttribute('aria-hidden', 'true');
        name.textContent = name.title = room.id;
        count.textContent = room.closing ? 'Closing' : `${number.format(room.sessions.length)} ${room.sessions.length === 1 ? 'agente' : 'agentes'}`;
        button.append(glyph, name, count);
        item.append(button);
        return item;
      }));
      if (focused) {
        const control = Array.from(roomList.querySelectorAll('button')).find(button => button.dataset.room === focused);
        (control ?? get('close')).focus({ preventScroll: true });
      }
    }
    for (const button of roomList.querySelectorAll('button')) {
      button.setAttribute('aria-current', String(button.dataset.room === currentRoom));
    }
  }

  trigger.addEventListener('click', () => setOpen(panel.hidden));
  get('close').addEventListener('click', () => setOpen(false, true));
  document.addEventListener('pointerdown', event => {
    if (!panel.hidden && !entry.contains(event.target)) setOpen(false);
  });
  function locateRequest() {
    const request = nextRequest(waiting, selected);
    if (!request) return;
    setOpen(false, !panel.hidden);
    actions.session(request);
  }

  document.addEventListener('keydown', event => {
    if (!panel.hidden && event.key === 'Escape' && !event.defaultPrevented) {
      event.preventDefault();
      setOpen(false, true);
    }
    if (!entry.hidden && waiting.some(session => session.attention) && event.key.toLowerCase() === 'p'
      && !event.defaultPrevented && !event.altKey && !event.ctrlKey && !event.metaKey
      && !event.target.closest?.('input, textarea, select, [contenteditable], dialog')) {
      event.preventDefault();
      if (!event.repeat) locateRequest();
    }
  });
  roomList.addEventListener('click', event => {
    const button = event.target.closest('button[data-room]');
    if (!button) return;
    setOpen(false, true);
    actions.room(button.dataset.room);
  });
  get('locate-request').addEventListener('click', locateRequest);
  get('locate-shell').addEventListener('click', () => {
    if (!shells.length) return;
    const current = shells.findIndex(item => item.session.id === selected);
    setOpen(false, true);
    actions.session(shells[(current + 1) % shells.length].session);
  });
  for (const [button, mode] of [['dock', 'sessions'], ['activity', 'activity']]) {
    get(button).addEventListener('click', () => {
      setOpen(false, true);
      actions.panel(mode);
    });
  }

  function render(view) {
    const { own, connection, snapshot, projects, currentRoom, selectedId } = view;
    clearTimeout(rerender);
    entry.hidden = !own;
    if (!own) { setOpen(false); return; }

    selected = selectedId;
    const ready = snapshot.ready && connection === 'open';
    const now = Date.now();
    const summary = summarizeOffice(ready ? projects : [], now);
    if (Number.isFinite(summary.nextShellAt)) {
      rerender = setTimeout(() => render(view), Math.min(summary.nextShellAt - now + 1, 60_000));
    }
    ({ waiting, shells } = summary);
    const { rooms, counts } = summary;
    const signal = ready ? (waiting.length
      ? `${number.format(waiting.length)} ${waiting.length === 1 ? 'agent on standby' : 'Agents on hold.'}`
      : counts.working ? `${number.format(counts.working)} ${counts.working === 1 ? 'Agent in progress' : 'Agents in progress'}`
        : counts.agents ? `${number.format(counts.agents)} ${counts.agents === 1 ? 'Agent present' : 'Agents present'}` : 'No sessions')
      : connectionLabels[connection];
    setText(get('state'), signal);
    get('signal-icon').hidden = !waiting.length;
    for (const [metric, value] of Object.entries(counts)) setText(get(`${metric}-count`), ready ? number.format(value) : '—');
    get('waiting-count').toggleAttribute('data-alert', waiting.length > 0);
    get('shells-value').hidden = shells.length > 0;
    setText(get('shells-value'), ready ? '0' : '—');
    get('locate-shell').hidden = !shells.length;
    setText(get('locate-shell'), number.format(shells.reduce((count, wait) => count + wait.count, 0)));
    get('locate-shell').title = shells.slice(0, 6).map(wait => {
      const agent = actions.portrait(wait.session).name;
      const seconds = Math.max(0, Math.floor((now - wait.since) / 1000));
      return `${agent} · ${wait.count} ${wait.count === 1 ? 'shell' : 'shells'} · ${Math.floor(seconds / 60)} min ${seconds % 60} s`;
    }).join('\n');

    const request = nextRequest(waiting, selected);
    get('request').hidden = !request;
    const locate = get('locate-request');
    if (request?.attention) locate.setAttribute('aria-keyshortcuts', 'P');
    else locate.removeAttribute('aria-keyshortcuts');
    if (request) {
      const portrait = actions.portrait(request);
      const key = portrait.human ? `${request.id}:${portrait.signature}` : portrait.id;
      if (portraitKey !== key) {
        portraitKey = key;
        const image = portrait.human ? actions.portrait(request, true).canvas : document.createElement('img');
        if (!portrait.human) {
          image.src = `${portraitRoot}${portrait.id}.png`;
          image.alt = '';
        }
        get('portrait').replaceChildren(image);
      }
      setText(get('request-title'), `${portrait.name} ${attentionLabels[request.attention] ?? 'It\'s on hold'}`);
      setText(get('request-room'), `${request.project} · ${request.account ?? request.provider}`);
    }

    renderRooms(rooms, currentRoom);
    get('rooms-empty').hidden = rooms.length > 0;
    setText(get('rooms-empty'), ready ? 'There are no project rooms open yet.' : connectionLabels[connection]);
    get('connection').toggleAttribute('data-offline', connection !== 'open');
    setText(get('connection'), connectionLabels[connection]);
    get('version').hidden = !snapshot.version;
    if (snapshot.version) setText(get('version'), `BitBuddies v${snapshot.version}`);
  }
  return {
    focus() { trigger.focus({ preventScroll: true }); },
    render,
  };
}
