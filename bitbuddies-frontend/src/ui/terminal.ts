import type { AgentInfo, Provider, RecentSession } from '../../../shared/types';
import { intlLocale, tr } from '../../../shared/i18n';
import { TranscriptStream, type TranscriptConnection } from '../net/transcript-stream';
import { MessageComposer } from './composer';
import type { UiComponent, UiContext } from './context';
import { h, iconButton, setAttr, setHidden, setText, setTitle, setVariant } from './dom';
import { calendarDayDiff, formatClock, formatDateTime, formatDuration, formatElapsed, relativeTime } from './format';
import { ICONS } from './icons';
import { roleLabel, shellWaitIn } from './model';
import { maximizeButton, Movable } from './movable';
import { providerOf } from './provider';
import type { PtyControl } from './pty';
import { completedReply, markVisibleReply } from './session-reply';
import { TermActions } from './termactions';
import { TermTabs } from './termtabs';
import { TranscriptViewport } from './transcript-viewport';
import { createAccountChip, createProviderTag, updateAccountChip, updateProviderTag } from './widgets';

export { TERMINAL_DOM_LIMIT } from './transcript-viewport';
export const TERMINAL_UNAVAILABLE_HINT = tr("The terminal is only available when BitBuddies runs with local access (bind 127.0.0.1)");
export const ANTIGRAVITY_TERMINAL_HINT = tr("This Antigravity session is running outside BitBuddies.");

const agentFailure = () => tr("The terminal could not be opened. Check that you have local access and that the session is still running.");
const archiveFailure = () => tr("This conversation could not be opened. Check local access and whether its transcript still exists.");
const date = new Intl.DateTimeFormat(intlLocale(), { day: '2-digit', month: 'short' });
const spinner = {
  claude: Array.from('·✢✳✶✻✽✻✶✳✢'),
  codex: Array.from('⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏'),
  antigravity: Array.from('⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏'),
} satisfies Record<Provider, readonly string[]>;

function transcriptPath(resource: 'agents' | 'sessions', ...segments: string[]): string {
  return ['/api', resource, ...segments.map(encodeURIComponent), 'terminal'].join('/');
}

export const terminalUrl = (id: string): string => transcriptPath('agents', id);
export const sessionTerminalUrl = (account: string, id: string): string => transcriptPath('sessions', account, id);
export const sessionKey = (account: string, id: string): string => ['session', account, id].join(':');
export const sessionProjectName = ({ project, projectDir }: Pick<RecentSession, 'project' | 'projectDir'>): string =>
  project?.split(/[\\/]/).filter(Boolean).at(-1) || projectDir;

export function sessionEndedText(at: number, now: number): string {
  if (!Number.isFinite(at) || at <= 0) return tr("Session ended");
  const time = formatClock(at, false);
  switch (calendarDayDiff(at, now)) {
    case 0: return tr("Session ended at {0}", [time]);
    case -1: return tr("Session ended yesterday at {0}", [time]);
    default: return tr("Session ended on {0} at {1}", [date.format(at), time]);
  }
}

export const spinnerFrames = (provider: Provider): readonly string[] => spinner[provider];

const footerSymbols = { waiting: '✋', shell: '⏳', idle: '○', ended: '■' };
export type TerminalFooterKind = keyof typeof footerSymbols | 'working';
export const footerGlyph = (state: TerminalFooterKind, provider: Provider): string =>
  state === 'working' ? (provider === 'codex' ? '•' : '✻') : footerSymbols[state];

export interface TerminalFooter {
  kind: TerminalFooterKind;
  text: string;
  since?: number;
}

const noOfficeApproval = {
  claude: (label: string) => tr("{0} · answer in Claude Code: this request didn't reach BitBuddies or timed out", [label]),
  codex: (label: string) => tr("{0} · answer in Codex: this request didn't reach BitBuddies or timed out", [label]),
  antigravity: () => ANTIGRAVITY_TERMINAL_HINT,
};

