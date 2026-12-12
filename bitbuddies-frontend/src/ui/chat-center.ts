import { intlLocale, tr } from '../../../shared/i18n';
import type { AgentInfo, Provider, RecentSession } from '../../../shared/types';
import { createAvatar } from './avatar';
import { ConnectorFeed, connectorsSection, contextSection } from './chat-context';
import { attachScrollbar, ChoiceMenu, type ChoiceOption } from './component-motion';
import type { UiContext } from './context';
import { h, iconButton, setAttr, setHidden, setText } from './dom';
import { formatClock } from './format';
import { ICONS } from './icons';
import { teamOffice, teamRole, teamSeat } from './intelligence-hierarchy';
import { statusLabel } from './model';
import { PROVIDER_NAME, providerOf } from './provider';
import { readUsageCard } from './usage-card-model';
import { UsageCircuit } from './usage-circuit';
import { createChatEngineMark as providerMark } from './usage-portrait';
import { createStatusDot, updateStatusDot } from './widgets';

type SessionOption = ChoiceOption & { provider: Provider };
const count = new Intl.NumberFormat(intlLocale());

export class ChatEngineBadge {
  private readonly label = h('span');
  readonly el = h('span', { class: 'ui-chat__engine-badge', hidden: true }, this.label);
  private provider?: Provider;

  render(provider: Provider | undefined): void {
    if (provider === this.provider) return;
    this.provider = provider;
    setHidden(this.el, !provider);
    if (!provider) return;
    setText(this.label, PROVIDER_NAME[provider]);
    this.el.replaceChildren(providerMark(provider), this.label);
  }
}

class SessionChoice {
  readonly control: ChoiceMenu;
  private readonly triggerMark = h('span', { class: 'ui-chat__engine-slot' });
  private lastProvider?: Provider;
  private signature = '';

  constructor(id: string, label: string, onSelect: (id: string) => void) {
    this.control = new ChoiceMenu(id, label, [], onSelect, { stableSize: true });
    const value = this.control.trigger.firstElementChild!;
    const identity = h('span', { class: 'ui-chat__choice-label' });
    value.before(identity);
    identity.append(this.triggerMark, value);
  }

  render(options: SessionOption[], selected: string): void {
    const signature = JSON.stringify(options);
    if (signature !== this.signature) {
      this.signature = signature;
      this.control.setOptions(options, selected);
      Array.from(this.control.menu.children).forEach((item, index) => {
        const option = options[index];
        item.replaceChildren(providerMark(option.provider), h('span', { class: 'bb-choice__value', text: option.label }));
        const label = `${option.label} · ${PROVIDER_NAME[option.provider]}`;
        item.setAttribute('aria-label', label);
        item.setAttribute('title', label);
      });
    } else if (this.control.value !== selected) this.control.setValue(selected);
    const option = options.find(row => row.value === this.control.value);
    if (option?.provider !== this.lastProvider) {
      this.lastProvider = option?.provider;
      this.triggerMark.replaceChildren(...(option ? [providerMark(option.provider)] : []));
    }
    this.control.trigger.title = option ? `${option.label} · ${PROVIDER_NAME[option.provider]}` : '';
  }

  close(): void { this.control.close(false, true); }
}

export class ChatNavigation {
  readonly compact: HTMLElement;
  private readonly names: SessionChoice;
  private readonly sessions: SessionChoice;

  constructor(open: (id: string) => void) {
    this.names = new SessionChoice('chat-agent-options', tr('Choose an agent'), open);
    this.sessions = new SessionChoice('chat-session-options', tr('Choose a session'), open);
    this.compact = h('div', { class: 'ui-chat__compact' }, this.names.control.el, this.sessions.control.el);
  }

