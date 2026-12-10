import type { OfficeSnapshot, RecentSession } from '../../../shared/types';
import { intlLocale, tr } from '../../../shared/i18n';
import { access } from '../net/access';
import type { UiComponent, UiContext } from './context';
import { h, iconButton, setAttr, setHidden, setText, setTitle } from './dom';
import { calendarDayDiff, formatClock, formatDateTime, normalizeSearch, plural, shortPath } from './format';
import { ICONS } from './icons';
import { attachScrollbar } from './component-motion';
import { PopupShell } from './popup-shell';
import { isCodex } from './provider';
import { sessionKey, sessionProjectName, TERMINAL_UNAVAILABLE_HINT, type TerminalControl } from './terminal';
import { createAccountChip, updateAccountChip } from './widgets';

export const HISTORY_URL = '/api/sessions/recent';

const asRecord = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const text = (value: unknown) => typeof value === 'string' && value.trim() ? value : undefined;
const number = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : undefined;
const mostRecentFirst = (left: RecentSession, right: RecentSession) => right.lastAt - left.lastAt;
const midnight = (at: number) => new Date(at).setHours(0, 0, 0, 0);

function decodeSession(value: unknown): RecentSession[] {
  const { account, sessionId, lastAt, project, projectDir, title, firstAt, size, agentId, provider, open, dot, changedFiles } = asRecord(value);
  const who = text(account);
  const id = text(sessionId);
  const changedAt = number(lastAt);
  if (!who || !id || changedAt === undefined) return [];
  const label = text(title);
  const path = text(project);
  const start = number(firstAt);
  const active = open === true ? text(agentId) : undefined;
  const origin = asRecord(dot);
  const dotName = text(origin.name);
  const dotRequest = text(origin.requestId);
  const files = Array.isArray(changedFiles) ? changedFiles.slice(0, 12).map(text).filter(file => file !== undefined) : [];
  return [{
    account: who,
    sessionId: id,
    lastAt: changedAt,
    size: number(size) ?? 0,
    projectDir: text(projectDir) ?? '',
    open: open === true,
    ...(provider === 'codex' || provider === 'antigravity' ? { provider } : {}),
    ...(label && { title: label }),
    ...(path && { project: path }),
    ...(start !== undefined && { firstAt: start }),
    ...(active && { agentId: active }),
    ...(files.length > 0 && { changedFiles: files }),
    ...(dotName && dotRequest && { dot: { name: dotName, requestId: dotRequest } }),
  }];
}

export function parseRecentSessions(raw: unknown): RecentSession[] {
  const records = asRecord(raw).sessions;
  return Array.isArray(records) ? records.flatMap(decodeSession).sort(mostRecentFirst) : [];
}

export function filterSessions(
  sessions: readonly RecentSession[], query: string, accountLabel: (id: string) => string = id => id,
): RecentSession[] {
  const search = normalizeSearch(query);
  if (!search) return Array.from(sessions);
  const terms = new Set(search.split(/\s+/));
  return sessions.filter(session => {
    const words = [session.title, session.project, session.projectDir, accountLabel(session.account), session.provider, session.dot?.name];
    const index = normalizeSearch(words.join(' '));
    for (const term of terms) if (!index.includes(term)) return false;
    return true;
  });
}

const dayFormat = new Intl.DateTimeFormat(intlLocale(), { weekday: 'short', day: '2-digit', month: 'short' });
export function dayLabel(at: number, now: number): string {
  switch (calendarDayDiff(at, now)) {
    case 0: return tr("Today");
    case -1: return tr("Yesterday");
    default: {
      const label = dayFormat.format(at);
      return label[0].toUpperCase() + label.slice(1);
    }
  }
}

export interface SessionDay {
  key: number;
  label: string;
  sessions: RecentSession[];
}

