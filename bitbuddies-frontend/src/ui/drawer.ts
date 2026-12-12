// Details drawer (right): selected agent or room. Codex agent: "Codex" seal, texts from it (where
// answer, the terminal, approval in place of permission mode, no cost) and the hint of the Codex hooks.
import type { Activity, AgentInfo, FeedItem, RoomInfo, ShellJob, TaskItem } from '../../../shared/types';
import { isDemoId } from '../../../shared/timeline';
import { CharacterEditor } from './character-editor';
import { attachScrollbar } from './component-motion';
import { MessageComposer } from './composer';
import type { OfficeViewContext, UiComponent, UiContext } from './context';
import { h, iconButton, KeyedList, setAttr, setHidden, setText, setTitle } from './dom';
import { formatInt } from './format';
import { activityPage, DrawerActivityLog } from './drawer-activity-log';
import { mountDrawerAgentSignals } from './drawer-agent-signals';
import type { ProjectGoals } from './project-goals';
import { agentActivity, agentCommands, agentCounters, agentTeam, agentWaitingNotice, terminalInDrawer } from './drawer-agent-data';
import { roomDetails } from './drawer-room-data';
import { DrawerMeasures } from './drawer-measures';
import { drawerCenterButton, DrawerPersonSummary } from './drawer-person-summary';
import { drawerCopy, drawerEvents, drawerShells, drawerTasks } from './drawer-rows';
import { DrawerSubject, drawerTransition } from './drawer-subject';
import { ICONS } from './icons';
import { taskProgress } from './model';
import { access } from '../net/access';
import { PermissionCard } from './permission';
import { mountRoomDrawerHeading } from './room-drawer-heading';
import { canRenameRoom } from './roomrename';
import { accountChipLabel, accountProvider, CODEX_LIVE_HINT, providerOf } from './provider';
import { dismissAgent as dismissAgentRequest, ptyControllable } from './ptyapi';
import { DrawerRoster } from './drawer-roster';
import { SessionActivity } from './session-activity';
import { SocialSection } from './social';
import type { TerminalControl } from './terminal';
import { Movable } from './movable';
import type { PtyControl } from './pty';
import { richText } from './usage';
import {
  createAccountMark,
  createProgress,
  updateAccountMark,
  updateProgress,
} from './widgets';
import { tr } from '../../../shared/i18n';
import type { Selection } from '../world/api';

/** Keep headings and live counts attached while rows change beneath them. */
class DrawerSection {
  readonly el: HTMLElement;
  private readonly heading: HTMLElement;
  private readonly detail = h('span', { class: 'ui-sec__extra' });

  constructor(title: string, ...body: (Node | null)[]) {
    this.heading = h('h3', { class: 'ui-sec__title', text: title });
    const header = h('div', { class: 'ui-sec__head' }, this.heading, this.detail);
    this.el = h('section', { class: 'ui-sec' }, header, ...body);
  }

  show(visible: boolean): void { setHidden(this.el, !visible); }

  caption(detail: string, title?: string): void {
    if (title !== undefined) setText(this.heading, title);
    setText(this.detail, detail);
  }
}

type DrawerOwner = { ctx: UiContext; terminal: TerminalControl; pty: PtyControl; goals: ProjectGoals };

class AgentView {
  readonly el: HTMLElement;
  private readonly subject = new DrawerSubject<AgentInfo>();
  private get id(): string { return this.subject.id; }
  private get last(): AgentInfo | null { return this.subject.report; }
  private readonly activityLog: DrawerActivityLog;

