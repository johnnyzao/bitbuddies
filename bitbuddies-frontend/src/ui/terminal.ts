import type { AgentInfo, RecentSession } from '../../../shared/types';
import { describeWaitingFor } from '../../../shared/activity';
import { intlLocale, tr } from '../../../shared/i18n';
import { access } from '../net/access';
import { TranscriptStream, type CompletedTurn, type TranscriptConnection } from '../net/transcript-stream';
import { ChatEngineBadge, ChatMonitor, ChatNavigation } from './chat-center';
import { nextMessage, withSuggestionTurn } from './chat-suggestion';
import { ChatOfficeConnection } from './chat-office-connection';
import { ChatQuestion, TerminalQuestion, terminalChatQuestion } from './chat-question';
import './chat-center.css';
import { attachScrollbar } from './component-motion';
import { CodexWorkspace } from './codex-workspace';
import { CodexTurnControls } from './codex-turn-controls';
import type { IntelligenceRun } from '../../../shared/intelligence';
import { teamOffice, teamRole, teamSeat } from './intelligence-hierarchy';
import { intelligenceTranscript } from './intelligence-transcript';
import { MessageComposer, type TeamComposer } from './composer';
import { ContextRing } from './chat-context';
import { ChatPreview } from './chat-preview';
import type { PreviewScope } from './chat-preview-model';
import type { StartingCodexChat, UiComponent, UiContext } from './context';
import { h, iconButton, setAttr, setHidden, setText, setTitle, setVariant } from './dom';
import { calendarDayDiff, formatClock, formatDateTime, formatDuration, formatElapsed, relativeTime } from './format';
import { ICONS } from './icons';
import { roleLabel, shellWaitIn } from './model';
import { Movable } from './movable';
import { PermissionCard } from './permission';
import { providerOf } from './provider';
import type { PtyControl } from './pty';
import { completedReply, markVisibleReply } from './session-reply';
import { unconfirmedLaunch } from './spawn-operation';
import { TermActions } from './termactions';
import { paintThinkingGlyph, syncThinkingPhase } from './terminal-rows';
import { TermTabs } from './termtabs';
import { TranscriptViewport } from './transcript-viewport';
import { createAccountMark, updateAccountMark } from './widgets';
import { WorkTransfer, transferAvailable } from './work-transfer';

export { TERMINAL_DOM_LIMIT } from './transcript-viewport';
export const TERMINAL_UNAVAILABLE_HINT = tr("The terminal is only available when BitBuddies runs with local access (bind 127.0.0.1)");
export const ANTIGRAVITY_TERMINAL_HINT = tr("This Antigravity session is running outside BitBuddies.");

const agentFailure = () => tr("The terminal could not be opened. Check that you have local access and that the session is still running.");
const archiveFailure = () => tr("This conversation could not be opened. Check local access and whether its transcript still exists.");
const date = new Intl.DateTimeFormat(intlLocale(), { day: '2-digit', month: 'short' });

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

const footerSymbols = { waiting: '✋', shell: '⏳', idle: '○', ended: '■' };
export type TerminalFooterKind = keyof typeof footerSymbols | 'working';
/** Static footer symbol; a working agent shows the animated Bits instead, for every engine. */
export const footerGlyph = (state: Exclude<TerminalFooterKind, 'working'>): string => footerSymbols[state];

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
    const label = agent.waitingFor ? tr("Waiting on you: {0}", [describeWaitingFor(agent.waitingFor)]) : tr("Waiting on you");
    const text = agent.permission ? label
      : terminalChatQuestion(agent) ? tr("{0} · the questions are above; answer in Claude Code", [label])
      : noOfficeApproval[providerOf(agent)](label);
    return withStatus('waiting', text, agent.statusSince);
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

type TeamTarget = { type: 'team'; id: string; run: IntelligenceRun; composer: TeamComposer };
type Target = TeamTarget | { type: 'live'; id: string } | { type: 'archive'; id: string; session: RecentSession }
  | { type: 'starting-codex'; id: string; launch: StartingCodexChat };
const focusedElement = () => document.activeElement instanceof HTMLElement ? document.activeElement : null;