  render(peers: readonly AgentInfo[], live?: AgentInfo): void {
    const list = live && !peers.some(peer => peer.id === live.id) ? [...peers, live] : peers;
    const current = live?.id ?? '';
    const choices = list.map(agent => ({ value: agent.id, label: agent.name, provider: providerOf(agent) }));
    this.names.render(choices, current);
    this.sessions.render(choices.map((choice, index) => ({ ...choice, label: list[index].title?.trim() || choice.label })), current);
    setHidden(this.compact, !list.length);
  }

  escape(): boolean {
    const menu = [this.names, this.sessions].find(choice => choice.control.isOpen);
    if (!menu) return false;
    menu.control.close(true);
    return true;
  }

  close(): void { this.names.close(); this.sessions.close(); }
}

export class ChatMonitor {
  readonly el: HTMLElement;
  readonly button: HTMLButtonElement;
  private readonly body = h('div', { class: 'ui-chat__monitor-body' });
  private readonly close: HTMLButtonElement;
  private readonly quota = new UsageCircuit();
  private readonly modes: { wide: boolean; compact: boolean };
  private compact = false;
  private signature = '';
  private leaving?: HTMLElement;
  private transition?: Animation;
  private officeLink?: HTMLButtonElement;
  private reviewLink?: HTMLButtonElement;
  private revealing = false;
  private readonly connectors: ConnectorFeed;
  private connectorOwner?: string;

  constructor(private readonly ctx: UiContext, private readonly open: (id: string) => void, private readonly windowed = false) {
    this.modes = { wide: true, compact: false };
    const title = windowed ? tr('Session') : tr('Activity & team');
    this.button = iconButton(ICONS.sidebar, title, () => this.setOpen(!this.isOpen, true), 'ui-icon-btn--sm');
    this.close = iconButton(ICONS.close, tr('Close'), () => this.setOpen(false, true), 'ui-icon-btn--sm');
    this.el = h('aside', { class: 'ui-chat__monitor', attrs: { id: 'chat-monitor', 'aria-label': title } },
      h('div', { class: 'ui-chat__monitor-head' }, h('h2', { text: title }), this.close), attachScrollbar(this.body, title).el);
    this.button.setAttribute('aria-controls', this.el.id);
    this.connectors = new ConnectorFeed(() => ctx.invalidate(), () => ctx.store.mock);
  }

  /** Open the panel on the Context section, from the ring beside the composer. */
  reveal(): void {
    this.revealing = true;
    if (this.isOpen) this.ctx.invalidate();
    else this.setOpen(true, false);
  }

  private flushReveal(): void {
    if (!this.revealing) return;
    const target = this.body.querySelector<HTMLElement>('.ui-chat__context');
    if (!target) return;
    this.revealing = false;
    target.scrollIntoView({ block: 'start', behavior: 'smooth' });
    target.focus({ preventScroll: true });
    target.animate?.([{ outlineColor: 'var(--bitbuddies-color-action)' }, { outlineColor: 'transparent' }], { duration: 900, easing: 'ease-out' });
  }

  get isOpen(): boolean { return this.modes[this.compact ? 'compact' : 'wide']; }

  setLinks(office: HTMLButtonElement, review: HTMLButtonElement): void {
    this.officeLink = office;
    this.reviewLink = review;
  }

  layout(compact: boolean): void {
    this.cancelMotion();
    this.compact = compact;
    this.sync();
  }

  private setOpen(open: boolean, focus: boolean): void {
    this.cancelMotion();
    const motion = !matchMedia('(prefers-reduced-motion: reduce)').matches;
    const outgoing = !open && motion ? this.captureExit() : undefined;
    this.modes[this.compact ? 'compact' : 'wide'] = open;
    this.sync();
    if (open && motion) this.transition = this.el.animate?.([{ opacity: .65, translate: '10px 0' }, { opacity: 1, translate: '0 0' }], { duration: 190, easing: 'ease-out' });
    if (outgoing) {
      this.leaving = outgoing;
      const animation = this.transition = outgoing.animate([
        { opacity: 1, translate: '0 0' },
        { opacity: .84, translate: '1px 0', offset: .24 },
        { opacity: 0, translate: '4px 0' },
      ], { duration: 195, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'forwards' });
      animation.onfinish = () => { if (this.transition === animation) this.cancelMotion(); };
    }
    if (focus) (open ? this.close : this.button).focus({ preventScroll: true });
    this.ctx.invalidate();
  }