  private readonly summary: DrawerPersonSummary;
  /** Codex hooks tip for the active account. */
  private codexHint: HTMLElement;
  private termBtn: HTMLButtonElement;
  private termLabel: HTMLElement;
  /** The reason remains visible in place of an unavailable action. */
  private termWhy: HTMLElement;
  private terminalView?: ReturnType<typeof terminalInDrawer>;
  private readonly signals = mountDrawerAgentSignals();
  private readonly goalPanel = h('section', { class: 'ui-goal-agent', hidden: true });
  private perm?: PermissionCard;
  private shellsSec: DrawerSection;
  private shells: KeyedList<ShellJob>;
  /** Send message to the main agent by BitBuddies (bitbuddies-messages plugin). */
  private composer?: MessageComposer;
  private msgSec: DrawerSection;
  private tasksSec: DrawerSection;
  private tasksBar: HTMLElement;
  private tasks: KeyedList<TaskItem>;
  private teamSec: DrawerSection;
  private readonly team: DrawerRoster;
  private teamEmpty: HTMLElement;
  private timeline: KeyedList<Activity>;
  private timelineSec: DrawerSection;
  private timelineMore: HTMLButtonElement;
  private timelineLess: HTMLButtonElement;
  private stats: DrawerMeasures<StatKey>;
  private readonly sessionActivity = new SessionActivity();
  private readonly exact = [h('strong'),h('strong'),h('strong')];
  private social?: SocialSection;
  readonly character?: CharacterEditor;
  private sessionValue: HTMLElement;
  private linesPlus: HTMLElement;
  private linesMinus: HTMLElement;
  private termRo: HTMLElement;