export function terminalFooter(agent: AgentInfo | undefined, agents: readonly AgentInfo[], now: number): TerminalFooter {
  const withStatus = (kind: TerminalFooterKind, text: string, since?: number): TerminalFooter =>
    since === undefined ? { kind, text } : { kind, text, since };
  if (!agent || agent.status === 'offline') return withStatus('ended', tr("Session ended"));
  if (agent.status === 'done') return withStatus('ended', tr("Subagent done · session ended"));
  const shell = shellWaitIn(agent, agents, now);
  if (shell) {
    const title = shell.main?.label?.trim();
    const extra = shell.jobs.length - 1;
    const message = title
      ? tr("Waiting on shell: {0}{1}", [title, extra > 0 ? ' (+' + extra + ')' : ''])
      : tr("Waiting for the shell to finish");
    return withStatus('shell', message, shell.since);
  }
  if (agent.status === 'waiting') {
    const label = agent.waitingFor ? tr("Waiting on you: {0}", [agent.waitingFor]) : tr("Waiting on you");
    return withStatus('waiting', agent.permission ? label : noOfficeApproval[providerOf(agent)](label), agent.statusSince);
  }
  if (agent.status === 'working') {
    const activity = agent.activity?.text.trim().replace(/(?:…|\.{1,3})$/, '');
    return withStatus('working', (activity || tr("Working")) + '…', agent.statusSince);
  }
  return withStatus('idle', tr("Waiting for the next prompt"));
}

export interface TerminalControl {
  readonly agentId: string | null;
  open(agentId: string, opener?: HTMLElement | null): void;
  openSession(session: RecentSession, opener?: HTMLElement | null): void;
  close(): void;
  toggle(agentId: string, opener?: HTMLElement | null): void;
}

type Target = { type: 'live'; id: string } | { type: 'archive'; id: string; session: RecentSession };
const focusedElement = () => document.activeElement instanceof HTMLElement ? document.activeElement : null;

class TranscriptFooter {
  readonly el: HTMLElement;
  private readonly icon = h('span', { class: 'ui-term__glyph', attrs: { 'aria-hidden': 'true' } });
  private readonly label = h('span', { class: 'ui-term__status-text' });
  private readonly duration = h('span', { class: 'ui-term__status-time' });
  private timer?: ReturnType<typeof setInterval>;
  private frames: readonly string[] = spinner.claude;
  private frame = 0;

  constructor(private readonly redraw: () => void) {
    this.el = h('p', { class: 'ui-term__status' }, this.icon, this.label, this.duration);
  }

  update(status: TerminalFooter, provider: Provider, now: number, hint = status.text): void {
    setVariant(this.el, 'is-', status.kind);
    setText(this.label, status.text);
    setTitle(this.el, hint);
    let elapsed = '';
    if (status.since !== undefined) {
      const ms = Math.max(0, now - status.since);
      if (status.kind === 'working') elapsed = '(' + formatDuration(ms) + ')';
      else if (status.kind === 'shell') elapsed = formatElapsed(ms);
      else if (status.kind === 'waiting') elapsed = relativeTime(status.since, now);
    }
    setText(this.duration, elapsed);
    setHidden(this.duration, !elapsed);
    if (status.kind === 'working') {
      this.frames = spinnerFrames(provider);
      if (this.timer !== undefined) return;
      this.paintFrame();
      this.timer = setInterval(() => {
        this.frame = (this.frame + 1) % (8 * this.frames.length);
        this.paintFrame();
        if (this.frame % 8 === 0) this.redraw();
      }, 120);
    } else {
      this.stop();
      setText(this.icon, footerGlyph(status.kind, provider));
    }
  }

  stop(): void {
    if (this.timer !== undefined) clearInterval(this.timer);
    this.timer = undefined;
  }

  private paintFrame(): void {
    setText(this.icon, this.frames[this.frame % this.frames.length]);
  }
}

export class TerminalPanel implements UiComponent, TerminalControl {
  readonly el: HTMLElement;
  private readonly title = h('strong', { class: 'ui-term__name' });
  private readonly kind = h('span', { class: 'ui-term__kind' });
  private readonly room = h('span', { class: 'ui-term__room' });
  private readonly role = h('span', { class: 'ui-role' });
  private readonly account = createAccountChip('sm');
  private readonly provider = createProviderTag('ui-prov--xs');
  private readonly reconnecting = h('span', { class: 'ui-term__reconn', role: 'status', hidden: true, text: tr("reconnecting…") });
  private readonly alertText = h('span', { class: 'ui-term__alert-text' });
  private readonly alert: HTMLElement;
  private readonly stream: TranscriptStream;
  private readonly viewport: TranscriptViewport;
  private readonly actions?: TermActions;
  private readonly tabs: TermTabs;
  private readonly movable: Movable;
  private readonly composer: MessageComposer;
  private readonly footer: TranscriptFooter;
  private target?: Target;
  private previousFocus?: HTMLElement | null;
  private latestAgent?: AgentInfo;
  private connection: TranscriptConnection = 'connecting';

