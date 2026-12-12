// Deterministic office rehearsal for mock mode and sample recordings. No tools execute.
import type { AccountInfo, Activity, AgentInfo, FeedItem, Notice, OfficeSnapshot, PermissionDecision, RoomInfo, ShellJob } from '../types';
import { describePrompt, describeShellJob, describeTool, SHELL_DONE_TOOL, SHELL_WAIT_TOOL, SPECIAL, type ActivityDescription, type ShellOutcome } from '../activity';
import { ASK_TOOL } from '../answers';
import { describeGitHubEvent, GITHUB_TOOL, RoomEffects } from '../github';
import { hash32, mulberry32 } from '../hash';
import { describeMessage, MESSAGE_TOOL } from '../messages';
import { DemoRepositoryClock } from './repository-clock';
import { demoProfiles, type DemoAccount } from './profiles';
import { demoCodexPermission, demoPermission, type DemoPermissionKind } from './permission';
import { tr } from '../i18n';

import { nextTool } from './activity-cards';
import { chooseDemoName } from './cast';
import { interpretDemoDecision } from './decision';
import { DemoDraws, demoNamesInUse } from './draws';
import { QuotaRehearsal } from './quota';
import { DemoPublication } from './publication';
import { DemoRoomLedger } from './rooms';
import { PROJECTS, backgroundJobs, foregroundJobs, type DemoProject } from './workloads';
export { DEMO_PROJECT_NAMES } from './workloads';

const SUB_TYPES = ['Explore', 'general-purpose', 'Plan', 'code-reviewer', 'test-runner'];
const SUB_TASKS = [
  tr("Mark the entry point on the project board"),
  tr("Read the route before the first change"),
  tr("Look up a working example in the guide"),
  tr("Check the change in a clean run"),
  tr("Follow the failing input back to its source"),
  tr("Sketch the smallest step we can ship"),
  tr("Pick one edge case the tests don't cover"),
  tr("Trace the first error in the run log"),
];
const MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-fable-5-1'];
/** Models for the Codex sessions. */
const CODEX_MODELS = ['gpt-5.3-codex', 'gpt-5.2-codex', 'gpt-5.1-codex-mini'];
/** Papers from the Codex subagents (the `agent_role` from whom the Codex fires). */
const CODEX_SUB_ROLES = ['explorer', 'worker', 'reviewer'];
/** Part of the new sessions opening in Codex (decided by session id hash). */
const CODEX_SHARE = 30;

const SHELL_CHANCE = 0.35;
/** Chance, with each action, to run a long command in the foreground (at most one per turn). */
const FOREGROUND_CHANCE = 0.07;
/** Chance of a second-plan shell failing. */
const SHELL_FAIL_CHANCE = 0.15;

/** The demo holds a Codex message until the next simulated inbox scan. */
const CODEX_QUEUE_MIN_MS = 2_000;
const CODEX_QUEUE_SPREAD_MS = 6_000;

type Phase = 'working' | 'waiting' | 'idle' | 'delegating' | 'shell' | 'leaving';

type PendingCommand = { job: ShellJob; finish: number; outcome: ShellOutcome };

interface SimAgent {
  info: AgentInfo;
  project: DemoProject;
  rng: () => number;
  phase: Phase;
  phaseUntil: number;
  nextActionAt: number;
  actionsLeft: number;
  children: string[];
  closeAt: number;
  removeAt?: number;
  commands: PendingCommand[];
  /** Foreground command running until this instant. */
  foregroundUntil?: number;
  /** He has already fired shell (second plane) or long command (first plane) in this turn. */
  shelledThisTurn: boolean;
  foregroundThisTurn: boolean;
}

export interface DemoTickResult {
  changed: boolean;
  feed: FeedItem[];
  notices: Notice[];
}

export interface DemoOptions {
  seed?: number;
  /** Speed multiplier (2 = everything happens 2 x faster). */
  speed?: number;
  /** How many main sessions to keep open (approx.). */
  sessions?: number;
  /** Id prefix (the server uses "demo:" not to collide with real data). */
  idPrefix?: string;
  /** Codex account always "no quota" (screen captures and tests); without this, it runs out of quota only once in a while. */
  codexNoQuota?: boolean;
}