class TranscriptFooter {
  readonly el: HTMLElement;
  private readonly icon = h('span', { class: 'ui-term__glyph', attrs: { 'aria-hidden': 'true' } });
  private readonly label = h('span', { class: 'ui-term__status-text' });
  private readonly duration = h('span', { class: 'ui-term__status-time' });
  private timer?: ReturnType<typeof setInterval>;

  constructor(private readonly redraw: () => void) {
    this.el = h('p', { class: 'ui-term__status' }, this.icon, this.label, this.duration);
  }

  update(status: TerminalFooter, now: number, hint = status.text): void {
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
      if (this.timer !== undefined) return;
      paintThinkingGlyph(this.icon);
      this.icon.classList.add('is-bits');
      syncThinkingPhase(this.icon);
      this.timer = setInterval(this.redraw, 1000);
    } else {
      this.stop();
      this.icon.classList.remove('is-bits');
      setText(this.icon, footerGlyph(status.kind));
    }
  }

  stop(): void {
    if (this.timer !== undefined) clearInterval(this.timer);
    this.timer = undefined;
  }
}

export class TerminalPanel implements UiComponent, TerminalControl {
  readonly el: HTMLElement;
  private readonly title = h('strong', { class: 'ui-term__name' });
  private readonly room = h('span', { class: 'ui-term__room' });
  private readonly role = h('span', { class: 'ui-role' });
  private readonly account = createAccountMark('sm');
  private readonly provider = new ChatEngineBadge();
  private readonly reconnecting = h('span', { class: 'ui-term__reconn', role: 'status', hidden: true, text: tr("reconnecting…") });
  private readonly alertText = h('span', { class: 'ui-term__alert-text' });
  private readonly retry = h('button', { type: 'button', class: 'ui-btn ui-btn--sm', text: tr("Try again"), on: { click: () => this.connect() } });
  private readonly alert: HTMLElement;
  private readonly stream: TranscriptStream;
  private readonly viewport: TranscriptViewport;
  readonly workspace: CodexWorkspace;
  private readonly codexControls: CodexTurnControls;
  private readonly question: ChatQuestion;
  private readonly permission?: PermissionCard;
  private readonly officeConnection?: ChatOfficeConnection;
  private readonly offlineDraft = h('p', { class: 'ui-chat__offline-draft', hidden: true,
    text: tr('Your draft stays here. You can send it when the office reconnects.') });
  private readonly terminalQuestion: TerminalQuestion;
  private readonly actions?: TermActions;
  private readonly tabs: TermTabs;
  private readonly movable: Movable;
  private readonly composer: MessageComposer;
  private readonly footer: TranscriptFooter;
  private readonly navigation: ChatNavigation;
  private readonly monitor: ChatMonitor;
  private readonly ring: ContextRing;
  private readonly preview: ChatPreview;
  private readonly workTransfer: WorkTransfer;
  private readonly caption = h('strong', { class: 'ui-chat__session-title' });
  private readonly maximize: HTMLButtonElement;
  private readonly historyButton: HTMLButtonElement;
  private showHistory?: () => void;
  private motion: Animation[] = [];
  private opened = false;
  private target?: Target;
  private previousFocus?: HTMLElement | null;
  private latestAgent?: AgentInfo;
  private connection: TranscriptConnection = 'connecting';
  private lastSuggestionTurn = '';
  private suggestionPrompt = '';
  private readonly windowed: boolean;
  private readonly headingTitle = h('h2', { text: tr('Chat center') });
  private readonly composerProject = h('span', { class: 'ui-chat__composer-project' });
  private readonly composerLocation = h('span', { class: 'ui-chat__composer-location', text: tr('This computer') });
  private readonly windowActions = h('div', { class: 'ui-chat__window-actions' });