  constructor(
    private ctx: OfficeViewContext,
    private readonly owner?: DrawerOwner,
  ) {
    this.activityLog = new DrawerActivityLog({
      frame: () => ({ replay: this.ctx.store.replaying, at: this.ctx.store.snapshot?.serverTime ?? 0 }),
      read: id => owner?.ctx.store.agentHistory(id) ?? Promise.resolve(ctx.agent(id)?.recent ?? []),
      changed: () => this.ctx.invalidate(),
    });
    this.character = owner ? new CharacterEditor(owner.ctx) : undefined;
    this.summary = new DrawerPersonSummary(
      ctx,
      this.character?.button ?? null,
      !!ctx.visit,
      owner ? (agent) => this.dismissAgent(agent, owner) : undefined,
    );

    // Terminal: The conversation of the session as Claude Code shows, live (only with local access).
    this.termLabel = h('span', { class: 'ui-term-cta__label', text: tr("Open terminal") });
    const termIcon = h('span', { class: 'ui-term-cta__icon', attrs: { 'aria-hidden': 'true' } });
    termIcon.innerHTML = ICONS.terminal;
    this.termBtn = h(
      'button',
      { class: 'ui-btn ui-term-cta', type: 'button', attrs: { 'aria-pressed': 'false' }, on: { click: () => this.toggleTerminal() } },
      termIcon,
      this.termLabel,
      (this.termRo = h('span', { class: 'ui-term-cta__ro', text: tr("live") })),
      h('kbd', { class: 'ui-kbd', text: 'T', attrs: { 'aria-hidden': 'true' } }),
    );

    this.termWhy = h('p', { class: 'ui-term-cta__why', hidden: true, attrs: { role: 'status' } });

    const shellList = h('ul', { class: 'ui-shells' });
    this.shellsSec = new DrawerSection(tr("Running shells"), shellList);
    this.shells = drawerShells(shellList, () => ctx.now());

    const nowSec = new DrawerSection(tr("Now"), this.signals.activity, owner ? this.signals.details : null);
    this.composer = owner ? new MessageComposer(owner.ctx, 'drawer') : undefined;
    this.msgSec = new DrawerSection(tr("Send message"), this.composer?.el ?? null);
    // On the phone the box is stuck in the bottom of the drawer while the conversation rolls (styles.css, .ui-sec-msg).
    this.msgSec.el.classList.add('ui-sec--msg');
    this.social = owner ? new SocialSection(owner.ctx) : undefined;
    this.perm = owner ? new PermissionCard(owner.ctx) : undefined;

    this.tasksBar = createProgress(tr("Task progress"));
    const tasksList = h('ul', { class: 'ui-tasks' });
    this.tasksSec = new DrawerSection(tr("Tasks"), this.tasksBar, tasksList);
    this.tasks = drawerTasks<TaskItem>(tasksList, task => task.id, task => ({ task }));

    this.team = new DrawerRoster(ctx);
    this.teamEmpty = h('p', { class: 'ui-muted ui-small', text: tr("No subagents right now.") });
    this.teamSec = new DrawerSection(tr("Subagents"), this.team.el, this.teamEmpty);

    const tl = h('ol', { class: 'ui-timeline' });
    this.timelineMore = h('button', { class: 'ui-btn ui-btn--sm', type: 'button', on: { click: () => { this.activityLog.revealMore(); this.ctx.invalidate(); } } });
    this.timelineLess = h('button', { class: 'ui-btn ui-btn--sm', type: 'button', text: tr("Show less"), on: { click: () => { this.activityLog.fold(); this.ctx.invalidate(); } } });
    this.timelineSec = new DrawerSection(tr("Timeline"), tl, h('div', { class: 'ui-timeline__more' }, this.timelineMore, this.timelineLess));
    this.timeline = drawerEvents<Activity>(tl, item => item.id, entry => ({ entry }), () => ctx.now());

    this.sessionValue = h('span', { class: 'ui-mono-inline' });
    this.linesPlus = h('span', { class: 'ui-plus' });
    this.linesMinus = h('span', { class: 'ui-minus' });
    this.stats = new DrawerMeasures<StatKey>([
      ['cost', tr("Estimated cost")],
      ['lines', tr("Lines"), h('span', { class: 'ui-lines' }, this.linesPlus, this.linesMinus)],
      ['subs', tr("Subagents launched")],
      ['model', tr("Model")],
      ['branch', 'Branch'],
      ['perm', tr("Permissions")],
      ['session', tr("Session"), h('span', { class: 'ui-copy-row' }, this.sessionValue, drawerCopy(() => this.last?.sessionId ?? '', tr("Copy session id")))],
      ['start', tr("Home")],
      ['duration', tr("Duration")],
      ['bg', tr("Execution")],
    ]);
    const readings = h('div', { class:'ui-agent-readings' }, ...[tr('Tool calls'),tr('Input tokens'),tr('Output tokens')].map((label,i) =>
      h('div', {}, h('span', {text:label}),this.exact[i])));
    const statsSec = new DrawerSection(tr("Stats"), this.sessionActivity.el, readings,
      h('details', {class:'ui-agent-stat-details', attrs:{open:true}}, h('summary',{text:tr('Session details')}),this.stats.el));
    statsSec.el.dataset.agentStats = '';
    this.codexHint = h('p', { class: 'ui-codex-hint', hidden: true }, ...richText(CODEX_LIVE_HINT));

    this.el = h(
      'div',
      { class: 'ui-drawer__view ui-agent-view' },
      this.summary.heading,
      this.character?.el,
      ...this.summary.tail,
      ...(owner ? [this.signals.attention, this.perm?.el, this.perm?.receipt, this.goalPanel, this.termBtn,
        this.termWhy, this.signals.shell, this.shellsSec.el] : []),
      nowSec.el,
      ...(owner ? [this.msgSec.el, this.social?.el, this.tasksSec.el, this.teamSec.el] : []),
      this.timelineSec.el,
      ...(owner ? [statsSec.el, this.codexHint] : []),
    );
  }

  open(id: string): void {
    if (!this.subject.select(id)) return;
    this.closeStats();
    this.character?.open(id);
    this.timeline.clear();
    this.tasks.clear();
    this.team.clear();
    this.shells.clear();
    this.signals.closeDetails();
    this.activityLog.select(id);
  }