const OFFLINE_GRACE_MS = 20_000;
const DONE_GRACE_MS = 25_000;

export class DemoSimulator {
  private rng: () => number;
  private speed: number;
  private readonly draws: DemoDraws;
  private target: number;
  private prefix: string;
  /** Tag of this instance: agentes/atividades/avisos ids do not repeat when reconnecting the demo. */
  private tag: string;
  private readonly accounts: DemoAccount[];
  private agents = new Map<string, SimAgent>();
  private requests = new Map<string, SimAgent>();
  private mail = new Map<string, { messages: string[]; readyAt: number }>();
  private readonly rooms = new DemoRoomLedger();
  private readonly publication = new DemoPublication();
  private seq = 0;
  private nextSpawnAt = 0;
  private startedAt: number;
  private readonly quota: QuotaRehearsal;
  private readonly repository: DemoRepositoryClock;
  private readonly effects = new RoomEffects();
  private readonly codexAccount: DemoAccount;
  /** Used to pair the first Claude and Codex sessions in the opening scene. */
  private mainsSpawned = 0;

  constructor(opts: DemoOptions = {}, now = Date.now()) {
    const seed = opts.seed ?? hash32(String(now));
    this.rng = mulberry32(seed);
    this.speed = opts.speed ?? 1;
    this.draws = new DemoDraws(this.rng, this.speed);
    this.repository = new DemoRepositoryClock(seed, now, this.speed);
    this.startedAt = now;
    this.tag = now.toString(36);
    this.prefix = opts.idPrefix ?? '';
    this.target = opts.sessions ?? 4;

    const { claude, codex } = demoProfiles(this.prefix);
    this.accounts = claude;
    this.codexAccount = codex;
    this.quota = new QuotaRehearsal(claude.map(account => account.id), codex.id, now,
      this.rng, mulberry32((seed ^ 0x3c6ef372) >>> 0), this.speed, Boolean(opts.codexNoQuota));
    this.fillOpeningScene(now);
    this.nextSpawnAt = now + this.draws.delay(20_000, 40_000);
    this.publication.discardOpeningMessages();
  }

  private fillOpeningScene(now: number): void {
    let remaining = this.target - 1;
    while (remaining-- > 0) this.spawnSession(now, true);
    const opening = this.agents.values().next().value;
    if (opening) this.startBackgroundShells(opening, now, true);
  }

  /** Changes how many main sessions to keep open (the timelapse generator varies this throughout the day). */
  setSessions(n: number): void {
    this.target = Math.max(0, Math.floor(n));
  }

  /**
   * Message sent by the office to a main agent (fiction: nothing goes to a real session): the activity "Message by
   * BitBuddies " and, if he was for nothing, the next shift starts soon, as if he answered. false = unknown agent,
   * subagent or who has already left.
   */
  receiveMessage(agentId: string, text: string, now = Date.now()): boolean {
    const recipient = this.agents.get(agentId);
    if (!recipient || recipient.info.kind !== 'main' || !recipient.info.canMessage || recipient.removeAt !== undefined) return false;
    if (recipient.info.provider === 'codex') {
      const salt = hash32([agentId, text, now].join(':'));
      const scheduled = now + (CODEX_QUEUE_MIN_MS + salt % CODEX_QUEUE_SPREAD_MS) / this.speed;
      const batch = this.mail.get(agentId);
      if (batch) {
        batch.messages.push(text);
        batch.readyAt = Math.max(batch.readyAt, scheduled);
      } else {
        this.mail.set(agentId, { messages: [text], readyAt: scheduled });
      }
      return true;
    }
    this.activity(recipient, now, describeMessage(text));
    if (recipient.phase === 'idle') recipient.phaseUntil = Math.min(recipient.phaseUntil, now + this.draws.delay(1_500, 3_000));
    return true;
  }

  /** Advance simulation to `now` . */
  tick(now: number): DemoTickResult {
    if (this.nextSpawnAt <= now) {
      let open = 0;
      for (const agent of this.agents.values()) {
        open += Number(agent.info.kind === 'main' && agent.phase !== 'leaving');
      }
      if (open < this.target) this.spawnSession(now, false);
      this.nextSpawnAt = now + this.draws.delay(25_000, 70_000);
    }
    // Delegation adds agents while iterating. Fresh workers get their first
    // turn on the next tick, never inside the call that created them.
    const roster = Array.from(this.agents.values());
    roster.forEach(agent => this.step(agent, now));
    if (this.repository.cue(now)) this.gitHubEvent(now);
    if (this.effects.prune(now)) this.publication.mark();
    this.gc(now);
    return this.publication.publish();
  }

