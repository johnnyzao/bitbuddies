// The chat center in its own browser tab: a sidebar with the live sessions per project and the
// conversation beside it. The office stream keeps both tabs in step; approvals stay where they are.
import { ownerAccess } from '../net/access';
import { openNamedTab } from './chat-window-link';
import type { AgentInfo } from '../../../shared/types';
import { tr } from '../../../shared/i18n';
import { createAvatar, updateAvatar } from './avatar';
import { ChatCompletionBell } from './chat-completion-bell';
import { chatWindowChanges, readChatWindow, type ChatWindowSubscription } from './chat-window-model';
import { attachScrollbar } from './component-motion';
import type { UiComponent, UiContext } from './context';
import { h, iconButton, setAttr, setHidden, setText, setTitle } from './dom';
import { formatClock } from './format';
import { ICONS, type IconKey } from './icons';
import { OfficeLinkIndicator } from './office-link-indicator';
import { INTELLIGENCE_CENTER_ICON } from './office-menu-art';
import { teamOffice, teamRole, teamSeat } from './intelligence-hierarchy';
import { currentAgentActivity, statusLabel } from './model';
import { providerOf } from './provider';
import { updateUsagePortrait } from './usage-portrait';
import { createStatusDot, updateStatusDot } from './widgets';
import './chat-window.css';

export interface ChatWindowActions {
  newChat(): void;
  syncNewChat(): void;
  history(): void;
  intelligence(): void;
  completionSound?(): void;
  openOffice(): void;
  current(): string | null;
  open(id: string): void;
}

const ease = 'cubic-bezier(.2,.8,.2,1)';

type Row = { el: HTMLButtonElement; avatar: HTMLElement; dot: HTMLElement; engine: HTMLElement; title: HTMLElement; meta: HTMLElement; time: HTMLElement };

function icon(key: IconKey): HTMLElement {
  const mark = h('span', { class: 'ui-chat-window__icon', attrs: { 'aria-hidden': 'true' } });
  mark.innerHTML = ICONS[key];
  return mark;
}

function navItem(mark: HTMLElement, label: string, click: () => void): HTMLButtonElement {
  return h('button', { type: 'button', class: 'ui-chat-window__nav-item bb-press', on: { click } }, mark, h('span', { text: label }));
}

export class ChatWindow implements UiComponent {
  readonly el: HTMLElement;
  private readonly list = h('div', { class: 'ui-chat-window__list', attrs: { id: 'chat-sessions' } });
  private readonly quotas = h('div', { class: 'ui-chat-window__quotas', role: 'group', attrs: { 'aria-label': tr('Filter sessions by subscription') } });
  private readonly clearFilter = h('button', {
    class: 'ui-chat-window__clear', type: 'button', text: tr('All subscriptions'), hidden: true,
    title: tr('Show all subscriptions'), on: { click: () => this.selectSubscription() },
  });
  private readonly emptyMessage = h('p', { role: 'status' });
  private readonly resetFilters = h('button', {
    class: 'ui-chat-window__reset', type: 'button', on: { click: () => {
      this.query = this.searchInput.value = '';
      this.selectSubscription();
    } },
  });
  private readonly empty = h('div', { class: 'ui-chat-window__none' }, this.emptyMessage, this.resetFilters);
  private readonly foot: HTMLElement;
  private readonly searchBox: HTMLElement;
  private readonly searchInput: HTMLInputElement;
  private readonly completionBell: ChatCompletionBell;
  private readonly connection = new OfficeLinkIndicator(true);
  private readonly rows = new Map<string, Row>();
  private readonly closed = new Set<string>();
  private statuses = new Map<string, AgentInfo['status']>();
  private shape = '';
  private query = '';
  private subscriptionId?: string;