  private toggleTerminal(): void {
    const view = this.terminalView;
    if (this.id && view?.enabled) (this.ctx.terminals ?? this.owner?.terminal)?.toggle(this.id,this.termBtn);
  }

  closeStats(): void {
    this.sessionActivity.resetSession();
  }

  toggleFollow(): void { this.summary.toggleFollow(); }

  private async dismissAgent(agent: AgentInfo, owner: DrawerOwner): Promise<boolean> {
    try {
      await dismissAgentRequest(agent.id);
      owner.ctx.announce(tr("{0}: session ended.", [agent.name]));
      return true;
    } catch (error) {
      owner.ctx.announce(tr("Couldn't end it: {0}", [error instanceof Error ? error.message : String(error)]));
      return false;
    }
  }

  render(): void {
    const { current: live, report: a } = this.subject.read(id => this.ctx.agent(id));
    if (!a) return;
    const now = this.ctx.now();
    const account = this.ctx.account(a.account);
    const room = this.ctx.store.room(a.roomId);
    const provider = providerOf(a);
    const codex = provider === 'codex';

    this.el.classList.toggle('is-gone', !live);
    const members = this.ctx.store.snapshot?.agents ?? [];
    const { status, since, wait, jobs } = this.owner ? agentCommands(a, !!live, members, now)
      : { status: a.status, since: a.statusSince, wait: null, jobs: [] };
    const dismissAvailable = !!this.owner && a.kind === 'main' && !isDemoId(a.id)
      && !this.ctx.store.replaying && !this.ctx.store.mock;
    this.summary.render({ agent: a, current: !!live, project: room, account, status, since, now, dismissAvailable });
    this.signals.showActivity(agentActivity(a, now));
    this.renderTimeline(a);

    const { owner, perm, composer, social } = this;
    if (!owner || !perm || !composer || !social) return;
    this.character?.render(a, !!live);
    owner.goals.agent(this.goalPanel, a, room);
    this.renderTerminalButton(!!live, owner);
    perm.render(live);
    const waiting = agentWaitingNotice({
      agent: a, live: !!live, provider, room, account, inlinePermission: perm.visible,
      canAnswerLocally: !this.ctx.store.mock && !!this.ctx.store.snapshot?.meta.terminal && access().permissions,
    });
    this.signals.showAttention(waiting);
    this.signals.showCommand(wait);
    this.shellsSec.show(jobs.length !== 0);
    this.shellsSec.caption(jobs.length > 1 ? String(jobs.length) : '');
    this.shells.sync(jobs);

    // Send message: only for main gifts (with the feature connected and the local page; without the plugin, the hint).
    this.msgSec.show(composer.render(live, this.id) !== 'off');

    // Social life (personality, wallet, wheels): only those in the office.
    if (live) social.render(a.id, now);
    else setHidden(social.el, true);

    // Tarefas.
    const tp = taskProgress(a.tasks);
    this.tasksSec.show(a.tasks.length !== 0);
    updateProgress(this.tasksBar, tp.completed, tp.total, tp.inProgress);
    this.tasksSec.caption(`${tp.completed}/${tp.total}`);
    this.tasks.sync(a.tasks);

    const team = agentTeam(a, members, id => this.ctx.agent(id));
    this.teamSec.caption(team.count, team.title);
    setText(this.teamEmpty, team.empty);
    setHidden(this.teamEmpty, team.rows.length !== 0);
    this.team.sync(team.rows);

    this.renderStats(a, now);
    this.sessionActivity.setAgent(a,!!live,this.ctx.store.replaying ? 'replay' : this.ctx.store.mock ? 'mock' : 'live',now);

    setHidden(this.codexHint, !codex || a.kind !== 'main' || !live || this.ctx.store.replaying || account?.codexHooksObserved === true);
  }