  snapshot(now = Date.now()): OfficeSnapshot {
    const sessions = new Map<string, number>();
    const roster: AgentInfo[] = [];
    for (const { info } of this.agents.values()) {
      if (info.kind === 'main' && info.status !== 'offline') {
        sessions.set(info.account, 1 + (sessions.get(info.account) ?? 0));
      }
      roster.push(info);
    }
    const accounts = this.accounts.concat(this.codexAccount).map(account => ({
      ...account, sessions: sessions.get(account.id) ?? 0, ...this.quota.view(account.id, now),
    }));
    const rooms = Array.from(this.rooms.values(), room => {
      const current = this.effects.get(room.id, now);
      return { ...room, ...(current && { effect: { ...current } }) };
    });
    return { rev: this.publication.revision, serverTime: now, agents: structuredClone(roster), accounts, rooms,
      meta: { demo: true, sources: [], startedAt: this.startedAt, version: 'demo' } };
  }

  decidePermission(requestId: string, decision: PermissionDecision, now = Date.now()): boolean {
    const agent = this.requests.get(requestId);
    const request = agent?.info.permission;
    if (!agent || agent.phase !== 'waiting' || request?.id !== requestId) return false;
    const delivery = interpretDemoDecision(request, decision);
    if (!delivery) return false;

    this.dismissRequest(agent);
    if (delivery.deliverTo === 'terminal') {
      agent.phaseUntil = Math.min(agent.phaseUntil, now + this.draws.delay(3_000, 8_000));
    } else {
      this.activity(agent, now, delivery.record);
      this.resumeFromWaiting(agent, now);
    }
    return true;
  }

  forcePermission(now = Date.now(), kind?: DemoPermissionKind, provider: 'claude' | 'codex' = 'claude', duration?: number, hidden: readonly string[] = []): string | undefined {
    const choices: Partial<Record<SimAgent['phase'], SimAgent>> = {};
    for (const agent of this.agents.values()) {
      if (!hidden.includes(agent.info.account) && agent.info.kind === 'main' && agent.removeAt === undefined && (agent.info.provider ?? 'claude') === provider) {
        choices[agent.phase] ??= agent;
      }
    }
    const selected = choices.working ?? choices.idle ?? choices.shell;
    if (!selected) return undefined;
    if (!choices.working) selected.actionsLeft = 3;
    this.askPermission(selected, now, kind, duration);
    return selected.info.id;
  }

  private askPermission(agent: SimAgent, now: number, kind?: DemoPermissionKind, duration?: number): void {
    this.dismissRequest(agent);
    const id = this.prefix + ['perm', this.tag, ++this.seq].join('-');
    const onCodex = agent.info.provider === 'codex';
    const request = onCodex
      ? demoCodexPermission(id, agent.project, agent.rng, now)
      : demoPermission(id, agent.project, agent.rng, now, kind);
    agent.phase = 'waiting';
    agent.phaseUntil = now + (duration ?? this.draws.delay(25_000, 50_000));
    if (duration !== undefined) request.expiresAt = agent.phaseUntil;
    agent.info.permission = request;
    this.requests.set(id, agent);

    const reason = onCodex ? tr("approve a command")
      : request.tool === ASK_TOOL ? tr("answer a question") : tr("approve a permission");
    agent.info.waitingFor = reason;
    this.setStatus(agent, 'waiting', now);
    this.activity(agent, now, SPECIAL.waiting(reason));
    this.notice(now, 'alert', tr("✋ Over to you in {1}. {0} asks you to {2}.", [agent.info.name, agent.project.name, reason]), agent.info.id, agent.info.roomId);
  }

  private dismissRequest(agent: SimAgent): void {
    const request = agent.info.permission;
    if (!request) return;
    this.requests.delete(request.id);
    delete agent.info.permission;
    this.publication.mark();
  }