  /** `windowed`: the chat center fills its own browser tab (?view=chat) instead of floating over the office. */
  constructor(private readonly ctx: UiContext, pty?: PtyControl, options: { windowed?: boolean } = {}) {
    this.windowed = !!options.windowed;
    this.workTransfer = new WorkTransfer(ctx);
    this.closeInteractiveForTransfer = () => pty?.close();
    this.stream = new TranscriptStream({
      state: connection => this.setConnection(connection),
      snapshot: data => {
        this.composer.clearSuggestion();
        this.suggestionPrompt = data.entries.findLast(entry => entry.kind === 'user')?.text.slice(0, 3_000) ?? '';
        this.setConnection('open');
        this.viewport.snapshot(data);
        if (this.latestAgent) this.workTransfer.suggest(this.latestAgent, this.viewport.dialogue());
        this.updateFooter();
      },
      append: entries => {
        const prompt = entries.findLast(entry => entry.kind === 'user');
        if (prompt) {
          this.suggestionPrompt = prompt.text.slice(0, 3_000);
          this.composer.clearSuggestion();
        }
        this.viewport.append(entries);
        if (this.latestAgent && !this.workTransfer.el.hidden) this.workTransfer.suggest(this.latestAgent, this.viewport.dialogue());
        this.updateFooter();
      },
      completedTurn: turn => this.offerSuggestion(turn),
    });
    this.alert = h('div', { class: 'ui-term__alert', role: 'alert', hidden: true }, this.alertText, this.retry);
    this.viewport = new TranscriptViewport(this.alert, () => ctx.now(), () => this.readReply(), message => ctx.announce(message),
      this.windowed ? entryId => {
        if (this.target?.type === 'team') {
          const { run, composer } = this.target;
          const author = run.events.find(event => run.id + ':' + event.id === entryId)?.fromCharacter;
          return { name: author?.name ?? composer.name, provider: composer.provider };
        }
        const agent = this.latestAgent;
        const source = agent ?? (this.target?.type === 'archive' ? this.target.session : undefined);
        return { name: agent?.name ?? tr('Agent'), provider: source && providerOf(source) };
      } : undefined);
    this.workspace = new CodexWorkspace(ctx);
    this.codexControls = new CodexTurnControls(ctx, this.workspace, (id, text) => this.composer.appendDraft(this.target?.type === 'team' ? this.target.id : id, text));
    this.question = new ChatQuestion(ctx);
    if (this.windowed) {
      this.permission = new PermissionCard(ctx, true);
      this.officeConnection = new ChatOfficeConnection(ctx);
    }
    this.terminalQuestion = new TerminalQuestion(ctx);
    this.actions = pty && new TermActions(ctx, pty, true);
    this.tabs = new TermTabs(ctx, true);
    const open = (id: string) => ctx.terminals?.open(id);
    this.navigation = new ChatNavigation(open);
    this.monitor = new ChatMonitor(ctx, open, this.windowed);
    this.preview = new ChatPreview(ctx, () => this.layout(), (session, text) => {
      const target = this.target;
      if (!target || this.previewScope(target)?.sessionId !== session || !this.composer.appendDraft(target.id, text)) return false;
      this.composer.focus();
      return true;
    });
    this.footer = new TranscriptFooter(() => this.updateFooter());
    this.composer = new MessageComposer(ctx, 'terminal', {
      onEscape: () => this.viewport.focus(), chooseModel: this.windowed, pauseWhenOfficeDisconnects: this.windowed,
    });
    this.composer.el.querySelector('.ui-term__prompt')?.classList.add('bb-field');
    this.ring = new ContextRing(() => this.monitor.reveal());
    if (this.windowed) this.composer.addControl(this.ring.el);
    else this.footer.el.append(this.ring.el);

    const symbol = h('span', { class: 'ui-term__icon', attrs: { 'aria-hidden': 'true' } });
    symbol.innerHTML = ICONS.terminal;
    const identity = this.windowed
      ? h('div', { class: 'ui-term__who' }, this.account, this.role, this.provider.el, this.room)
      : h('div', { class: 'ui-term__who' }, this.account, this.title, this.provider.el, this.role, this.room);
    const close = iconButton(ICONS.close, tr("Close terminal (Esc)"), () => this.close(), 'ui-icon-btn--sm ui-term__close');
    this.maximize = iconButton(ICONS.maximize, tr('Expand to full screen'), () => this.changeSize(), 'ui-icon-btn--sm ui-term__max');
    this.historyButton = iconButton(ICONS.clock, tr('Session history'), () => this.showHistory?.(), 'ui-icon-btn--sm ui-chat__history');
    const heading = h('div', { class: 'ui-chat__heading' }, this.headingTitle, identity);
    const viewTools = h('div', { class: 'ui-chat__tools-actions' }, this.preview.urlButton, this.viewport.search.button, this.monitor.button);
    const bar = h('div', { class: 'ui-term__bar' }, this.windowed ? null : symbol, heading, this.reconnecting, this.actions?.el,
      this.windowed ? this.windowActions : null, this.windowed ? viewTools : null, this.maximize, this.windowed ? null : close);
    const sessions = h('div', { class: 'ui-chat__sessions' }, this.tabs.el, this.navigation.compact, this.historyButton);
    const tools = this.windowed
      ? h('div', { class: 'ui-chat__tools' }, this.viewport.search.el)
      : h('div', { class: 'ui-chat__tools' }, this.caption, this.viewport.tools, viewTools);
    const foot = h('div', { class: 'ui-term__foot' }, ...(this.windowed ? [
      h('div', { class: 'ui-chat__composer' },
        h('div', { class: 'ui-chat__composer-strip' }, this.composerProject, this.composerLocation,
          this.footer.el), this.composer.el), this.offlineDraft,
    ] : [this.footer.el, this.composer.el]));
    const scroll = this.viewport.scroll;
    const next = scroll.nextSibling;
    const frame = attachScrollbar(scroll, tr('Session conversation'));
    frame.el.classList.add('ui-chat__scroll');
    this.viewport.el.insertBefore(frame.el, next);
    const conversation = h('div', { class: 'ui-chat__conversation' }, tools, this.preview.urlForm, this.viewport.el, this.workTransfer.el, this.workTransfer.receipt, foot);
    const workspace = h('div', { class: 'ui-chat__workspace' }, conversation, this.monitor.el, this.preview.grip, this.preview.panel);
    if (this.windowed) conversation.prepend(bar, sessions, this.officeConnection!.el);
    this.el = h('section', { class: 'ui-term ui-chat-center', role: 'dialog', hidden: true, tabIndex: -1, attrs: { 'aria-label': tr('Chat center') } },
      this.windowed ? null : bar, this.windowed ? null : sessions, this.preview.tabs, workspace);
    this.preview.attach(this.el);
    this.el.classList.toggle('is-window', this.windowed);
    this.movable = new Movable(this.el, bar, { key: 'bitbuddies.move.chat-center.r2', enabled: () => !this.windowed && !ctx.isNarrow(), onMove: () => this.layout() });
    this.layout();
    const lifetime = 'signal' in ctx && ctx.signal instanceof AbortSignal ? ctx.signal : undefined;
    addEventListener('resize', () => { this.stopMotion(); this.layout(); }, { signal: lifetime });
    lifetime?.addEventListener('abort', frame.dispose, { once: true });
    this.el.addEventListener('pointerdown', () => this.stopMotion(), { capture: true });
    this.el.addEventListener('keydown', () => this.stopMotion(), { capture: true });
    this.el.addEventListener('keydown', event => this.handleKeys(event));
  }