  constructor(private readonly ctx: UiContext, pty?: PtyControl) {
    this.stream = new TranscriptStream({
      state: connection => this.setConnection(connection),
      snapshot: data => {
        this.setConnection('open');
        this.viewport.snapshot(data);
        this.updateFooter();
      },
      append: entries => {
        this.viewport.append(entries);
        this.updateFooter();
      },
    });
    this.alert = h('div', { class: 'ui-term__alert', role: 'alert', hidden: true }, this.alertText,
      h('button', { type: 'button', class: 'ui-btn ui-btn--sm', text: tr("Try again"), on: { click: () => this.connect() } }));
    this.viewport = new TranscriptViewport(this.alert, () => ctx.now(), () => this.readReply(), message => ctx.announce(message));
    this.actions = pty && new TermActions(ctx, pty, true);
    this.tabs = new TermTabs(ctx);
    this.footer = new TranscriptFooter(() => this.updateFooter());
    this.composer = new MessageComposer(ctx, 'terminal', { onEscape: () => this.viewport.focus() });

    const symbol = h('span', { class: 'ui-term__icon', attrs: { 'aria-hidden': 'true' } });
    symbol.innerHTML = ICONS.terminal;
    const identity = h('div', { class: 'ui-term__who' }, this.account, this.title, this.provider, this.role, this.room);
    const close = iconButton(ICONS.close, tr("Close terminal (Esc)"), () => this.close(), 'ui-icon-btn--sm ui-term__close');
    const bar = h('div', { class: 'ui-term__bar' }, symbol, this.kind, identity, this.reconnecting,
      this.viewport.search.button, this.actions?.el, maximizeButton(() => this.movable), close);
    const foot = h('div', { class: 'ui-term__foot' }, this.footer.el, this.composer.el);
    this.el = h('section', { class: 'ui-term', role: 'dialog', hidden: true, tabIndex: -1, attrs: { 'aria-label': tr("Terminal") } },
      bar, this.tabs.el, this.viewport.tools, this.viewport.el, foot);
    this.movable = new Movable(this.el, bar, { key: 'bitbuddies.move.term', enabled: () => !ctx.isNarrow() });
    this.el.addEventListener('keydown', event => this.handleKeys(event));
  }

  get agentId(): string | null {
    return this.target?.type === 'live' ? this.target.id : null;
  }

  get isOpen(): boolean {
    return this.target !== undefined;
  }

  open(id: string, opener = focusedElement()): void {
    this.select({ type: 'live', id }, opener);
  }

  openSession(session: RecentSession, opener = focusedElement()): void {
    if (session.open && session.agentId && this.ctx.agent(session.agentId)) this.open(session.agentId, opener);
    else this.select({ type: 'archive', id: sessionKey(session.account, session.sessionId), session }, opener);
  }

  toggle(id: string, opener = focusedElement()): void {
    if (this.agentId === id) this.close();
    else this.open(id, opener);
  }

  close(): void {
    if (!this.target) return;
    const document = this.el.ownerDocument;
    const restoreFocus = document.activeElement === document.body || this.el.contains(document.activeElement);
    const opener = this.previousFocus;
    this.previousFocus = this.latestAgent = this.target = undefined;
    this.stream.close();
    this.footer.stop();
    this.tabs.render(null);
    this.actions?.render(null);
    this.viewport.search.hide(false);
    this.viewport.begin(false);
    this.el.hidden = true;
    if (restoreFocus && opener?.isConnected) opener.focus({ preventScroll: true });
    this.ctx.invalidate();
  }

  escape(): boolean {
    if (!this.target) return false;
    if (this.viewport.search.isOpen) this.viewport.search.hide(this.el.contains(this.el.ownerDocument.activeElement));
    else this.close();
    return true;
  }

  render(): void {
    const target = this.target;
    if (!target) return;
    const live = target.type === 'live' ? this.ctx.agent(target.id) : undefined;
    if (live) this.latestAgent = live;
    this.paintHeader(target, live);
    this.tabs.render(live?.id ?? null);
    this.actions?.render(live ?? null);
    this.composer.render(live, target.id);
    this.updateFooter(live);
    this.readReply();
  }