  private resumeFromWaiting(agent: SimAgent, now: number): void {
    this.dismissRequest(agent);
    agent.info.waitingFor = undefined;
    this.continueTurn(agent, now, this.draws.delay(800, 1_500));
  }

  private ensureRoom(project: DemoProject, now: number): RoomInfo {
    const { room, created } = this.rooms.acquire(this.prefix, project, now);
    if (created) {
      this.notice(now, 'info', tr("🏗️ There is a place for {0} on the floor plan.", [room.name]), undefined, room.id);
      this.publication.mark();
    }
    return room;
  }

  private chooseWorkspace(warm: boolean, serial: number): { project: DemoProject; paired: boolean } {
    const open = new Set(Array.from(this.rooms.values(), room => room.name));
    const reuse = open.size > 0 && this.rng() < 0.35;
    const available = PROJECTS.filter(project => open.has(project.name) === reuse);
    const chosen = this.draws.choose(available.length > 0 ? available : PROJECTS);
    if (warm && serial === 1) {
      const first = this.agents.values().next().value;
      if (first) return { project: first.project, paired: true };
    }
    return { project: chosen, paired: false };
  }

  private avatar(
    identity: Pick<AgentInfo, 'id' | 'sessionId' | 'roomId' | 'account'>, appearanceKey: string,
    status: AgentInfo['status'], now: number,
  ) {
    const { name, look, seed: appearanceSeed } = chooseDemoName(appearanceKey, demoNamesInUse(this.agents.values()));
    return {
      ...identity, name, look, appearanceSeed, status, seed: hash32(identity.id),
      startedAt: now, lastEventAt: now, statusSince: now, recent: [],
      stats: { toolCalls: 0, tokensIn: 0, tokensOut: 0, subagents: 0 },
    };
  }

  private scheduleAgent(
    info: AgentInfo, project: DemoProject, rng: () => number,
    schedule: { phase: 'idle' | 'working'; deadline: number; action: number; retirement?: number },
  ): SimAgent {
    const worker = info.kind === 'sub';
    const slot: SimAgent = {
      info, project, rng, phase: schedule.phase, phaseUntil: schedule.deadline, nextActionAt: schedule.action,
      actionsLeft: worker ? 99 : 0, closeAt: schedule.retirement ?? Infinity, children: [],
      commands: [], shelledThisTurn: worker, foregroundThisTurn: worker,
    };
    this.agents.set(info.id, slot);
    this.publication.mark();
    return slot;
  }

  private spawnSession(now: number, warm: boolean): void {
    const { project, paired } = this.chooseWorkspace(warm, this.mainsSpawned++);
    const room = this.ensureRoom(project, now);
    const number = ++this.seq;
    const tag = [this.tag, number, Math.floor(this.rng() * 1e9).toString(36)].join('-');
    const sessionId = this.prefix + 'sess-' + tag;
    const id = (this.prefix || 'demo:') + this.tag + '-' + number;
    const codex = paired || !warm && hash32('codex:' + sessionId) % 100 < CODEX_SHARE;
    const rng = mulberry32(hash32(sessionId));
    const taskCount = 3 + Math.floor(rng() * 2);
    const account = this.accounts[this.rng() < 0.6 ? 0 : 1];
    const raw = this.avatar({ id, sessionId, roomId: room.id, account: codex ? this.codexAccount.id : account.id }, sessionId, 'idle', now);
    const branches = ['main', 'develop', 'feat/queue', 'fix/retries'];
    const info: AgentInfo = {
      ...raw,
      kind: 'main', role: tr("Main agent"), title: this.draws.choose(project.prompts, rng),
      tasks: project.tasks.slice(0, taskCount).map((title, i) => ({ id: String(i + 1), title, status: 'pending' })),
      model: this.draws.choose(codex ? CODEX_MODELS : MODELS, rng),
      gitBranch: this.draws.choose(branches, rng),
      permissionMode: codex ? 'on-request' : 'default',
      stats: { ...raw.stats, linesAdded: 0, linesRemoved: 0, ...(!codex && { costUSD: 0 }) },
      canMessage: true,
      ...(codex && { provider: 'codex' }),
    };
    this.scheduleAgent(info, project, rng, {
      phase: 'idle', action: now,
      deadline: now + (warm ? this.draws.delay(0, 8_000) : this.draws.delay(2_000, 5_000)),
      retirement: now + this.draws.delay(150_000, 420_000),
    });
    if (!warm) this.notice(now, 'info', tr("👋 {0} took a desk in {1}{2}", [
      info.name, project.name, codex ? '' : ' (' + account.name + ')',
    ]), id, room.id);
  }