  private renderTimeline(a: AgentInfo): void {
    const log = this.activityLog.collect(a.recent);
    setHidden(this.timelineMore, log.more === 0);
    setText(this.timelineMore, tr("Show {0} more", [Math.min(activityPage, log.more)]));
    setHidden(this.timelineLess, !log.compactable);
    this.timeline.sync(log.rows);
    this.timelineSec.caption(log.total ? String(log.total) : '');
  }

  private renderTerminalButton(live: boolean, { terminal, pty }: DrawerOwner, provider = providerOf(this.last)): void {
    const router = this.ctx.terminals;
    const transcript = !!this.ctx.store.snapshot?.meta.terminal;
    const view = this.terminalView = terminalInDrawer({
      id: this.id, provider, live, transcript, access: access(),
      feature: router ? router.available : transcript,
      openId: router ? router.openAgentId : terminal.agentId,
      interactive: !!this.id && (router?.interactive(this.id) ?? false),
      takeover: pty.enabled && ptyControllable(this.last),
      replay: this.ctx.store.replaying,
    });
    const heldFocus = this.termBtn === document.activeElement;
    setHidden(this.termBtn,!view.enabled);
    setText(this.termWhy,view.hint);
    setHidden(this.termWhy,view.enabled || !view.hint);
    if (heldFocus && !view.enabled && view.hint) { this.termWhy.tabIndex = -1; this.termWhy.focus({preventScroll:true}); }
    setAttr(this.termBtn, 'aria-disabled', view.enabled ? null : 'true');
    setAttr(this.termBtn, 'aria-pressed', String(view.expanded));
    this.termBtn.classList.toggle('is-disabled', !view.enabled);
    this.termBtn.classList.toggle('is-on', view.expanded);
    setText(this.termLabel, view.label);
    setText(this.termRo, view.badge);
    setTitle(this.termBtn, view.hint);
  }

  private renderStats(a: AgentInfo, now: number): void {
    const { usage, modeLabel, edits } = agentCounters(a, now);
    const {tools: _tools, tokensIn: _input, tokensOut: _output, ...details} = usage;
    for (const key of Object.keys(details) as Array<keyof typeof details>) this.stats.set(key,details[key]);
    [a.stats.toolCalls,a.stats.tokensIn,a.stats.tokensOut].forEach((value,i) => setText(this.exact[i],formatInt(value)));
    this.stats.label('perm', modeLabel);
    this.stats.show('lines', !!edits);
    if (edits) {
      setText(this.linesPlus, edits.plus);
      setText(this.linesMinus, edits.minus);
    }
    setText(this.sessionValue, a.sessionId);
    setTitle(this.sessionValue, a.sessionId);
  }
}

type StatKey = 'cost' | 'lines' | 'subs' | 'model' | 'branch' | 'perm' | 'session' | 'start' | 'duration' | 'bg';

// ---------------------------------------------------------------- Views of the room

class RoomView {
  readonly el: HTMLElement;
  private readonly subject = new DrawerSubject<RoomInfo>();
  private get last(): RoomInfo | null { return this.subject.report; }
  private readonly header: ReturnType<typeof mountRoomDrawerHeading>;
  private accs: KeyedList<string>;
  private readonly agents: DrawerRoster;
  private agentsSec: DrawerSection;
  private agentsEmpty: HTMLElement;
  private tasksSec: DrawerSection;
  private tasksBar: HTMLElement;
  private tasks: KeyedList<{ task: TaskItem; owner: string; key: string }>;
  private feed: KeyedList<FeedItem>;
  private feedSec: DrawerSection;
  private newBtn: HTMLButtonElement;
  private newMsg: HTMLElement;
  private launchNotice = 0;