  cancelMotion(): void {
    this.transition?.cancel();
    this.transition = undefined;
    this.leaving?.remove();
    this.leaving = undefined;
  }

  private captureExit(): HTMLElement | undefined {
    const parent = this.el.parentElement;
    if (!parent || !this.el.animate) return;
    const box = this.el.getBoundingClientRect();
    const frame = parent.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const copy = this.el.cloneNode(true) as HTMLElement;
    copy.removeAttribute('id');
    copy.removeAttribute('aria-label');
    for (const child of copy.querySelectorAll('[id]')) child.removeAttribute('id');
    copy.setAttribute('aria-hidden', 'true');
    copy.inert = true;
    copy.classList.add('ui-chat__monitor-exit');
    Object.assign(copy.style, {
      inset: 'auto',
      left: `${box.left - frame.left}px`,
      top: `${box.top - frame.top}px`,
      width: `${box.width}px`,
      height: `${box.height}px`,
    });
    const source = this.el.querySelectorAll('canvas');
    copy.querySelectorAll('canvas').forEach((canvas, index) => {
      if (source[index]?.width && source[index].height) canvas.getContext('2d')?.drawImage(source[index], 0, 0);
    });
    parent.append(copy);
    const body = copy.querySelector<HTMLElement>('.ui-chat__monitor-body');
    if (body) body.scrollTop = this.body.scrollTop;
    return copy;
  }

  escape(): boolean {
    if (!this.isOpen || !(this.compact || this.windowed)) return false;
    this.setOpen(false, true);
    return true;
  }

  private sync(): void {
    setHidden(this.el, !this.isOpen);
    setAttr(this.button, 'aria-expanded', String(this.isOpen));
    this.button.classList.toggle('is-on', this.isOpen);
  }

  render(agent: AgentInfo | undefined, title: string, connection: string, archive?: RecentSession): void {
    if (!this.isOpen) return;
    this.paint(agent, title, connection, archive);
    this.flushReveal();
  }

  private replaceBody(owner: string | undefined, ...parts: HTMLElement[]): void {
    const same = !!owner && this.connectorOwner === owner;
    const open = same ? new Set(Array.from(this.body.querySelectorAll<HTMLDetailsElement>('.ui-chat__conn[open]'),
      row => row.dataset.connector)) : new Set<string | undefined>();
    const active = same && this.body.contains(document.activeElement) ? document.activeElement : null;
    const focused = active?.closest<HTMLElement>('.ui-chat__conn')?.dataset.connector;
    const contextFocused = active?.matches('.ui-chat__context');
    this.connectorOwner = owner;
    this.body.replaceChildren(...parts);
    if (contextFocused) this.body.querySelector<HTMLElement>('.ui-chat__context')?.focus({ preventScroll: true });
    for (const row of this.body.querySelectorAll<HTMLDetailsElement>('.ui-chat__conn')) {
      if (open.has(row.dataset.connector)) row.open = true;
      if (focused && focused === row.dataset.connector) row.querySelector('summary')?.focus({ preventScroll: true });
    }
  }

  private openPerson(person: AgentInfo): void {
    const seat = teamSeat(person);
    if (seat?.pending || seat?.orchestrator) this.ctx.openIntelligence?.();
    else this.open(person.id);
  }