  connectHistory(open: () => void): void { this.showHistory = open; }

  /** Adds a control to the title bar, before the size button. */
  addBarControl(control: HTMLElement): void {
    if (this.windowed) this.windowActions.append(control);
    else this.maximize.before(control);
  }

  connectSessionLinks(office: HTMLButtonElement, review: HTMLButtonElement): void { this.monitor.setLinks(office, review); }

  private layout(): void {
    const wide = (this.windowed || this.el.classList.contains('is-max')) && innerWidth > 700;
    this.el.classList.toggle('is-compact', !wide);
    this.monitor.layout(!wide || this.preview.layout.open || innerWidth <= (this.windowed ? 1000 : 900));
    const title = wide ? tr('Restore size') : tr('Expand to full screen');
    if (this.maximize.title !== title) {
      this.maximize.title = title;
      this.maximize.ariaLabel = title;
      this.maximize.innerHTML = wide ? ICONS.restore : ICONS.maximize;
    }
    this.maximize.ariaPressed = String(wide);
    setHidden(this.maximize, this.windowed || innerWidth <= 700);
  }

  private stopMotion(): void {
    this.motion.forEach(animation => animation.cancel());
    this.motion = [];
  }

  private animate(el: HTMLElement, frames: Keyframe[], duration: number, delay = 0): void {
    const animation = el.animate?.(frames, { duration, delay, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'backwards' });
    if (animation) this.motion.push(animation);
  }