  constructor(
    private ctx: OfficeViewContext,
    private owner?: DrawerOwner,
  ) {
    this.newBtn = h('button', { class: 'ui-btn', type: 'button', text: tr("New session"), title: tr("Start Claude Code in this project's folder with a terminal you can type into."), on: { click: () => this.newSession() } });
    this.newMsg = h('p', { class: 'ui-room-start-error', role: 'status', hidden: true });
    this.header = mountRoomDrawerHeading(owner ? {
      copyPath: () => this.subject.report?.path ?? '',
      renameAt: position => owner.ctx.renameRoom?.(this.subject.id, position),
    } : undefined);
    const centerBtn = drawerCenterButton(ctx, 'room');

    const accsEl = h('div', { class: 'ui-acc-list' });
    const rows = new WeakMap<HTMLElement, { chip: HTMLElement; caption: HTMLElement }>();
    this.accs = new KeyedList<string>(accsEl, {
      animate: false,
      key: (id) => id,
      create: () => {
        const chip = createAccountMark('sm');
        const caption = h('span');
        const row = h('span', { class: 'ui-acc-item' }, chip, caption);
        rows.set(row, { chip, caption });
        return row;
      },
      update: (row, id) => {
        const { chip, caption } = rows.get(row)!;
        const account = ctx.account(id);
        updateAccountMark(chip, account, id);
        const description = accountChipLabel(account, id, accountProvider(account, id));
        setText(caption, description.replace(/ \((.+)\)$/, ' · $1'));
      },
    });

    this.agents = new DrawerRoster(ctx);
    this.agentsEmpty = h('p', { class: 'ui-muted ui-small', text: tr("No one in the room right now.") });
    this.agentsSec = new DrawerSection(tr("Agents"), this.agents.el, this.agentsEmpty);

    this.tasksBar = createProgress(tr("Room task progress"));
    const tasksList = h('ul', { class: 'ui-tasks' });
    this.tasksSec = new DrawerSection(tr("Tasks"), this.tasksBar, tasksList);
    this.tasks = drawerTasks<{task: TaskItem; owner: string; key: string}>(tasksList, row => row.key, row => row);

    const feedList = h('ol', { class: 'ui-timeline' });
    this.feedSec = new DrawerSection(tr("Recent activity"), feedList);
    this.feed = drawerEvents<FeedItem>(feedList, item => item.id, item => ({ entry: item.activity, owner: item.agentName }), () => ctx.now());

    this.el = h(
      'div',
      { class: 'ui-drawer__view ui-room-view' },
      this.header.element,
      this.header.closed,
      h('div', { class: 'ui-status' }, owner ? accsEl : null, h('span', { class: 'ui-status__actions' }, owner ? this.newBtn : null, centerBtn)),
      owner ? this.newMsg : null,
      this.agentsSec.el,
      owner ? this.tasksSec.el : null,
      this.feedSec.el,
    );
  }

  /** New session in the room folder, in the account of whoever is in it (or in the pattern). */
  private newSession(): void {
    const r = this.last;
    const pty = this.owner?.pty;
    if (!r || !pty?.enabled) return;
    // Only Claude Code account (nor Codex nor Demo); without any in the room, the server uses the pattern.
    const account = (this.ctx.store.snapshot?.agents ?? []).find((a) => a.roomId === r.id && ptyControllable(a))?.account;
    const operation = ++this.launchNotice;
    this.newMsg.hidden = true;
    pty.newSession(r.path, account).catch((err: Error) => {
      if (operation !== this.launchNotice) return;
      setText(this.newMsg, tr("Didn't work: {0}", [err.message]));
      this.newMsg.hidden = false;
    });
  }

  open(id: string): void {
    if (!this.subject.select(id)) return;
    this.launchNotice++;
    this.newMsg.hidden = true;
    this.agents.clear();
    this.tasks.clear();
    this.feed.clear();
  }