export function groupSessionsByDay(sessions: readonly RecentSession[], now: number): SessionDay[] {
  const groups: SessionDay[] = [];
  for (const session of Array.from(sessions).sort(mostRecentFirst)) {
    const key = midnight(session.lastAt);
    const previous = groups.at(-1);
    if (previous?.key === key) previous.sessions.push(session);
    else groups.push({ key, label: dayLabel(key, now), sessions: [session] });
  }
  return groups;
}

export function formatSize(bytes: number): string {
  const kib = bytes / 1024;
  return kib < 1024
    ? Math.max(1, Math.round(kib)) + ' KB'
    : (kib / 1024).toFixed(1).replace('.', ',') + ' MB';
}

type HistoryState = { kind: 'loading' | 'ready' } | { kind: 'error'; message: string };

export class HistoryDialog implements UiComponent {
  readonly el: HTMLDialogElement;
  readonly button: HTMLButtonElement;
  private readonly shell: PopupShell;
  private readonly search: HTMLInputElement;
  private readonly statusLabel = h('span');
  private readonly retry: HTMLButtonElement;
  private readonly status: HTMLElement;
  private readonly list = h('div', { class: 'ui-hist__list', attrs: { 'aria-label': tr("Recent sessions") } });
  private readonly count = h('p', { class: 'ui-hist__foot' });
  private sessions: RecentSession[] = [];
  private rows = new Map<string, { element: HTMLButtonElement; session: RecentSession }>();
  private state: HistoryState = { kind: 'loading' };
  private request?: AbortController;
  private painted?: { snapshot: OfficeSnapshot | null; query: string; date: number; sessions: RecentSession[] };

  constructor(private readonly ctx: UiContext, private readonly terminal: Pick<TerminalControl, 'openSession'>) {
    const title = tr("Session history");
    this.button = iconButton(ICONS.clock, title, () => this.toggle(), 'ui-hist-btn');
    this.button.setAttribute('aria-haspopup', 'dialog');
    this.button.setAttribute('aria-controls', 'ui-history');
    this.button.setAttribute('aria-expanded', 'false');
    this.search = h('input', {
      class: 'ui-search__input', type: 'search',
      attrs: {
        placeholder: tr("Search by title, project or account"),
        'aria-label': tr("Find a session by name, project folder or account"),
        autocomplete: 'off', spellcheck: 'false',
      },
    });
    this.retry = h('button', {
      class: 'ui-link-btn', type: 'button', text: tr("Try again"), hidden: true, on: { click: () => void this.load() },
    });
    this.status = h('p', { class: 'ui-hist__state', role: 'status' }, this.statusLabel, this.retry);
    const glyph = h('span', { class: 'ui-search__icon', attrs: { 'aria-hidden': 'true' } });
    glyph.innerHTML = ICONS.search;
    const listScroll = attachScrollbar(this.list, title);
    this.el = h('dialog', {
      class: 'ui-dialog ui-hist',
      attrs: { 'aria-labelledby': 'ui-history-title', id: 'ui-history' },
    },
    h('div', { class: 'ui-dialog__head' }, h('h2', { text: title, attrs: { id: 'ui-history-title' } }), iconButton(ICONS.close, tr("Close history"), () => this.hide(), 'ui-icon-btn--sm')),
    h('p', { class: 'ui-hist__hint', text: tr("Find sessions from any account over the past week. Select a result to read its conversation.") }),
    h('label', { class: 'ui-search ui-hist__search bb-field' }, glyph, this.search), this.status, listScroll.el, this.count);

    this.shell = new PopupShell(this.el, () => this.hide());
    this.el.addEventListener('close', () => {
      this.request?.abort();
      this.reflectVisibility();
    });
    this.search.addEventListener('input', () => this.paint());
    this.search.addEventListener('keydown', event => this.handleSearchKey(event));
    this.list.addEventListener('keydown', event => this.handleListKey(event));
    this.list.addEventListener('click', event => {
      const key = (event.target as Element).closest<HTMLElement>('[data-session]')?.dataset.session;
      const row = key ? this.rows.get(key) : undefined;
      if (!row || !this.available) return;
      this.shell.close(true);
      this.terminal.openSession(row.session);
    });
  }