  private changeSize(): void {
    this.stopMotion();
    const before = this.el.getBoundingClientRect();
    this.navigation.close();
    if (this.movable.maximized && this.movable.floating) this.movable.dock();
    this.movable.toggleMaximize();
    this.layout();
    const after = this.el.getBoundingClientRect();
    if (!before.width || !after.width || !after.height) return;
    const transform = `translate(${before.left - after.left}px,${before.top - after.top}px) scale(${before.width / after.width},${before.height / after.height})`;
    this.animate(this.el, [{ transform, transformOrigin: '0 0' }, { transform: 'none', transformOrigin: '0 0' }], 290);
    this.animate(this.viewport.scroll, [{ opacity: .7, translate: '0 6px' }, { opacity: 1, translate: 'none' }], 210, 97);
  }

  get agentId(): string | null {
    if (this.target?.type === 'team') {
      const { run } = this.target;
      return run.members[run.leader].agentId;
    }
    return this.target?.type === 'live' ? this.target.id : null;
  }

  get teamId(): string | undefined {
    return this.target?.type === 'team' ? this.target.run.id : undefined;
  }

  private teamRevision = -1;

  showTeam(run: IntelligenceRun, send: TeamComposer['send']): void {
    const leader = run.members[run.leader];
    const target: TeamTarget = { type: 'team', id: 'team:' + run.id, run,
      composer: { name: leader.character.name, provider: leader.engine, send } };
    if (this.teamId !== run.id) {
      this.teamRevision = -1;
      this.select(target, null);
    } else {
      this.target = target;
    }
    if (this.teamRevision !== run.revision) {
      this.teamRevision = run.revision;
      this.viewport.snapshot({ agentId: target.id, entries: intelligenceTranscript(run), truncated: false });
    }
    this.render();
  }

  get isOpen(): boolean {
    return this.target !== undefined;
  }

  private readonly closeInteractiveForTransfer: () => void;

  openWorkTransfer(id: string, opener?: HTMLElement): void {
    const agent = this.ctx.agent(id);
    if (!agent || !transferAvailable(this.ctx, agent)) return;
    this.closeInteractiveForTransfer();
    this.open(id, opener);
    if (this.isOpen && this.agentId === id) this.workTransfer.open(agent, this.viewport.dialogue());
  }

  open(id: string, opener = focusedElement()): void {
    this.select({ type: 'live', id }, opener);
  }

  openSessionPreview(id: string, session: string): Promise<boolean> {
    if (this.agentId !== id) return Promise.resolve(false);
    return this.preview.openForSession(session);
  }

  openStartingCodex(launch: StartingCodexChat, opener = focusedElement()): void {
    this.select({ type: 'starting-codex', id: launch.id, launch }, opener);
  }

  finishStartingCodex(launchId: string, agentId: string): boolean {
    if (this.target?.type !== 'starting-codex' || this.target.id !== launchId) return false;
    this.select({ type: 'live', id: agentId }, null, true);
    return true;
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
    this.workTransfer.close();
    if (!this.target) return;
    const document = this.el.ownerDocument;
    const restoreFocus = document.activeElement === document.body || this.el.contains(document.activeElement);
    const opener = this.previousFocus;
    this.previousFocus = this.latestAgent = this.target = undefined;
    this.stream.close();
    this.suggestionPrompt = '';
    this.composer.clearSuggestion();
    this.footer.stop();
    this.stopMotion();
    this.monitor.cancelMotion();
    this.navigation.close();
    this.preview.stop();
    this.tabs.render(null);
    this.actions?.render(null);
    this.viewport.search.hide(false);
    if (!this.windowed) this.workspace.track(false, undefined);
    this.codexControls.render(undefined);
    this.question.render(undefined);
    this.viewport.presentQuestion();
    this.viewport.begin(false);
    this.el.hidden = true;
    if (restoreFocus && opener?.isConnected) opener.focus({ preventScroll: true });
    this.ctx.invalidate();
  }

  escape(): boolean {
    if (!this.target) return false;
    if (this.navigation.escape()) return true;
    if (this.viewport.search.isOpen) this.viewport.search.hide(this.el.contains(this.el.ownerDocument.activeElement));
    else if (this.monitor.escape() || this.preview.escape()) return true;
    else this.close();
    return true;
  }