  constructor(private readonly ctx: UiContext, private readonly actions: ChatWindowActions) {
    this.searchInput = h('input', { type: 'search', attrs: { placeholder: tr('Search conversations'), 'aria-label': tr('Search conversations') } });
    this.searchInput.addEventListener('input', () => { this.query = this.searchInput.value; ctx.invalidate(); });
    this.searchInput.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      this.toggleSearch(false);
    });
    this.searchBox = h('div', { class: 'ui-chat-window__search', hidden: true }, h('label', { class: 'bb-field' }, this.searchInput));
    const newChat = navItem(icon('newAgent'), tr('New chat'), () => { this.toggleSidebar(false); actions.newChat(); });
    const intelligence = h('span', { class: 'ui-chat-window__icon', attrs: { 'aria-hidden': 'true' } });
    intelligence.innerHTML = INTELLIGENCE_CENTER_ICON;
    const nav = h('nav', { class: 'ui-chat-window__nav', attrs: { 'aria-label': tr('Chats') } },
      newChat,
      navItem(icon('search'), tr('Search'), () => this.toggleSearch()),
      ctx.store.mock || ownerAccess() ? navItem(intelligence, tr('Intelligence Center'), () => {
        this.toggleSidebar(false); actions.intelligence();
      }) : null,
      !ctx.store.mock && ownerAccess() ? navItem(icon('overview'), tr('Project Center'), () => {
        this.toggleSidebar(false);
        openNamedTab('bitbuddies-projects', '/?view=projects');
      }) : null,
      navItem(icon('office'), tr('Open the office'), () => { this.toggleSidebar(false); actions.openOffice(); }),
      navItem(icon('clock'), tr('History'), () => { this.toggleSidebar(false); actions.history(); }));
    const mark = h('img', { class: 'ui-chat-window__mark', attrs: { src: import.meta.env.BASE_URL + 'assets/brand/bitbuddies/icon-32.png', width: '32', height: '32', alt: '' } });
    this.completionBell = new ChatCompletionBell(ctx.root, id => {
      this.toggleSidebar(false);
      this.actions.open(id);
    }, ctx.announce, actions.completionSound, ctx.signal);
    const head = h('div', { class: 'ui-chat-window__head' }, mark,
      h('div', { class: 'ui-chat-window__identity' }, h('strong', { text: tr('Chats') }), this.connection.el),
      this.completionBell.el,
      iconButton(ICONS.close, tr('Close'), () => this.toggleSidebar(false), 'ui-chat-window__close'));
    const scroll = h('div', { class: 'ui-chat-window__scroll' }, this.list);
    const frame = attachScrollbar(scroll, tr('Sessions'));
    const lifetime = 'signal' in ctx && ctx.signal instanceof AbortSignal ? ctx.signal : undefined;
    lifetime?.addEventListener('abort', frame.dispose, { once: true });
    this.foot = h('div', { class: 'ui-chat-window__foot' },
      h('div', { class: 'ui-chat-window__foot-head' }, h('h3', { text: tr('Subscriptions') }), this.clearFilter), this.quotas);
    this.el = h('aside', { class: 'ui-chat-window', attrs: { 'aria-label': tr('Sessions') } }, head, nav, this.searchBox, frame.el, this.foot);

    this.el.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return;
      if (this.subscriptionId) {
        event.stopPropagation();
        this.selectSubscription();
      } else if (this.ctx.root.classList.contains('is-chat-sessions-open')) {
        event.stopPropagation();
        this.toggleSidebar(false);
      }
    });
  }

  toggleSidebar(open: boolean): void {
    this.ctx.root.classList.toggle('is-chat-sessions-open', open);
    if (open) this.el.querySelector<HTMLButtonElement>('.ui-chat-window__nav-item')?.focus();
    else this.completionBell.close();
  }

  focusSearch(): void { this.toggleSearch(true); }

  private selectSubscription(id?: string): void {
    if (id === undefined) this.quotas.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus({ preventScroll: true });
    this.subscriptionId = id === this.subscriptionId ? undefined : id;
    this.list.parentElement?.scrollTo(0, 0);
    this.ctx.invalidate();
    this.list.animate?.([{ opacity: 0, transform: 'translateX(-6px)' }, { opacity: 1, transform: 'none' }], { duration: 170, easing: ease });
  }

  render(): void {
    const office = this.ctx.store.snapshot;
    this.connection.update(this.ctx.store.connection, !!office?.meta.demo);
    const reading = readChatWindow(teamOffice(office, this.ctx.intelligenceRun), this.query, this.ctx.now(), this.ctx.prefs.hiddenAccounts, this.subscriptionId);
    const active = reading.activeSubscription;
    if (office) this.subscriptionId = active?.id;
    const groups: { id: string; label: string; attention?: boolean; agents: { agent: AgentInfo; sub: boolean }[] }[] = [];
    if (reading.attention.length) groups.push({ id: 'attention', label: tr('Needs you'), attention: true, agents: reading.attention.map(agent => ({ agent, sub: false })) });
    for (const project of reading.projects) {
      groups.push({ id: project.id, label: project.name, agents: project.nodes.flatMap(node => [{ agent: node.agent, sub: false }, ...node.subs.map(agent => ({ agent, sub: true }))]) });
    }

    const shape = groups.map(group => `${group.id}:${this.closed.has(group.id)}:${group.agents.map(entry => [entry.agent.id, entry.sub].join(':')).join(',')}`).join('|');
    const seen = new Set<string>();
    if (shape !== this.shape) {
      this.shape = shape;
      this.list.replaceChildren(...groups.map(group => this.group(group.id, group.label, group.agents.length, !!group.attention,
        group.agents.map(({ agent, sub }) => this.row(`${group.id}/${agent.id}`, agent.id, sub).el))));
    }
    const current = this.actions.current();
    for (const group of groups) {
      for (const { agent } of group.agents) {
        const key = `${group.id}/${agent.id}`;
        seen.add(key);
        this.paintRow(this.rows.get(key), agent, current);
      }
    }
    for (const key of this.rows.keys()) if (!seen.has(key)) this.rows.delete(key);
    if (!groups.length) {
      const query = this.query.trim();
      const text = active
        ? query ? tr('No sessions for {0} match “{1}”.', [active.label, query]) : tr('No open sessions for {0}.', [active.label])
        : query ? tr('No conversation matches the search.') : office ? tr('No agent in the office right now.') : tr('Connecting to the office…');
      setText(this.emptyMessage, text);
      setHidden(this.resetFilters, !active);
      setText(this.resetFilters, query ? tr('Clear search and filter') : tr('Show all subscriptions'));
      if (this.empty.parentNode !== this.list) this.list.replaceChildren(this.empty);
    }

    this.paintQuotas(reading.subscriptions);
    this.actions.syncNewChat();
    if (office) this.completionBell.render(office.agents, this.ctx.prefs.hiddenAccounts);
    this.playChanges(office?.agents ?? []);
  }

  private toggleSearch(open = this.searchBox.hidden): void {
    setHidden(this.searchBox, !open);
    if (open) {
      this.searchInput.focus();
      this.searchBox.animate?.([{ opacity: 0, transform: 'translateY(-4px)' }, { opacity: 1, transform: 'none' }], { duration: 160, easing: ease });
    } else if (this.query) {
      this.query = this.searchInput.value = '';
      this.ctx.invalidate();
    }
  }

  private group(id: string, label: string, count: number, attention: boolean, rows: HTMLElement[]): HTMLElement {
    const closed = this.closed.has(id);
    const chevron = icon(closed ? 'chevronRight' : 'chevronDown');
    const head = h('button', {
      type: 'button', class: 'ui-chat-window__group-head',
      attrs: { 'aria-expanded': String(!closed) },
      on: { click: () => { if (this.closed.has(id)) this.closed.delete(id); else this.closed.add(id); this.ctx.invalidate(); } },
    }, chevron, h('span', { class: 'ui-chat-window__group-name', text: label }), h('span', { class: 'ui-chat-window__count', text: String(count) }));
    const body = h('div', { class: 'ui-chat-window__rows', hidden: closed }, ...rows);
    return h('section', { class: 'ui-chat-window__group' + (attention ? ' is-attention' : '') }, head, body);
  }

  private row(key: string, id: string, sub: boolean): Row {
    const existing = this.rows.get(key);
    if (existing) {
      existing.el.classList.toggle('is-sub', sub);
      return existing;
    }
    const avatar = h('span', { class: 'ui-chat-window__avatar' });
    const dot = createStatusDot();
    const title = h('strong', { class: 'ui-chat-window__title' });
    const meta = h('span', { class: 'ui-chat-window__meta' });
    const time = h('span', { class: 'ui-chat-window__time' });
    const el = h('button', {
      type: 'button', class: 'ui-chat-window__row' + (sub ? ' is-sub' : ''),
      on: { click: () => {
        this.toggleSidebar(false);
        if (el.dataset.team === 'open') this.actions.intelligence();
        else this.actions.open(id);
      } },
    }, avatar, h('span', { class: 'ui-chat-window__text' }, title, h('span', { class: 'ui-chat-window__line' }, dot, meta)), time);
    const engine = h('span', { class: 'ui-chat-window__engine', attrs: { 'aria-hidden': 'true' } });
    dot.after(engine);
    const row = { el, avatar, dot, engine, title, meta, time };
    this.rows.set(key, row);
    return row;
  }

  private paintRow(row: Row | undefined, agent: AgentInfo, current: string | null): void {
    if (!row) return;
    const size = row.el.classList.contains('is-sub') ? 'xs' : 'sm';
    if (!row.avatar.firstChild) row.avatar.append(createAvatar(agent, size));
    else updateAvatar(row.avatar.firstChild as HTMLElement, agent, size);
    const name = agent.title?.trim() || agent.name;
    setText(row.title, name);
    setTitle(row.el, currentAgentActivity(agent)?.text.trim() || name);
    updateStatusDot(row.dot, agent.status);
    const provider = providerOf(agent);
    if (row.engine.dataset.provider !== provider) {
      row.engine.dataset.provider = provider;
      row.engine.replaceChildren();
      updateUsagePortrait(row.engine, row.engine, provider);
    }
    const seat = teamSeat(agent);
    if (seat?.pending || seat?.orchestrator) row.el.dataset.team = 'open';
    else delete row.el.dataset.team;
    setText(row.meta, [teamRole(agent) ?? agent.name, statusLabel(agent.status)].join(' · '));
    setText(row.time, agent.lastEventAt > 0 ? formatClock(agent.lastEventAt, false) : '');
    setAttr(row.el, 'aria-current', agent.id === current ? 'true' : null);
    row.el.classList.toggle('is-ended', agent.status === 'offline' || agent.status === 'done');
  }

  private paintQuotas(subscriptions: readonly ChatWindowSubscription[]): void {
    setHidden(this.foot, !subscriptions.length);
    setHidden(this.clearFilter, this.subscriptionId === undefined);
    const shape = JSON.stringify(subscriptions.map(item => item.id));
    if (this.quotas.dataset.shape !== shape) {
      this.quotas.dataset.shape = shape;
      this.quotas.replaceChildren(...subscriptions.map(({ id }) => {
        const mark = h('span', { class: 'ui-chat-window__engine', attrs: { 'aria-hidden': 'true' } });
        return h('button', {
          class: 'ui-chat-window__quota bb-press', type: 'button', attrs: { 'aria-controls': this.list.id },
          on: { click: () => {
            this.selectSubscription(id);
            mark.animate?.([{ transform: 'scale(1)' }, { offset: .4, transform: 'scale(1.22)' }, { transform: 'scale(1)' }], { duration: 200, easing: ease });
          } },
        }, mark, h('strong'), h('small'));
      }));
    }
    subscriptions.forEach((item, index) => {
      const row = this.quotas.children[index] as HTMLElement | undefined;
      if (!row) return;
      const [mark, label, used] = Array.from(row.children) as HTMLElement[];
      if (mark.dataset.provider !== item.provider) {
        mark.dataset.provider = item.provider;
        mark.replaceChildren();
        updateUsagePortrait(row, mark, item.provider);
      }
      setText(label, item.label);
      setText(used, item.used === undefined ? '—' : `${item.used}%`);
      const selected = this.subscriptionId === item.id;
      setAttr(row, 'aria-pressed', String(selected));
      const usage = item.used === undefined ? item.label
        : item.window === 'fiveHour' ? tr('{0}: {1}% of the five-hour window used', [item.label, item.used])
        : tr('{0}: {1}% of the weekly window used', [item.label, item.used]);
      setTitle(row, usage + ' · ' + (selected ? tr('Show all subscriptions') : tr('Filter by account')));
    });
  }

  /** Gestures for changes made elsewhere: a short amber nudge for a new request, an ice flash for an arrival. */
  private playChanges(agents: readonly AgentInfo[]): void {
    const { alerted, arrived } = chatWindowChanges(this.statuses, agents);
    this.statuses = new Map(agents.map(agent => [agent.id, agent.status]));
    for (const id of alerted) this.flash(this.rows.get(`attention/${id}`)?.el, 'amber');
    for (const id of arrived) {
      const row = [...this.rows.entries()].find(([key]) => key.endsWith(`/${id}`) && !key.startsWith('attention/'))?.[1];
      this.flash(row?.el, 'ice');
    }
  }

  private flash(row: HTMLElement | undefined, color: 'amber' | 'ice'): void {
    if (!row?.isConnected || typeof row.animate !== 'function') return;
    row.animate([
      { transform: 'translateX(-10px)', opacity: 0 }, { offset: .6, transform: 'translateX(3px)', opacity: 1 }, { transform: 'none', opacity: 1 },
    ], { duration: 280, easing: ease, fill: 'backwards' });
    const glow = h('span', { class: `ui-chat-window__flash is-${color}`, attrs: { 'aria-hidden': 'true' } });
    row.append(glow);
    const fade = glow.animate([{ opacity: .9 }, { opacity: 0 }], { duration: 640, delay: 120, easing: 'steps(5,end)', fill: 'both' });
    fade.finished.then(() => glow.remove(), () => glow.remove());
  }
}