  get isOpen(): boolean {
    return this.el.open;
  }

  private get available(): boolean {
    return this.ctx.store.snapshot?.meta.terminal === true && !this.ctx.store.mock && access().terminal;
  }

  toggle(): void {
    if (this.isOpen) {
      this.hide();
      return;
    }
    if (!this.available) {
      this.ctx.announce(TERMINAL_UNAVAILABLE_HINT + '.');
      return;
    }
    this.shell.show();
    this.reflectVisibility();
    this.search.focus();
    this.search.select();
    void this.load();
  }

  hide(): void {
    this.shell.close();
  }

  render(): void {
    const available = this.available;
    const title = available ? tr("Session history") : tr("Session history: {0}", [TERMINAL_UNAVAILABLE_HINT]);
    setAttr(this.button, 'aria-label', title);
    setAttr(this.button, 'aria-disabled', available ? null : 'true');
    setTitle(this.button, available ? tr("Session history (last 7 days)") : TERMINAL_UNAVAILABLE_HINT);
    this.button.classList.toggle('is-disabled', !available);
    if (this.isOpen && available) this.paint();
    else if (!available) this.hide();
  }

  private reflectVisibility(): void {
    const open = this.isOpen;
    this.button.classList.toggle('is-on', open);
    this.button.setAttribute('aria-expanded', String(open));
  }

  private async load(): Promise<void> {
    this.request?.abort();
    const request = new AbortController();
    this.request = request;
    this.state = { kind: this.sessions.length ? 'ready' : 'loading' };
    this.paint();
    try {
      const response = await fetch(HISTORY_URL, { headers: { Accept: 'application/json' }, signal: request.signal });
      if (request.signal.aborted) return;
      if (response.ok) {
        const sessions = parseRecentSessions(await response.json());
        if (request.signal.aborted) return;
        this.sessions = sessions;
        this.state = { kind: 'ready' };
      } else {
        this.state = { kind: 'error', message: response.status === 403
          ? TERMINAL_UNAVAILABLE_HINT + '.' : tr("Couldn't load the history.") };
      }
    } catch {
      if (request.signal.aborted) return;
      this.state = { kind: 'error', message: tr("Couldn't reach the server.") };
    }
    if (this.isOpen) this.paint();
  }

  private paint(): void {
    const now = this.ctx.now();
    const snapshot = this.ctx.store.snapshot;
    const query = this.search.value.trim();
    const date = midnight(now);
    const previous = this.painted;
    if (previous?.snapshot !== snapshot || previous?.query !== query ||
        previous?.date !== date || previous?.sessions !== this.sessions) {
      this.paintRows(now, query);
      this.painted = { snapshot, query, date, sessions: this.sessions };
    }
    const error = this.state.kind === 'error';
    const message = this.state.kind === 'error' ? this.state.message
      : this.state.kind === 'loading' ? tr("Loading sessions…")
      : this.sessions.length === 0 ? tr("No sessions in the last 7 days.")
      : this.rows.size === 0 ? tr("No sessions found for “{0}”.", [query])
      : '';
    setText(this.statusLabel, message);
    setHidden(this.status, !message);
    setHidden(this.retry, !error);
    const total = plural(this.sessions.length, tr("session"), tr("sessions"));
    setText(this.count, query ? tr("{0} of {1}", [this.rows.size, total]) : total);
    setHidden(this.count, this.sessions.length === 0);
  }