  render(): void {
    const disconnected = this.officeConnection?.render(this.isOpen) ?? false;
    setHidden(this.offlineDraft, !disconnected);
    const target = this.target;
    if (!target) return;
    const id = this.agentId;
    const run = this.ctx.intelligenceRun;
    const live = id && this.ctx.agent(id) ? run?.members.some(member => member.agentId === id)
      ? teamOffice(this.ctx.store.snapshot, run)?.agents.find(agent => agent.id === id) : this.ctx.agent(id) : undefined;
    const team = target.type === 'team' ? target : undefined;
    if (live || team) this.latestAgent = live;
    this.paintHeader(target, live);
    this.tabs.render(live?.id ?? null);
    this.navigation.render(this.tabs.sessions, live ?? (target.type === 'live' ? this.latestAgent : undefined));
    this.actions?.render(live ?? null);
    this.workTransfer.render(team ? undefined : live);
    const composer = this.composer.render(live, target.id, team?.composer);
    this.permission?.render(live);
    const permission = this.permission?.visible ? this.permission.el : undefined;
    if (!this.windowed) this.workspace.track(false, live);
    const controls = this.codexControls.render(live);
    const direct = controls?.decision ? controls.el : undefined;
    const question = permission || direct ? undefined : this.question.render(live);
    const terminalQuestion = permission || direct || question ? undefined : this.terminalQuestion.render(live);
    if (!this.suggestionSession() || permission || direct || question || terminalQuestion) this.composer.clearSuggestion();
    const receipt = this.permission && !this.permission.receipt.hidden ? this.permission.receipt : undefined;
    this.viewport.presentQuestion(permission ?? direct ?? (question ? this.question.el : terminalQuestion ?? receipt ?? controls?.el), question?.questionUseId);
    const working = (team ? team.run.busy : live?.status === 'working') && !live?.permission && !this.ctx.store.replaying;
    const starting = target.type === 'starting-codex' && !target.launch.error;
    this.viewport.setLiveThinking((working && (this.connection === 'open' || (this.windowed && disconnected))) || (this.windowed && starting),
      team?.composer.name ?? live?.name ?? tr('The agent'));
    this.viewport.presentCards(this.preview.render(this.previewScope(target), composer === 'ready'));
    this.updateFooter(live);
    const title = team ? tr('Intelligence Center') : target.type === 'archive' ? target.session.title?.trim() || tr('Untitled session')
      : target.type === 'starting-codex' ? target.launch.project : this.latestAgent?.title?.trim() || this.latestAgent?.name || '';
    const titleElement = this.windowed ? this.headingTitle : this.caption;
    setText(titleElement, title || tr('Chat center'));
    setTitle(titleElement, title);
    const status = target.type === 'starting-codex' ? target.launch.error || (target.launch.uncertain ? unconfirmedLaunch()
      : tr("Starting the {0} session…", [target.launch.engine ?? 'Codex']))
      : this.connection === 'open' ? tr('Connected') : this.connection === 'failed' ? tr('Connection unavailable') : tr('reconnecting…');
    this.ring.update(live);
    this.monitor.render(live, title, status, target.type === 'archive' ? target.session : undefined);
    if (target.type === 'starting-codex') {
      const notice = target.launch.error || (target.launch.uncertain ? unconfirmedLaunch() : '');
      setHidden(this.alert, !notice);
      if (notice) setText(this.alertText, notice);
    }
    this.readReply();
  }

  private previewScope(target: Target): PreviewScope | undefined {
    if (target.type === 'archive') return { sessionId: target.session.sessionId, archiveProject: target.session.project };
    if (target.type === 'team' && target.run.leaderSession) {
      return { sessionId: target.run.leaderSession, teamId: target.run.id, previousLeaderSessions: target.run.previousLeaderSessions,
        folder: this.latestAgent && this.ctx.store.room(this.latestAgent.roomId)?.path };
    }
    const agent = target.type === 'live' || target.type === 'team' ? this.latestAgent : undefined;
    return agent && { sessionId: agent.sessionId, folder: agent.kind === 'main' ? this.ctx.store.room(agent.roomId)?.path : undefined };
  }