  private spawnSub(parent: SimAgent, now: number): void {
    const lead = parent.info;
    const provider = lead.provider;
    const { roomId, account, model, gitBranch, sessionId } = lead;
    ++this.seq;
    const id = sessionId + ':a' + Math.floor(this.rng() * 1e12).toString(16);
    const rng = mulberry32(hash32(id));
    const title = this.draws.choose(SUB_TASKS, rng);
    const role = this.draws.choose(provider === 'codex' ? CODEX_SUB_ROLES : SUB_TYPES, rng);
    const agent = this.scheduleAgent({
      ...this.avatar({ id, roomId, account, sessionId }, id, 'working', now),
      kind: 'sub', title, role, parentId: lead.id, model, gitBranch, tasks: [],
      background: rng() < 0.3, ...(provider && { provider }),
    }, parent.project, rng, {
      phase: 'working', deadline: now + this.draws.delay(18_000, 55_000), action: now + this.draws.delay(1_500, 3_000),
    });
    parent.children.push(id);
    lead.stats.subagents += 1;
    this.activity(agent, now, { kind: 'prompt', icon: '📨', text: tr("On the board now: “{0}”", [title]), detail: title });
  }

  private step(agent: SimAgent, now: number): void {
    if (agent.removeAt !== undefined) return;
    if (agent.info.kind === 'sub') {
      this.stepSub(agent, now);
      return;
    }

    if (agent.phase === 'idle') {
      this.deliverInbox(agent, now);
      if (agent.closeAt <= now) {
        agent.phase = 'leaving';
        agent.removeAt = now + OFFLINE_GRACE_MS;
        delete agent.info.canMessage;
        this.setStatus(agent, 'offline', now);
        this.notice(now, 'info', tr("🚪 {0} signed off and left the floor.", [agent.info.name]), agent.info.id, agent.info.roomId);
      } else if (agent.phaseUntil <= now) {
        this.startTurn(agent, now);
      }
      return;
    }

    if (agent.phase === 'waiting') {
      if ((agent.info.permission?.expiresAt ?? Infinity) <= now) {
        this.dismissRequest(agent);
      }
      if (now >= agent.phaseUntil) this.resumeFromWaiting(agent, now);
      return;
    }

    if (agent.phase === 'delegating') {
      const hasWorker = agent.children.some(id => this.agents.get(id)?.info.status === 'working');
      if (!hasWorker) {
        agent.children.length = 0;
        this.continueTurn(agent, now, this.draws.delay(2_000, 4_000));
        this.activity(agent, now, { kind: 'think', icon: '📥', text: tr("Reading the notes from each desk") });
      }
      return;
    }

    const returning = agent.phase === 'shell';
    if (!returning && (agent.phase !== 'working' || now < agent.nextActionAt)) return;
    if (agent.foregroundUntil !== undefined) this.endForeground(agent);

    const finished = this.collectJobs(agent, now);
    if (returning) {
      if (finished) {
        agent.actionsLeft = 1 + Math.floor(agent.rng() * 3);
        this.continueTurn(agent, now, this.draws.delay(2_000, 3_500));
      }
    } else if (finished) {
      agent.actionsLeft = Math.max(1, agent.actionsLeft);
      this.continueTurn(agent, now, this.draws.delay(2_000, 3_500));
    } else if (agent.actionsLeft > 0) {
      this.performAction(agent, now);
    } else {
      this.finishTurn(agent, now);
    }
  }

  private continueTurn(agent: SimAgent, now: number, delay: number): void {
    agent.phase = 'working';
    agent.nextActionAt = now + delay;
    this.setStatus(agent, 'working', now);
  }