  private paintRows(now: number, query: string): void {
    const focused = (this.el.ownerDocument.activeElement as HTMLElement | null)?.dataset.session;
    const findAccount = (id: string) => {
      const account = this.ctx.account(id);
      return account ? [account.name, account.short].join(' ') : id;
    };
    const filtered = filterSessions(this.sessions, query, findAccount);
    const fragment = this.el.ownerDocument.createDocumentFragment();
    this.rows = new Map();
    for (const { label, sessions } of groupSessionsByDay(filtered, now)) {
      const section = h('section', { class: 'ui-hist__day', attrs: { 'aria-label': label } },
        h('h3', { class: 'ui-hist__day-label', text: label }));
      for (const session of sessions) {
        const key = sessionKey(session.account, session.sessionId);
        const element = this.createRow(session, now);
        element.dataset.session = key;
        this.rows.set(key, { element, session });
        section.append(element);
      }
      fragment.append(section);
    }
    this.list.replaceChildren(fragment);
    if (focused) this.rows.get(focused)?.element.focus();
  }

  private createRow(session: RecentSession, now: number): HTMLButtonElement {
    const { account: id, project: path, projectDir, firstAt, lastAt, agentId, size } = session;
    const account = this.ctx.account(id);
    const accountName = account?.name ?? id;
    const logo = createAccountChip('sm');
    const codex = isCodex(session);
    const live = session.open && agentId !== undefined && !!this.ctx.agent(agentId);
    const title = session.title?.trim() || tr("Untitled session");
    const project = sessionProjectName(session);
    const clock = formatClock(lastAt, false);
    const metadata = [
      codex ? h('span', { class: 'ui-prov ui-prov--xs', text: 'Codex' }) : null,
      h('span', { class: 'ui-hist__project', text: project }),
      h('span', { class: 'ui-hist__time', text: clock }),
      session.dot ? h('span', { class: 'ui-hist__dot', text: tr("Requested by your Dot · {0}", [session.dot.name]) }) : null,
      live ? h('span', { class: 'ui-hist__live', text: tr("open") }) : null,
    ];
    updateAccountChip(logo, account, id, session.provider);
    const details = h('span', { class: 'ui-hist__text' },
      h('span', { class: 'ui-hist__title', text: title }),
      h('span', { class: 'ui-hist__meta' }, ...metadata));
    const sameDay = firstAt !== undefined && calendarDayDiff(firstAt, lastAt) === 0;
    const times = firstAt === undefined ? formatDateTime(lastAt)
      : [formatDateTime(firstAt), sameDay ? clock : formatDateTime(lastAt)].join(' → ');
    const when = live ? tr("open") : tr("last activity {0} at {1}", [dayLabel(lastAt, now).toLowerCase(), clock]);
    const hint = live ? tr("Open the live terminal for this session") : tr("Read the transcript of a finished session");
    return h('button', {
      type: 'button', class: live ? 'ui-hist__item is-live' : 'ui-hist__item',
      title: [title, shortPath(path ?? projectDir), [accountName + (codex ? ' (Codex)' : ''), times, formatSize(size)].join(' · '), hint].join('\n'),
      attrs: { 'aria-label': [title, project, accountName, ...(codex ? ['Codex'] : []),
        ...(session.dot ? [tr("Requested by your Dot · {0}", [session.dot.name])] : []), when].join(', ') },
    }, logo, details);
  }

  private handleSearchKey(event: KeyboardEvent): void {
    const first = this.rows.values().next().value?.element;
    if (event.key === 'ArrowDown') first?.focus();
    else if (event.key === 'Enter') first?.click();
    else if (event.key === 'Escape' && this.search.value) {
      event.stopPropagation();
      this.search.value = '';
      this.paint();
    } else return;
    event.preventDefault();
  }

  private handleListKey(event: KeyboardEvent): void {
    const items = Array.from(this.rows.values(), row => row.element);
    const current = items.indexOf(this.el.ownerDocument.activeElement as HTMLButtonElement);
    if (current === -1) return;
    const last = items.length - 1;
    let next: HTMLElement;
    switch (event.key) {
      case 'ArrowUp': next = current === 0 ? this.search : items[current - 1]; break;
      case 'ArrowDown': next = items[Math.min(last, current + 1)]; break;
      case 'Home': next = items[0]; break;
      case 'End': next = items[last]; break;
      default: return;
    }
    event.preventDefault();
    next.focus();
  }
}