  private select(target: Target, opener: HTMLElement | null, keepTranscript = false): void {
    if (opener && !this.el.contains(opener)) this.previousFocus = opener;
    if (this.target?.type !== target.type || this.target.id !== target.id) {
      const switching = !this.el.hidden;
      this.stopMotion();
      this.monitor.cancelMotion();
      this.navigation.close();
      this.stream.close();
      this.target = target;
      this.latestAgent = undefined;
      this.setConnection('connecting');
      setHidden(this.retry, target.type === 'starting-codex');
      // The first live transcript frame replaces the queued prompt in the same window.
      if (!keepTranscript) this.viewport.begin(target.type === 'archive');
      if (target.type === 'starting-codex' && target.launch.text) {
        const { id, at, text } = target.launch;
        this.viewport.snapshot({ agentId: id, entries: [{ kind: 'user', id, at, text }], truncated: false });
      }
      this.el.classList.toggle('is-session', target.type === 'archive');
      if (this.el.hidden && !this.windowed) this.movable.restore();
      this.el.hidden = false;
      if (!this.opened && !this.windowed) {
        this.opened = true;
        if (innerWidth > 700 && !this.movable.floating) this.movable.toggleMaximize(true);
      }
      this.layout();
      this.connect();
      this.render();
      if (!keepTranscript && switching) {
        const selected = this.tabs.el.querySelector<HTMLElement>('[aria-selected="true"]');
        if (selected) this.animate(selected, [{ boxShadow: 'inset 0 2px var(--bitbuddies-color-action)' }, { boxShadow: 'inset 0 2px var(--bitbuddies-color-focus)' }], 116);
        this.animate(this.viewport.scroll, [{ opacity: .62, translate: '8px 0' }, { opacity: 1, translate: 'none' }], 192, 34);
      } else if (!keepTranscript) {
        this.animate(this.el, [{ opacity: .34, transform: 'translateY(8px) scale(.98)' }, { opacity: 1, transform: 'none' }], 230);
      }
      this.ctx.invalidate();
    }
    if (!keepTranscript) this.viewport.focus();
  }

  private connect(): void {
    const target = this.target;
    if (!target || target.type === 'starting-codex') return;
    if (target.type === 'team') { this.setConnection('open'); return; }
    const url = target.type === 'archive' ? sessionTerminalUrl(target.session.account, target.session.sessionId) : terminalUrl(target.id);
    this.stream.open(url);
  }

  private suggestionSession(): AgentInfo | undefined {
    if (this.target?.type !== 'live' || this.connection !== 'open' || !this.ctx.prefs.chatSuggestions ||
        (!this.ctx.store.mock && !access().messages) || this.ctx.store.replaying) return;
    const agent = this.ctx.agent(this.target.id);
    if (agent?.provider === 'codex' && agent.kind === 'main' && agent.canMessage && !agent.permission &&
        !['waiting', 'offline', 'done'].includes(agent.status)) return agent;
  }

  private offerSuggestion(turn: CompletedTurn | null): void {
    if (!turn) { this.composer.clearSuggestion(); return; }
    const agent = this.suggestionSession();
    if (!agent) return;
    const key = JSON.stringify([agent.provider, agent.account, agent.sessionId, turn.id]);
    if (key === this.lastSuggestionTurn) return;
    this.lastSuggestionTurn = key;
    this.composer.clearSuggestion();
    const stamp = this.composer.suggestionStamp(agent.id);
    if (stamp === undefined) return;
    const prompt = this.suggestionPrompt;
    const valid = () => {
      const current = this.suggestionSession();
      return current?.id === agent.id && current.account === agent.account && current.sessionId === agent.sessionId &&
        this.composer.suggestionStamp(agent.id) === stamp;
    };
    void withSuggestionTurn(key, valid, () => {
      const text = nextMessage(prompt, turn.reply);
      if (text) this.composer.showSuggestion(agent.id, stamp, text);
    }).catch(() => { /* An optional suggestion must never hold the composer. */ });
  }

  private setConnection(state: TranscriptConnection): void {
    this.connection = state;
    if (state !== 'open') {
      this.suggestionPrompt = '';
      this.viewport.setLiveThinking(false);
      this.composer.clearSuggestion();
    }
    setHidden(this.reconnecting, state !== 'reconnecting');
    setHidden(this.alert, state !== 'failed');
    if (state === 'failed') setText(this.alertText, this.target?.type === 'archive' ? archiveFailure() : agentFailure());
    this.viewport.setFailure(state === 'failed');
    this.ctx.invalidate();
  }