  private deliverInbox(agent: SimAgent, now: number): void {
    const box = this.mail.get(agent.info.id);
    if (box === undefined || now < box.readyAt) return;
    this.mail.delete(agent.info.id);
    for (const text of box.messages) this.activity(agent, now, describeMessage(text));
    agent.phaseUntil = Math.min(agent.phaseUntil, now + 1_500 / this.speed);
    agent.closeAt = Math.max(agent.closeAt, now + 30_000 / this.speed);
  }

  private startTurn(agent: SimAgent, now: number): void {
    const prompt = this.draws.choose(agent.project.prompts, agent.rng);
    agent.info.title = prompt;
    agent.actionsLeft = 5 + Math.floor(agent.rng() * 9);
    agent.shelledThisTurn = false;
    agent.foregroundThisTurn = false;
    this.continueTurn(agent, now, this.draws.delay(1_200, 2_500));
    this.activity(agent, now, describePrompt(prompt));
    this.advanceTask(agent, 'in_progress');
  }

  private collectJobs(agent: SimAgent, now: number): boolean {
    const finished = agent.commands.filter(command => command.finish <= now);
    if (!finished.length) return false;
    agent.commands = agent.commands.filter(command => command.finish > now);
    const complete = new Set(finished.map(command => command.job.id));
    this.setShells(agent, (agent.info.shells ?? []).filter(job => !complete.has(job.id)));
    for (const command of finished) this.finishShell(agent, command, now);
    return true;
  }

  private finishTurn(agent: SimAgent, now: number): void {
    if (agent.commands.length) {
      this.waitForShells(agent, now, false);
      return;
    }
    if (!agent.shelledThisTurn && agent.rng() < SHELL_CHANCE) {
      this.startBackgroundShells(agent, now, false);
      return;
    }

    agent.phase = 'idle';
    agent.phaseUntil = now + this.draws.delay(20_000, 75_000);
    this.advanceTask(agent, 'completed');
    this.activity(agent, now, SPECIAL.turnDone(this.draws.delay(40_000, 240_000) * this.speed));
    this.setStatus(agent, 'idle', now);
    this.notice(now, 'success', tr("✅ {0} marked the work in {1} complete.", [agent.info.name, agent.project.name]), agent.info.id, agent.info.roomId);
  }

  private performAction(agent: SimAgent, now: number): void {
    agent.actionsLeft -= 1;
    const chance = agent.rng();
    if (chance < 0.1) {
      this.askPermission(agent, now);
      return;
    }

    if (chance < 0.2 && !agent.children.length) {
      const size = 2 + Math.floor(agent.rng() * 3);
      this.activity(agent, now, describeTool('Agent', { description: tr("Checking {0} parts of the project at once", [size]), subagent_type: 'general-purpose' }));
      for (let lane = 0; lane < size; lane += 1) this.spawnSub(agent, now);
      agent.phase = 'delegating';
      return;
    }

    if (agent.actionsLeft && !agent.foregroundThisTurn && chance < 0.2 + FOREGROUND_CHANCE) {
      this.startForeground(agent, now);
      return;
    }

    this.activity(agent, now, nextTool(agent.project, agent.info.tasks, agent.rng));
    agent.nextActionAt = now + this.draws.delay(1_800, 5_500);
  }

  private stepSub(agent: SimAgent, now: number): void {
    if (agent.info.status !== 'working') return;
    if (now < agent.phaseUntil) {
      if (now < agent.nextActionAt) return;
      this.activity(agent, now, nextTool(agent.project, agent.info.tasks, agent.rng));
      agent.nextActionAt = now + this.draws.delay(1_500, 4_500);
      return;
    }
    const { id, roomId, name, title, parentId, startedAt } = agent.info;
    const recipient = (parentId && this.agents.get(parentId)?.info.name) || tr("the agent");
    agent.removeAt = now + DONE_GRACE_MS;
    this.activity(agent, now, SPECIAL.turnDone(now - startedAt));
    this.setStatus(agent, 'done', now);
    this.notice(now, 'success', tr("📦 {2} has the result for “{1}” from {0}.", [name, title, recipient]), id, roomId);
  }

  private launchTool(
    agent: SimAgent, spec: { command: string; description: string },
    id: string, startedAt: number, now: number, background: boolean,
  ): ShellJob {
    const { label, command } = describeShellJob('Bash', spec);
    const job: ShellJob = { id, startedAt, background, label, kind: 'shell', ...(command && { command }) };
    this.activity(agent, now, describeTool('Bash', background ? { ...spec, run_in_background: true } : spec));
    return job;
  }

