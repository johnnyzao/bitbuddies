import { ActivityFeed, VISIBLE_LIMIT } from './feed.mjs';

const clock = new Intl.DateTimeFormat('pt-PT', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const actionIcons = new Map([
  ['Files updated', 'em-execucao'], ['Reading files', 'escritorio'],
  ['Listing files', 'escritorio'], ['Command completed', 'concluido'],
  ['Turn completed', 'concluido'], ['Subagent completed the task', 'concluido'],
  ['Delegation', 'revisao'], ['Subagent started', 'revisao'],
]);

function node(tag, className, text = '') {
  const el = document.createElement(tag);
  el.className = className;
  el.textContent = text;
  return el;
}

function icon(name) {
  const canvas = node('canvas', 'journal-icon');
  canvas.width = canvas.height = 16;
  canvas.dataset.icone = name;
  canvas.setAttribute('aria-hidden', 'true');
  return canvas;
}

function projectEvent(session, event, index = 0, sequence = null) {
  return {
    id: JSON.stringify([session.id, event.time, event.offset ?? null, event.part ?? 0, event.kind]),
    sequence,
    offset: event.offset ?? index,
    at: Date.parse(event.time),
    time: event.time,
    kind: event.kind,
    detail: event.detail,
    account: session.account ?? session.provider,
    project: session.project,
    agent: session.id,
    session,
  };
}

function eventsFrom(snapshot) {
  if (Array.isArray(snapshot.journal)) {
    return snapshot.journal.map(({ session, event, sequence }) => projectEvent(session, event, 0, sequence))
      .filter(event => Number.isFinite(event.at));
  }
  return snapshot.recent.flatMap(session => session.activity.map((event, index) => projectEvent(session, event, index)))
    .filter(event => Number.isFinite(event.at)).sort((a, b) =>
    a.at - b.at || a.agent.localeCompare(b.agent) || a.offset - b.offset,
  ).slice(-VISIBLE_LIMIT);
}

export function createActivityJournal({ portrait, name, select, sessionLabel }) {
  let shownProjects = new Set();
  let mountedProjects = new Set();
  let liveAgents = new Set();
  let search = '';
  let active = false;
  let previousSnapshot;
  let lastSequence = null;
  let archived = [];
  let historySnapshot = null;
  let historyPage = 0;
  const rows = new Map();
  const matches = event => shownProjects.has(event.project) &&
    (!search || [event.project, event.kind, event.detail ?? '', event.account, name(event.session), sessionLabel(event.session)]
      .some(text => text.toLocaleLowerCase('pt-PT').includes(search)));
  const feed = new ActivityFeed(matches);

  const el = node('section', 'journal');
  el.setAttribute('aria-label', 'Activity log');
  const toggle = node('button', 'journal-toggle');
  toggle.type = 'button';
  toggle.setAttribute('aria-controls', 'journal-body');
  const emblem = icon('atividade');
  const ticker = node('small', 'journal-ticker');
  toggle.append(emblem, node('strong', '', 'Activity log'), ticker, node('span', 'journal-chevron'));
  const body = node('div', 'journal-body');
  body.id = 'journal-body';
  const controls = node('div', 'journal-accounts');
  const accounts = node('label', '', 'Conta');
  const account = node('select', '');
  accounts.append(account);
  const historyButton = node('button', 'journal-history-toggle', 'History');
  historyButton.type = 'button';
  historyButton.setAttribute('aria-pressed', 'false');
  controls.append(accounts, historyButton);
  const pages = node('div', 'journal-pages');
  const earlier = node('button', '', 'Older');
  const later = node('button', '', 'Mais recentes');
  earlier.type = later.type = 'button';
  pages.append(earlier, later);
  const scroll = node('div', 'journal-scroll');
  scroll.tabIndex = 0;
  scroll.setAttribute('role', 'region');
  scroll.setAttribute('aria-label', 'Recent events');
  const list = node('ol', 'journal-events');
  const empty = node('p', 'journal-empty', 'No activity to show.');
  scroll.append(list, empty);
  const footer = node('div', 'journal-footer');
  const state = node('span', 'journal-state');
  const resume = node('button', 'journal-resume');
  resume.type = 'button';
  footer.append(state, resume);
  body.append(controls, pages, scroll, footer);
  el.append(toggle, body);

  function createRow(event) {
    const row = node('li', 'journal-event');
    const button = node('button', 'journal-row');
    button.type = 'button';
    const time = node('time', 'journal-time', clock.format(event.at));
    time.dateTime = event.time;
    const author = node('span', 'journal-author');
    const authorText = node('span', 'journal-author-text');
    authorText.append(node('strong', '', name(event.session)), node('small', '', event.account));
    author.append(portrait(event.session), authorText);
    const project = node('span', 'journal-project');
    const projectIcon = icon('escritorio');
    project.append(projectIcon, node('span', '', event.project));
    const action = node('span', 'journal-action');
    const alert = /falhou|interrompid|recusad/.test(event.kind);
    const actionIcon = icon(alert ? 'bloqueado' : actionIcons.get(event.kind) ?? 'atividade');
    const summary = node('span', '', event.kind);
    if (event.detail) summary.append(node('small', 'journal-detail', event.detail));
    action.append(actionIcon, summary);
    button.append(time, node('span', 'journal-marker'), author, project, action);
    button.addEventListener('click', () => select(event.session));
    row.append(button);
    return { row, button, projectIcon, actionIcon };
  }

  function paintIcon(canvas) {
    const color = getComputedStyle(canvas).color;
    if (typeof drawSampleIcon === 'function' && canvas.dataset.color !== color) {
      drawSampleIcon(canvas, color, 1);
      canvas.dataset.color = color;
    }
  }

  function syncRows(events) {
    const ids = new Set(events.map(event => event.id));
    for (const [id, current] of rows) {
      if (ids.has(id)) continue;
      if (current.button === document.activeElement) scroll.focus({ preventScroll: true });
      current.row.remove();
      rows.delete(id);
    }
    let next = list.firstElementChild;
    for (const event of events) {
      let current = rows.get(event.id);
      if (!current) {
        current = createRow(event);
        rows.set(event.id, current);
      }
      const currentAgent = liveAgents.has(event.agent);
      const currentRoom = mountedProjects.has(event.project);
      current.button.disabled = !currentRoom;
      current.button.title = currentAgent ? 'Find agent on map' : currentRoom ? 'Locate room on map' : 'Room\'s closed.';
      if (current.row === next) next = next.nextElementSibling;
      else list.insertBefore(current.row, next);
      paintIcon(current.projectIcon);
      paintIcon(current.actionIcon);
    }
  }

  function render(follow = false) {
    if (!active) return;
    toggle.setAttribute('aria-expanded', String(feed.open));
    body.hidden = !feed.open;
    ticker.hidden = feed.open;
    const latest = feed.latest;
    ticker.textContent = latest ? `${name(latest.session)} · ${latest.kind}` : 'No activity to show';
    paintIcon(emblem);
    if (!feed.open) return;
    const available = historySnapshot?.filter(event => matches(event) && !feed.hiddenAccounts.has(event.account));
    if (available) historyPage = Math.min(historyPage, Math.max(0, Math.ceil(available.length / VISIBLE_LIMIT) - 1));
    const end = available ? available.length - historyPage * VISIBLE_LIMIT : 0;
    const events = available ? available.slice(Math.max(0, end - VISIBLE_LIMIT), end) : feed.visible;
    pages.hidden = !available || available.length <= VISIBLE_LIMIT;
    earlier.disabled = !available || end <= VISIBLE_LIMIT;
    later.disabled = !historyPage;
    historyButton.setAttribute('aria-pressed', String(Boolean(available)));
    historyButton.textContent = available ? 'Go back to direct' : 'History';
    syncRows(events);
    empty.hidden = events.length > 0;
    if (follow) scroll.scrollTop = scroll.scrollHeight;
    state.textContent = available ? 'Checking history' : feed.paused ? 'Pause Reading' : 'Tracking';
    const count = feed.newCount;
    resume.hidden = !feed.paused || !count;
    resume.textContent = count === 1 ? 'View 1 novo evento' : `Ver ${count > 99 ? '99+' : count} novos eventos`;
  }

  function pauseOff() {
    historySnapshot = null;
    feed.hovering = feed.readingHistory = false;
    feed.follow();
  }

  toggle.addEventListener('click', () => {
    feed.open = !feed.open;
    pauseOff();
    render(feed.open);
  });
  account.addEventListener('change', () => {
    feed.hiddenAccounts.clear();
    if (account.value) {
      for (const option of account.options) {
        if (option.value && option.value !== account.value) feed.hiddenAccounts.add(option.value);
      }
    }
    render(!feed.paused);
  });
  historyButton.addEventListener('click', () => {
    if (historySnapshot) {
      pauseOff();
      render(true);
    } else {
      historySnapshot = archived;
      historyPage = 0;
      feed.readingHistory = true;
      render();
      scroll.scrollTop = 0;
    }
  });
  for (const [button, delta] of [[earlier, 1], [later, -1]]) {
    button.addEventListener('click', () => {
      historyPage += delta;
      render();
      scroll.scrollTop = 0;
    });
  }
  body.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    toggle.focus({ preventScroll: true });
    toggle.click();
  });
  scroll.addEventListener('pointerenter', event => {
    if (event.pointerType !== 'mouse') return;
    feed.hovering = true;
    render();
  });
  scroll.addEventListener('pointerleave', event => {
    if (event.pointerType !== 'mouse') return;
    feed.hovering = false;
    render(feed.follow());
  });
  scroll.addEventListener('scroll', () => {
    if (!active || !feed.open || historySnapshot) return;
    feed.readingHistory = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight > 24;
    render(feed.follow());
  }, { passive: true });
  new ResizeObserver(() => {
    if (active && feed.open && !feed.paused) scroll.scrollTop = scroll.scrollHeight;
  }).observe(scroll);
  resume.addEventListener('click', () => {
    toggle.focus({ preventScroll: true });
    pauseOff();
    render(true);
  });

  return {
    el,
    show(value) {
      const query = value.trim().toLocaleLowerCase('pt-PT');
      const follow = !active || (search !== query && !feed.paused);
      active = true;
      search = query;
      render(follow);
    },
    hide() {
      if (!active) return;
      active = false;
      pauseOff();
    },
    update(snapshot, mounted) {
      if (snapshot === previousSnapshot) {
        render();
        return;
      }
      previousSnapshot = snapshot;
      shownProjects = new Set(snapshot.projects.filter(project => project.visible).map(project => project.id));
      mountedProjects = new Set(mounted.map(project => project.id));
      liveAgents = new Set(mounted.flatMap(project => project.sessions.map(session => session.id)));
      if (!snapshot.ready) return;
      archived = eventsFrom(snapshot);
      const newest = archived.at(-1)?.sequence;
      if (newest != null && lastSequence != null && newest < lastSequence) {
        feed.clear();
        lastSequence = null;
      }
      const incoming = newest == null || lastSequence == null ? archived.slice(-VISIBLE_LIMIT)
        : archived.filter(event => event.sequence > lastSequence);
      if (newest != null) lastSequence = newest;
      const currentAccount = account.value;
      const labels = ['', ...new Set([...archived.map(event => event.account), ...mounted.flatMap(room => room.sessions.map(session => session.account ?? session.provider))])];
      if (labels.join('\n') !== [...account.options].map(option => option.value).join('\n')) {
        account.replaceChildren(...labels.map(value => {
          const option = node('option', '', value || 'Todas');
          option.value = value;
          return option;
        }));
        account.value = labels.includes(currentAccount) ? currentAccount : '';
        account.dispatchEvent(new Event('change'));
      }
      render(feed.receive(incoming));
    },
  };
}