  render(): void {
    const { current: live, report: r } = this.subject.read(id => this.ctx.store.room(id));
    if (!r) return;
    this.header.update({ room: r, active: !!live, editable: !!live && !!this.owner && canRenameRoom(this.owner.ctx, r.id) });
    setHidden(this.newBtn, !this.owner?.pty.enabled);

    const snap = this.ctx.store.snapshot;
    const details = roomDetails(r.id, snap?.agents ?? [], snap?.accounts ?? [], this.ctx.store.feed);
    const { agents, tasks, progress, activity } = details;
    this.accs.sync(details.accounts);
    this.agentsSec.caption(agents.length ? String(agents.length) : '');
    setHidden(this.agentsEmpty, agents.length !== 0);
    this.agents.sync(agents);
    this.tasks.sync(tasks);
    updateProgress(this.tasksBar, progress.completed, progress.total, progress.inProgress);
    this.tasksSec.show(progress.total !== 0);
    this.tasksSec.caption(progress.completed + '/' + progress.total);
    this.feed.sync(activity);
    this.feedSec.show(activity.length !== 0);
  }
}

// ---------------------------------------------------------------- gaveta

export class Drawer implements UiComponent {
  readonly el: HTMLElement;
  private body: HTMLElement;
  private agentView: AgentView;
  private roomView: RoomView;
  private destination: Selection = null;
  private heading: HTMLElement;
  private movable: Movable;
  /** Warned when the drawer is released or returns to the place (the office's free area changes). */
  onLayoutChange: (() => void) | null = null;

  constructor(
    private ctx: OfficeViewContext,
    owner?: DrawerOwner,
  ) {
    this.agentView = new AgentView(ctx, owner);
    this.roomView = new RoomView(ctx, owner);
    this.heading = h('span', { class: 'ui-drawer__kind' });
    const close = iconButton(ICONS.close, tr("Close details (Esc)"), () => ctx.select(null));
    this.body = h('div', { class: 'ui-drawer__body', attrs: { id: 'ui-drawer-body' } });
    const bodyScroll = attachScrollbar(this.body, tr("Details"), ctx.signal);
    const bar = h('div', { class: 'ui-drawer__bar' }, this.heading, close);
    this.el = h(
      'aside',
      { class: 'ui-panel ui-drawer', attrs: { 'aria-label': tr("Details"), id: 'ui-drawer', 'aria-hidden': 'true' } },
      bar,
      bodyScroll.el,
    );
    // Drag through the loose bar to the drawer: floating, it no longer covers the side of the office.
    this.movable = new Movable(this.el, bar, { key: 'bitbuddies.move.drawer.r2', signal: ctx.signal, enabled: () => !ctx.isNarrow(), onChange: () => this.onLayoutChange?.() });
    this.el.inert = true;
  }

  get isOpen(): boolean {
    return this.destination !== null;
  }

  /** Release from the place (stretched by the bar). */
  get floating(): boolean {
    return this.movable.floating;
  }

  toggleFollow(): void {
    if (this.destination?.type === 'agent') this.agentView.toggleFollow();
  }

  render(): void {
    const sel = this.ctx.selection();
    this.navigate(sel);
    if (sel?.type === 'agent') {
      this.agentView.open(sel.id);
      setText(this.heading, this.ctx.agent(sel.id)?.kind === 'sub' ? tr("Subagent") : tr("Agent"));
      this.agentView.render();
    } else if (sel?.type === 'room') {
      this.roomView.open(sel.id);
      setText(this.heading, tr("Room"));
      this.roomView.render();
    }
  }

  private navigate(next: Selection): void {
    const from = this.destination;
    const transition = drawerTransition(from, next);
    if (transition === 'unchanged') return;
    this.destination = next;
    if (transition === 'replace-view') {
      if (from?.type === 'agent') { this.agentView.character?.close(); this.agentView.closeStats(); }
      const target = next ? (next.type === 'agent' ? this.agentView.el : this.roomView.el) : null;
      this.body.replaceChildren(...(target ? [target] : []));
      this.el.classList.toggle('is-open', target !== null);
      setAttr(this.el, 'aria-hidden', String(target === null));
      this.el.inert = target === null;
    }
    this.body.scrollTop = 0;
  }
}