  private paint(agent: AgentInfo | undefined, title: string, connection: string, archive?: RecentSession): void {
    const snapshot = this.ctx.store.snapshot;
    const accountId = agent?.account ?? archive?.account;
    const account = accountId && this.ctx.account(accountId) || undefined;
    const reading = account && readUsageCard(account, this.ctx.now());
    const seat = agent && teamSeat(agent);
    const actors = (seat ? teamOffice(snapshot, this.ctx.intelligenceRun) : snapshot)?.agents ?? [];
    const team = agent ? actors.filter(member => member.roomId === agent.roomId && (member.parentId === agent.id
      || seat?.orchestrator && member.id !== agent.id && teamSeat(member)?.leaderId === agent.id)) : [];
    const parent = seat && !seat.orchestrator ? actors.find(member => member.id === seat.leaderId)
      : agent?.parentId ? this.ctx.agent(agent.parentId) : undefined;
    const activity = agent?.recent.slice(0, 5) ?? [];
    const main = agent?.kind === 'main' ? agent : undefined;
    const connectors = main && this.connectors.read(main.id);
    if (this.windowed) {
      this.renderSession(agent, archive, title, connection, account, reading, parent ? [parent, ...team] : team, connectors);
      return;
    }
    const signature = JSON.stringify([agent?.id, agent?.status, agent?.stats, title, connection, account?.name, reading?.state,
      reading?.five, reading?.week, reading?.groups, reading?.note, parent?.id, team.map(member => [member.id, member.name, member.status]), activity,
      main?.context, connectors]);
    if (this.signature === signature) return;
    this.signature = signature;
    const section = (heading: string, ...content: HTMLElement[]) => h('section', { class: 'ui-chat__monitor-section' }, h('h3', { text: heading }), ...content);
    const empty = () => h('p', { text: tr('Reading unavailable') });
    const line = (label: string, value: string) => h('p', { class: 'ui-chat__monitor-line' }, h('span', { text: label }), h('strong', { text: value }));
    const member = (person: AgentInfo) => h('button', { type: 'button', class: 'ui-chat__member bb-press', on: { click: () => this.openPerson(person) } },
      h('strong', { text: person.name }), h('small', { text: [teamRole(person), statusLabel(person.status)].filter(Boolean).join(' · ') }));
    if (reading) this.quota.update(reading.five.view, reading.week.view, reading.five.resetLabel, reading.week.resetLabel, reading.primaryGroupLabel, reading.groups);
    this.replaceBody(main?.id,
      section(tr('Session'), h('p', { text: title }), h('p', { text: connection }), ...(agent ? [h('p', { text: statusLabel(agent.status) })] : [])),
      ...(agent ? [
        section(tr('Account quota'), ...(reading && account ? [h('p', { text: `${account.name} · ${reading.name}` }),
          this.quota.el,
          ...(reading.note ? [h('p', { text: reading.note })] : [])] : [empty()])),
        section(tr('Session tokens'), line(tr('Input tokens'), count.format(agent.stats.tokensIn)),
          line(tr('Output tokens'), count.format(agent.stats.tokensOut)),
          ...(main ? [h('p', { class: 'ui-chat__hint', text: tr('Running total for the session. The current occupancy is under Context.') })] : [])),
        ...(main ? [contextSection(main), connectorsSection(connectors)] : []),
        section(seat ? tr('Team') : tr('Subagents'), ...(parent ? [member(parent)] : []), ...(team.length || seat ? team.map(member) : [h('p', { text: tr('No subagents right now.') })])),
        section(tr('Activity'), ...(activity.length ? activity.map(event => line(formatClock(event.at, false), event.text)) : [empty()])),
      ] : []),
    );
  }