  private startBackgroundShells(agent: SimAgent, now: number, warm: boolean): void {
    const size = agent.rng() < .25 ? 2 : 1;
    const supplies = backgroundJobs();
    if (warm) {
      const title = this.draws.choose(agent.project.prompts, agent.rng);
      agent.info.title = title;
      this.activity(agent, now, describePrompt(title));
    }
    const backgroundSince = warm ? now - this.draws.delay(20_000, 150_000) : now;
    const jobs: ShellJob[] = [];
    for (let lane = 0; lane < size; lane += 1) {
      const [spec] = supplies.splice(Math.floor(agent.rng() * supplies.length), 1);
      const id = 'b' + Math.floor(this.rng() * 2 ** 40).toString(36);
      const finish = now + this.draws.delay(40_000, 150_000);
      const outcome = agent.rng() < SHELL_FAIL_CHANCE ? 'failed' : 'ok';
      const firstSeen = backgroundSince - (size - lane - 1) * 1_200;
      const job = this.launchTool(agent, spec, id, firstSeen, now, true);
      jobs.push(job);
      agent.commands.push({ job, finish, outcome });
    }
    this.setShells(agent, (agent.info.shells ?? []).concat(jobs));
    agent.shelledThisTurn = true;
    if (!warm) this.advanceTask(agent, 'completed');
    this.waitForShells(agent, now, !warm);
  }

  private waitForShells(agent: SimAgent, now: number, announce: boolean): void {
    const active = (agent.info.shells ?? []).filter(job => job.background);
    const first = active[0];
    agent.phase = 'shell';
    this.setStatus(agent, 'shell', now);
    this.activity(agent, now, SPECIAL.waitingShell(first?.label, active.length, first?.command));
    if (announce && first) this.notice(now, 'info', tr("⏳ {1} still has a command for {0}: {2}.", [
      agent.info.name, agent.project.name, first.label,
    ]), agent.info.id, agent.info.roomId);
  }

  private finishShell(agent: SimAgent, command: PendingCommand, now: number): void {
    const { job, outcome } = command;
    this.activity(agent, now, SPECIAL.shellDone(job.label, outcome, now - job.startedAt, job.command));
    const args = [agent.info.name, agent.project.name, job.label];
    const ok = outcome === 'ok';
    const text = ok ? tr("✅ A result for {0} in {1}: {2}.", args) : tr("❌ The command for {0} returned an error in {1}: {2}.", args);
    this.notice(now, ok ? 'success' : 'warn', text, agent.info.id, agent.info.roomId);
  }

  private gitHubEvent(now: number): void {
    const available: SimAgent[] = [];
    const recovering: SimAgent[] = [];
    for (const agent of this.agents.values()) {
      if (agent.info.kind !== 'main' || agent.phase !== 'working' && agent.phase !== 'idle') continue;
      available.push(agent);
      if (this.effects.get(agent.info.roomId, now)?.kind === 'alarm') recovering.push(agent);
    }
    if (!available.length) return;
    const selected = this.repository.actor(available, recovering);
    const room = selected.info.roomId;
    const alarm = this.effects.get(room, now)?.kind === 'alarm';
    const event = this.repository.event(alarm, selected.info.gitBranch);

    const text = describeGitHubEvent(event, selected.info.name, selected.project.name);
    this.activity(selected, now, text.activity);
    this.notice(now, text.level, text.notice, selected.info.id, room);
    this.effects.apply(room, event, now, selected.info.id);
  }

  private startForeground(agent: SimAgent, now: number): void {
    const spec = this.draws.choose(foregroundJobs(), agent.rng);
    const id = ['toolu_demo', this.tag, ++this.seq].join('_');
    const duration = this.draws.delay(15_000, 40_000);
    const job = this.launchTool(agent, spec, id, now, now, false);
    this.setShells(agent, (agent.info.shells ?? []).concat(job));
    agent.foregroundThisTurn = true;
    agent.nextActionAt = agent.foregroundUntil = now + duration;
  }