  private select(target: Target, opener: HTMLElement | null): void {
    if (opener && !this.el.contains(opener)) this.previousFocus = opener;
    if (this.target?.type !== target.type || this.target.id !== target.id) {
      this.stream.close();
      this.target = target;
      this.latestAgent = undefined;
      this.connection = 'connecting';
      this.viewport.begin(target.type === 'archive');
      this.el.classList.toggle('is-session', target.type === 'archive');
      if (this.el.hidden) this.movable.restore();
      this.el.hidden = false;
      this.connect();
      this.render();
      this.ctx.invalidate();
    }
    this.viewport.focus();
  }

  private connect(): void {
    const target = this.target;
    if (!target) return;
    const url = target.type === 'archive' ? sessionTerminalUrl(target.session.account, target.session.sessionId) : terminalUrl(target.id);
    this.stream.open(url);
  }

  private setConnection(state: TranscriptConnection): void {
    this.connection = state;
    setHidden(this.reconnecting, state !== 'reconnecting');
    setHidden(this.alert, state !== 'failed');
    if (state === 'failed') setText(this.alertText, this.target?.type === 'archive' ? archiveFailure() : agentFailure());
    this.viewport.setFailure(state === 'failed');
  }

  private paintHeader(target: Target, live: AgentInfo | undefined): void {
    const archive = target.type === 'archive' ? target.session : undefined;
    const agent = archive ? undefined : this.latestAgent;
    const name = archive ? archive.title?.trim() || tr("Untitled session") : agent?.name ?? tr("Agent");
    const officeRoom = agent && this.ctx.store.room(agent.roomId);
    setText(this.kind, archive ? tr("history") : tr("terminal"));
    setHidden(this.account, !archive);
    if (archive) updateAccountChip(this.account, this.ctx.account(archive.account), archive.account, archive.provider);
    setText(this.title, name);
    setTitle(this.title, archive ? name : '');
    updateProviderTag(this.provider, providerOf(archive ?? agent));
    setHidden(this.role, !agent);
    if (agent) {
      setVariant(this.role, 'ui-role--', agent.kind);
      setText(this.role, roleLabel(agent));
    }
    const roomLabel = archive ? [sessionProjectName(archive), formatDateTime(archive.firstAt ?? archive.lastAt)].join(' · ')
      : officeRoom ? tr("room {0}", [officeRoom.name]) : '';
    setText(this.room, roomLabel);
    setTitle(this.room, archive ? archive.project ?? archive.projectDir : officeRoom?.path ?? '');
    setHidden(this.room, !archive && !officeRoom);
    setAttr(this.el, 'aria-label', archive ? tr("Session {0} terminal", [name]) : tr("{0}'s terminal", [name]));
    this.el.classList.toggle('is-gone', !archive && !live);
  }

  private readReply(): void {
    const id = this.agentId;
    if (!id || this.connection !== 'open' || this.ctx.store.replaying) return;
    const agent = this.ctx.agent(id);
    const reply = agent && completedReply(agent);
    if (!agent || !reply) return;
    const body = this.viewport.replyBody(reply.id);
    if (body && markVisibleReply(agent, reply, body, this.viewport.scroll)) this.ctx.invalidate();
  }

  private updateFooter(live?: AgentInfo): void {
    const target = this.target;
    if (!target) return;
    const now = this.ctx.now();
    if (target.type === 'archive') {
      const lastAt = Math.max(target.session.lastAt, this.viewport.latest);
      const text = sessionEndedText(lastAt, now);
      this.footer.update({ kind: 'ended', text }, providerOf(target.session), now, text + ' (' + formatDateTime(lastAt) + ')');
    } else {
      const agent = live ?? this.ctx.agent(target.id);
      this.footer.update(terminalFooter(agent, this.ctx.store.snapshot?.agents ?? [], now), providerOf(agent ?? this.latestAgent), now);
    }
  }

  private handleKeys(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.altKey) return;
    const command = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (command && !event.shiftKey && key === 'f') this.viewport.search.show();
    else if (command && key === 'g' && this.viewport.search.isOpen) this.viewport.search.advance(event.shiftKey ? -1 : 1);
    else if (!command && key === 'escape') this.escape();
    else return;
    event.preventDefault();
    event.stopPropagation();
  }
}