  private renderSession(agent: AgentInfo | undefined, archive: RecentSession | undefined, title: string, connection: string,
    account: ReturnType<UiContext['account']>, reading: ReturnType<typeof readUsageCard> | undefined, team: AgentInfo[],
    connectors: ReturnType<ConnectorFeed['read']>): void {
    const main = agent?.kind === 'main' ? agent : undefined;
    const room = agent && this.ctx.store.room(agent.roomId);
    const folder = room?.path ?? archive?.projectDir;
    const project = room?.name ?? archive?.project?.split(/[\\/]/).filter(Boolean).at(-1);
    const provider = agent || archive ? providerOf(agent ?? archive) : undefined;
    const engine = [provider && PROVIDER_NAME[provider], agent?.model].filter(Boolean).join(' · ');
    const canReview = this.ctx.store.mock || !!this.ctx.store.snapshot?.meta.terminal;
    const changedFiles = (agent ? agent.changedFiles : archive?.changedFiles) ?? [];
    const signature = JSON.stringify([agent?.id, agent?.name, agent?.seed, agent?.parts, agent?.status, archive?.sessionId,
      folder, project, agent?.gitBranch, engine, title, agent ? null : connection, account?.name, reading, canReview,
      team.map(person => [person.id, person.name, person.title, person.status, teamRole(person), teamSeat(person)?.pending]), changedFiles, main?.context, connectors]);
    if (this.signature === signature) return;
    this.signature = signature;
    const section = (heading: string, ...content: HTMLElement[]) => h('section', { class: 'ui-chat__monitor-section' },
      h('h3', { text: heading }), ...content);
    const line = (label: string, value: string) => h('p', { class: 'ui-chat__monitor-line' },
      h('span', { text: label }), h('strong', { text: value, title: value }));
    const identity = (person: AgentInfo) => {
      const dot = createStatusDot();
      updateStatusDot(dot, person.status);
      return h('span', { class: 'ui-chat__session-person' }, createAvatar(person, 'md'),
        h('span', {}, h('strong', { text: person.title?.trim() || person.name }),
          h('small', {}, dot, providerMark(providerOf(person)), [teamRole(person), statusLabel(person.status)].filter(Boolean).join(' · '))));
    };
    const parts: HTMLElement[] = [];
    if (agent) {
      const dot = createStatusDot();
      updateStatusDot(dot, agent.status);
      parts.push(h('section', { class: 'ui-chat__monitor-section' },
        h('div', { class: 'ui-chat__session-person' }, createAvatar(agent, 'md'),
          h('div', {}, h('strong', { text: agent.name }), h('small', {}, dot, statusLabel(agent.status)))),
        this.officeLink));
    } else {
      parts.push(h('section', { class: 'ui-chat__monitor-section' }, h('strong', { text: title }), h('p', { text: connection })));
    }
    if (engine || folder || project) parts.push(section(tr('Environment'),
      ...(project ? [line(tr('Project'), project)] : []),
      ...(folder ? [line(tr('Folder'), folder)] : []),
      ...(agent?.gitBranch ? [line(tr('Branch'), agent.gitBranch)] : []),
      ...(engine ? [line(tr('Engine'), engine)] : [])));
    if (main) parts.push(contextSection(main), connectorsSection(connectors));
    if (reading && account) {
      this.quota.update(reading.five.view, reading.week.view, reading.five.resetLabel, reading.week.resetLabel, reading.primaryGroupLabel, reading.groups);
      parts.push(section([account.name, reading.name].filter(Boolean).join(' · '), this.quota.el,
        ...(reading.note ? [h('p', { text: reading.note })] : [])));
    }
    if (team.length) parts.push(section(tr('Team'), ...team.map(person => h('button', {
      type: 'button', class: 'ui-chat__member bb-press', on: { click: () => this.openPerson(person) },
    }, identity(person)))));
    if (changedFiles.length) {
      parts.push(section(tr('Changes'), h('ul', { class: 'ui-chat__session-edits' }, ...changedFiles.map(path =>
        h('li', { class: 'ui-chat__session-edit', text: path })))));
    }
    if (canReview && this.reviewLink) parts.push(section(tr('Shortcuts'), this.reviewLink));
    this.replaceBody(main?.id, ...parts);
  }
}