  private endForeground(agent: SimAgent): void {
    delete agent.foregroundUntil;
    this.setShells(agent, (agent.info.shells ?? []).filter(job => job.background));
  }

  private setShells(agent: SimAgent, jobs: ShellJob[]): void {
    if (!jobs.length) delete agent.info.shells;
    else agent.info.shells = jobs.sort((x, y) => x.startedAt - y.startedAt || x.id.localeCompare(y.id));
    this.publication.mark();
  }

  private advanceTask(agent: SimAgent, status: 'in_progress' | 'completed'): void {
    const tasks = agent.info.tasks;
    const active = tasks.find(task => task.status === 'in_progress');
    const task = status === 'completed' ? active : !active ? tasks.find(task => task.status === 'pending') : undefined;
    if (!task) return;
    task.status = status;
    this.publication.mark();
  }

  private setStatus(agent: SimAgent, status: AgentInfo['status'], now: number): void {
    if (agent.info.status === status) return;
    agent.info.status = status;
    agent.info.statusSince = now;
    this.publication.mark();
  }

  private activity(agent: SimAgent, now: number, caption: ActivityDescription & { tool?: string; error?: boolean }): void {
    const info = agent.info;
    const event: Activity = { ...caption, id: this.prefix + this.tag + '-a' + ++this.seq, at: now };
    info.activity = event;
    info.lastEventAt = now;
    info.recent.push(event);
    if (info.recent.length > 30) info.recent.shift();

    const record = info.stats;
    if (!syntheticTools.has(event.tool ?? '') && !nonToolKinds.has(event.kind)) record.toolCalls += 1;
    this.quota.sample(info.account, now, agent.rng);
    const draw = (min: number, max: number) => min + agent.rng() * (max - min);
    const input = Math.floor(draw(2_000, 14_000));
    record.tokensIn += input;
    if (info.kind === 'main') this.occupy(info, input, now);
    record.tokensOut += Math.floor(draw(80, 980));
    if (record.costUSD !== undefined) record.costUSD = Math.round((record.costUSD + draw(0, .04)) * 10_000) / 10_000;
    if (event.kind === 'edit' || event.kind === 'write') {
      record.linesAdded = (record.linesAdded ?? 0) + Math.floor(draw(0, 40));
      record.linesRemoved = (record.linesRemoved ?? 0) + Math.floor(draw(0, 15));
    }
    const { id, name, roomId, account } = info;
    this.publication.addActivity({
      id: event.id, agentId: id, agentName: name, roomId, account,
      roomName: this.rooms.title(roomId), activity: { ...event },
    });
  }

  /** The conversation grows with each call until the engine compacts it, as in a real transcript. */
  private occupy(info: AgentInfo, input: number, now: number): void {
    const limit = info.provider === 'codex' ? 258_400 : 200_000;
    const context = info.context ??= { used: 18_000 + (input % 7) * 9_000, limit, measuredAt: now };
    const used = (context.used ?? 0) + Math.floor(input * 1.7);
    if (used > limit * .9) {
      const after = Math.floor(limit * .11);
      context.lastCompaction = { at: now, before: used, after, automatic: true };
      context.used = after;
    } else context.used = used;
    context.measuredAt = now;
  }

  private notice(now: number, level: Notice['level'], text: string, agentId?: string, roomId?: string): void {
    this.publication.addNotice({
      id: this.prefix + this.tag + '-n' + ++this.seq, at: now, level, text,
      ...(agentId && { agentId }), ...(roomId && { roomId }),
    });
  }

  private gc(now: number): void {
    const occupied = new Set<string>();
    for (const [id, agent] of this.agents) {
      if (now >= (agent.removeAt ?? Infinity)) {
        this.dismissRequest(agent);
        this.agents.delete(id);
        this.mail.delete(id);
        this.publication.mark();
      } else {
        occupied.add(agent.info.roomId);
      }
    }
    if (this.rooms.retireVacant(occupied, now)) this.publication.mark();
  }
}

const syntheticTools = new Set([SHELL_WAIT_TOOL, SHELL_DONE_TOOL, GITHUB_TOOL, MESSAGE_TOOL]);
const nonToolKinds = new Set<Activity['kind']>(['prompt', 'done', 'wait', 'think']);