  private paintHeader(target: Target, live: AgentInfo | undefined): void {
    const archive = target.type === 'archive' ? target.session : undefined;
    const agent = archive ? undefined : this.latestAgent;
    const starting = target.type === 'starting-codex' ? target.launch : undefined;
    const name = archive ? archive.title?.trim() || tr("Untitled session") : starting?.project ?? agent?.name ?? tr("Agent");
    const officeRoom = agent && this.ctx.store.room(agent.roomId);
    setHidden(this.account, !archive);
    if (archive) updateAccountMark(this.account, this.ctx.account(archive.account), archive.account, archive.provider);
    setText(this.title, name);
    setTitle(this.title, archive ? name : '');
    setHidden(this.title, this.windowed && (name === agent?.title?.trim() || !agent?.title?.trim()));
    this.provider.render(starting ? (starting.engine ? 'claude' : 'codex') : archive || agent ? providerOf(archive ?? agent) : undefined);
    setHidden(this.role, !agent && target.type !== 'team');
    this.role.classList.toggle('is-worker', !!agent && teamSeat(agent)?.orchestrator === false);
    if (target.type === 'team' || agent && teamSeat(agent)?.orchestrator) {
      setVariant(this.role, 'ui-role--', 'orchestrator');
      setText(this.role, tr('Orchestrator'));
    } else if (agent) {
      setVariant(this.role, 'ui-role--', teamSeat(agent) ? 'sub' : agent.kind);
      setText(this.role, teamRole(agent) ?? roleLabel(agent));
    }
    const roomLabel = target.type === 'team' ? [target.composer.name, target.run.project].join(' · ') : archive ? [sessionProjectName(archive), formatDateTime(archive.firstAt ?? archive.lastAt)].join(' · ')
      : this.windowed ? [agent?.name, officeRoom?.name, agent?.gitBranch].filter(Boolean).join(' · ')
      : officeRoom ? tr("room {0}", [officeRoom.name]) : '';
    setText(this.room, roomLabel);
    setTitle(this.room, archive ? archive.project ?? archive.projectDir : officeRoom?.path ?? '');
    setHidden(this.room, !roomLabel);
    if (this.windowed) setText(this.composerProject,
      [officeRoom?.name ?? (archive ? sessionProjectName(archive) : starting?.project), agent?.gitBranch].filter(Boolean).join(' · '));
    const executor = access().executor;
    setText(this.composerLocation, executor ?? tr('This computer'));
    setHidden(this.composerLocation, !this.ctx.store.mock && !access().local && !executor);
    setAttr(this.el, 'aria-label', archive ? tr("Session {0} terminal", [name]) : tr("{0}'s terminal", [name]));
    this.el.classList.toggle('is-gone', target.type !== 'team' && !starting && !archive && !live);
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
    if (target.type === 'starting-codex') {
      const status = { kind: target.launch.error ? 'ended' : 'working', text: target.launch.error ? tr('Connection unavailable')
        : target.launch.uncertain ? unconfirmedLaunch() : tr("Starting the {0} session…", [target.launch.engine ?? 'Codex']) } as const;
      this.footer.update(status, now);
    } else if (target.type === 'archive') {
      const lastAt = Math.max(target.session.lastAt, this.viewport.latest);
      const text = sessionEndedText(lastAt, now);
      this.footer.update({ kind: 'ended', text }, now, text + ' (' + formatDateTime(lastAt) + ')');
    } else {
      if (target.type === 'team' && (!live || target.run.busy || target.run.failed)) {
        const { run } = target;
        const text = run.failed ? tr('The engine could not confirm the session or message.')
          : run.queued ? tr('Queued requests: {0}', [run.queued]) : run.busy ? tr('The team is working.') : tr('Connected');
        this.footer.update({ kind: run.failed ? 'ended' : run.busy ? 'working' : 'idle', text }, now);
        return;
      }
      const agent = live ?? this.ctx.agent(target.id);
      this.footer.update(terminalFooter(agent, this.ctx.store.snapshot?.agents ?? [], now), now);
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
