import { takeTaskDraft, recordLaunch, type TaskDraft } from '../projects/handoff';
import { tr } from '../../../shared/i18n';
import { messageError, type MessageSettings } from '../../../shared/messages';
import type { AgentInfo } from '../../../shared/types';
import { access } from '../net/access';
import { ChatLaunchView } from './chat-launch';
import { ChatModelControls } from './chat-model-controls';
import { projectFolder, ROOT_PROJECT, type CodexWorkspace } from './codex-workspace';
import { antigravityLimitNotice, exceedsAntigravityLimit } from './composer-model';
import type { StartingCodexChat, UiContext } from './context';
import { copyText, h, setHidden, setText } from './dom';
import { ProjectComposer, type Attachment } from './project-composer';
import { projectPathKey } from './project-icons';
import { antigravityRequest, hostLaunchPending, spawnRequest, unconfirmedLaunch, type AntigravityReply, type HostLaunchReply } from './spawn-operation';
import './project-center.css';

const storageKey = 'bitbuddies.project-center.recent';
const engineKey = 'bitbuddies.project-center.engine';
const launchesKey = 'bitbuddies.chat-launches';

type Engine = 'codex' | 'claude' | 'antigravity';
const ENGINES: readonly Engine[] = ['codex', 'claude', 'antigravity'];
const ENGINE_NAME: Record<Engine, string> = { codex: 'Codex', claude: 'Claude Code', antigravity: 'Antigravity' };

interface HostLaunch {
  project: string;
  path: string;
  engine: Exclude<Engine, 'codex'>;
  since: number;
  text: string;
  reveal: boolean;
  detached?: boolean;
  reply: HostLaunchReply & Partial<AntigravityReply>;
}
const HOST_CONFIRMATION_MS = 90_000;
const CODEX_CONFIRMATION_MS = 45_000;
interface CodexLaunch { project: string; chat: StartingCodexChat; reveal: boolean; opened: boolean; detached?: boolean }
interface FailedLaunch { id: string; project: string; engine: Engine; text?: string; error: string }

function storedEngines(): Record<string, Engine> {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(engineKey) ?? '{}');
    if (!data || typeof data !== 'object') return {};
    return Object.fromEntries(Object.entries(data)
      .map(([project, engine]) => [project, engine === 'claude-image-pilot' ? 'claude' : engine])
      .filter((entry): entry is [string, Engine] => ENGINES.includes(entry[1] as Engine)));
  } catch { return {}; }
}

function button(text: string, click: () => void, className = 'cp-quiet-button'): HTMLButtonElement {
  return h('button', { class: className, type: 'button', text, on: { click } });
}

function storedRecents(): string[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
    return Array.isArray(data) ? data.filter((id): id is string => typeof id === 'string').slice(0, 12) : [];
  } catch { return []; }
}

export class ChatLaunchController {
  readonly el: HTMLElement;
  private feedbackText = h('span');
  private feedbackSpinner = h('span', { class: 'bb-loading-spinner', attrs: { 'aria-hidden': 'true' }, hidden: true });
  private feedback = h('p', { class: 'cp-feedback', role: 'status', hidden: true }, this.feedbackSpinner, this.feedbackText);
  private recover = button(tr('Recover draft'), () => void this.recoverFailed());
  private dismiss = button(tr('Dismiss'), () => this.dismissFailed());
  private actions = h('div', { class: 'cp-close-failed', hidden: true }, this.recover, this.dismiss);
  private engines = storedEngines();
  private hostLaunches = new Map<string, HostLaunch>();
  private hostStarting = false;
  private composer: ProjectComposer;
  private recent = storedRecents();
  private project = '';
  private problem = '';
  private launches = new Map<string, CodexLaunch>();
  private failures: FailedLaunch[] = [];
  private dismissed = new Set<string>();
  private readonly chat: ChatLaunchView;
  private readonly chatModel: ChatModelControls;
  private preferredChatRoom = '';
  private taskDraft?: TaskDraft;
  private startedTasks = new Map<string, TaskDraft>();

  prepareTask(): void {
    this.taskDraft = takeTaskDraft();
  }

  constructor(
    private readonly ctx: UiContext,
    private readonly workspace: CodexWorkspace,
    openOffice: () => void,
    openSessions: () => void,
    private readonly activeConversation: () => string | null,
  ) {
    this.composer = new ProjectComposer(
      'cp-message',
      (project, text, attachments, skills) => this.sendRequest(project, text, attachments, skills),
      project => workspace.skills(project),
      workspace.images,
    );
    this.chatModel = new ChatModelControls('new-chat', key => key.startsWith('claude:')
      ? Promise.resolve({ models: this.workspace.data?.claudeModels ?? [] })
      : key.startsWith('antigravity:')
        ? this.workspace.antigravityModels()
        : this.workspace.effort(key.slice('codex:'.length)), { mode: 'launch', signal: ctx.signal });
    this.composer.mountChatOptions(this.chatModel.el);
    this.chat = new ChatLaunchView(this.ctx, this.composer.el, this.feedback, this.actions,
      project => this.selectProject(project), engine => this.chooseEngine(engine), openOffice, openSessions);
    this.el = this.chat.el;
    if (!ctx.store.mock) {
      this.composer.keepDraftsInSession('bitbuddies.new-chat-drafts');
      this.restoreLaunches();
    }
  }

  private recess(): void {
    for (const launch of this.launches.values()) launch.reveal = false;
    for (const launch of this.hostLaunches.values()) launch.reveal = false;
    this.chatModel.dismiss();
    this.composer.close();
    setHidden(this.el, true);
  }

  showChat(visible: boolean, room = '', focus = false): void {
    if (!visible) {
      if (!this.chat.el.hidden) this.recess();
      return;
    }
    if (room) this.preferredChatRoom = room;
    if (this.chat.el.hidden || focus) {
      setHidden(this.chat.el, false);
      this.render();
      this.composer.checkDictation();
      if (focus) this.composer.focus();
    }
  }

  private get active(): boolean { return !this.el.hidden; }
  private get connected(): boolean { return this.ctx.store.mock || this.ctx.store.connection === 'open'; }

  render(): void {
    const selection = this.ctx.selection();
    const current = this.activeConversation() ?? (selection?.type === 'agent' ? selection.id : undefined);
    this.workspace.track(this.active || this.launches.size > 0, current ? this.ctx.agent(current) : undefined);
    if (this.workspace.available() && this.revealCodex()) return;
    if (this.workspace.available() && this.revealHost()) return;
    if (!this.active) return;
    const data = this.workspace.data;
    const mock = this.ctx.store.mock;
    const projects = mock ? (this.ctx.store.snapshot?.rooms.map(room => room.name) ?? []) : (data?.projects ?? []);

    if (this.taskDraft && data && !this.project && (data.root || projects.length)) {
      const draft = this.taskDraft;
      if (!projects.includes(draft.project)) {
        this.problem = tr('The project folder is no longer available.');
        this.taskDraft = undefined;
      } else {
        this.project = draft.project;
        this.engines[this.project] = draft.engine;
        this.composer.prefill(this.project, draft.text);
      }
    }
    if (projects.length || this.rootAvailable()) {
      const desired = this.preferredChatRoom && projects.find(project => projectPathKey(this.projectPath(project)) === projectPathKey(this.preferredChatRoom));
      this.preferredChatRoom = '';
      if (desired) this.project = desired;
      if (!projects.includes(this.project) && !(this.project === ROOT_PROJECT && this.rootAvailable())) {
        this.project = this.recent.find(recent => projects.includes(recent)) ?? projects[0] ?? ROOT_PROJECT;
      }
    }
    const project = projects.includes(this.project) || (this.project === ROOT_PROJECT && this.rootAvailable()) ? this.project : '';
    const engine = this.engineFor(project);
    const launch = this.codexLaunch(project, engine);
    const host = this.hostLaunch(project, engine);
    const codex = engine === 'codex';
    const pending = !!(launch || host);
    const uncertain = launch?.chat.uncertain || (host && (host.reply.status === 'uncertain' || Date.now() - host.since >= HOST_CONFIRMATION_MS));
    const failed = !pending && this.failed(project, engine);
    const reason = (!this.workspace.available() ? tr('Starting new chats requires owner access to the office.') : '') ||
      (uncertain ? unconfirmedLaunch() : '') || this.problem || (this.connected ? this.workspace.refreshError : '') ||
      (failed ? failed.error : '') || (pending ? tr("Starting the {0} session…", [ENGINE_NAME[engine]]) :
        project && data && !this.engineAvailable(engine) ? tr("{0} is not available on the office computer yet.", [ENGINE_NAME[engine]]) : '');
    setText(this.feedbackText, reason);
    setHidden(this.feedbackSpinner, !pending || !!(this.problem || this.workspace.refreshError));
    setHidden(this.feedback, !reason);
    setHidden(this.actions, !failed && !uncertain);
    setHidden(this.recover, !failed || failed.text === '');
    const busy = this.workspace.busy || this.hostStarting;
    const modelsAvailable = codex && !mock && data?.effort === true && this.workspace.ready;
    const antigravityAvailable = engine === 'antigravity' && !mock && this.engineAvailable('antigravity');
    this.chatModel.syncKey(engine, project && (modelsAvailable || antigravityAvailable || (engine === 'claude' && !!data?.claudeModels?.length))
      ? `${engine}:${project}` : undefined);
    const options = (this.rootAvailable() ? [ROOT_PROJECT, ...projects] : projects).map(value => ({ value, label: this.projectLabel(value) }));
    this.chat.render(options, project, engine, option => this.engineAvailable(option), busy);
    this.composer.render(project && !mock ? {
      key: project, first: true, name: ENGINE_NAME[engine], pending: busy || pending,
      enabled: this.connected && this.engineAvailable(engine) && !busy && !pending,
      keepDraftEditable: !busy,
      antigravity: engine === 'antigravity',
      attachments: codex ? data?.attachments === true : engine === 'claude' && data?.claudeImages === true,
      nativeImageLimit: engine === 'claude' && data?.claudeImages ? 64 * 1024 * 1024 : undefined,
      skillProject: codex ? project : undefined,
    } : undefined);
  }

  private engineAvailable(engine: Engine): boolean {
    if (!this.workspace.available()) return false;
    if (engine === 'codex') return this.workspace.ready;
    const live = !this.ctx.store.mock && !this.ctx.store.replaying;
    if (engine === 'claude') return access().spawn && live;
    return access().antigravity === true && live;
  }

  private engineFor(project: string): Engine {
    const available = ENGINES.filter(engine => this.engineAvailable(engine));
    const remembered = this.engines[project];
    if (this.taskDraft?.project === project && remembered) return remembered;
    return remembered && (available.includes(remembered) || !this.connected) ? remembered : (available[0] ?? 'codex');
  }

  private chooseEngine(engine: Engine): void {
    if (!this.project) return;
    for (const launch of this.launches.values()) launch.reveal = false;
    for (const launch of this.hostLaunches.values()) launch.reveal = false;
    this.engines[this.project] = engine;
    try { localStorage.setItem(engineKey, JSON.stringify(this.engines)); } catch { /* storage can be disabled */ }
    this.problem = '';
    this.render();
    this.composer.focus();
  }

  /** Opens a background conversation once its agent reaches the office. */
  private revealCodex(): boolean {
    const data = this.workspace.data;
    for (const [id, launch] of this.launches) {
      const { chat, project } = launch;
      const tab = data?.tabs.find(tab => tab.id === chat.id);
      const agent = tab && this.workspace.agentFor(tab);
      if (agent) {
        this.linkTask(id, agent.id);
        this.launches.delete(id);
        this.saveLaunches();
        if (launch.opened) {
          if (!this.ctx.terminals?.finishStartingCodex(chat.id, agent.id)) continue;
        } else {
          if (!launch.reveal || !this.active || project !== this.project || this.engineFor(project) !== this.codexEngine(launch)) continue;
          this.recess();
          this.ctx.terminals?.open(agent.id);
        }
        this.ctx.select({ type: 'agent', id: agent.id }, { focus: true });
        return true;
      }
      const error = tab?.status === 'idle' && !tab.thread ? tab.error : undefined;
      if (error) {
        chat.error = error === 'Claude image pilot requires the official local Claude Code login.'
          ? tr("Claude image pilot requires the official local Claude Code login.")
          : messageError(error);
        this.failures.push({ id, project, engine: this.codexEngine(launch), text: chat.text, error: chat.error });
        this.startedTasks.delete(id);
        this.launches.delete(id);
        this.saveLaunches();
        this.ctx.invalidate();
      } else if (!chat.uncertain && this.ctx.now() - chat.at >= CODEX_CONFIRMATION_MS) {
        chat.uncertain = true;
        launch.reveal = false;
        this.saveLaunches();
        this.ctx.invalidate();
      }
    }
    return false;
  }

  private codexEngine(launch: CodexLaunch): Engine {
    return launch.chat.engine ? 'claude' : 'codex';
  }

  private codexLaunch(project: string, engine: Engine): CodexLaunch | undefined {
    return [...this.launches.values()].find(launch => !launch.detached && launch.project === project && this.codexEngine(launch) === engine);
  }

  private hostLaunch(project: string, engine: Engine): HostLaunch | undefined {
    return [...this.hostLaunches.values()].find(launch => !launch.detached && launch.project === project && launch.engine === engine);
  }

  private revealHost(): boolean {
    for (const [id, launch] of this.hostLaunches) {
      if (launch.reply.status !== 'opened') continue;
      const agent = this.hostAgent(launch);
      if (!agent) continue;
      this.linkTask(id, agent.id);
      this.hostLaunches.delete(id);
      this.saveLaunches();
      if (!launch.reveal || !this.active || launch.project !== this.project || this.engineFor(launch.project) !== launch.engine
        || Date.now() - launch.since >= HOST_CONFIRMATION_MS) continue;
      this.recess();
      this.ctx.select({ type: 'agent', id: agent.id }, { focus: true });
      this.ctx.terminals?.open(agent.id);
      return true;
    }
    return false;
  }

  private hostAgent(launch: HostLaunch): AgentInfo | undefined {
    const agents = this.ctx.store.snapshot?.agents ?? [];
    if (launch.reply.agentId) {
      return agents.find(agent => agent.id === launch.reply.agentId && agent.status !== 'offline');
    }
    if (launch.engine !== 'claude') return undefined;
    const path = projectPathKey(launch.path);
    const rooms = this.ctx.store.snapshot?.rooms ?? [];
    const matches = agents
      .filter(agent => agent.kind === 'main' && (agent.provider ?? 'claude') === 'claude'
        && agent.status !== 'offline' && agent.startedAt >= launch.since
        && (!launch.reply.jobId || agent.claudeJobId === launch.reply.jobId)
        && rooms.some(room => room.id === agent.roomId && projectPathKey(room.path) === path));
    return matches.length === 1 ? matches[0] : undefined;
  }

  private rootAvailable(): boolean {
    return !this.ctx.store.mock && !!this.workspace.data?.root;
  }

  /** The name shown for a project: the root reads as its folder name, marked as the root. */
  private projectLabel(project: string): string {
    if (project !== ROOT_PROJECT) return project;
    const root = this.workspace.data?.root?.replace(/[\\/]+$/, '') ?? '';
    return tr("{0} · root", [root.split(/[\\/]/).pop() || tr("Projects")]);
  }

  private projectPath(project: string): string {
    const root = this.workspace.data?.root;
    if (!root || !project) return '';
    return projectFolder(root, project);
  }

  private selectProject(project: string): void {
    for (const launch of this.launches.values()) {
      if (launch.project !== project) launch.reveal = false;
    }
    for (const launch of this.hostLaunches.values()) {
      if (launch.project !== project) launch.reveal = false;
    }
    this.project = project;
    this.problem = '';
    if (project !== ROOT_PROJECT) {
      this.recent = [project, ...this.recent.filter(id => id !== project)].slice(0, 12);
      try { localStorage.setItem(storageKey, JSON.stringify(this.recent)); } catch { /* storage can be disabled */ }
    }
    this.render();
    this.composer.focus();
  }

  private linkTask(id: string, agent: string): void {
    const draft = this.startedTasks.get(id);
    if (draft) recordLaunch(draft, agent);
    this.startedTasks.delete(id);
  }

  private rememberTask(id: string, project: string, engine: Engine): void {
    const draft = this.taskDraft;
    if (draft?.project === project) {
      const started = { ...draft, engine, startedAt: Date.now() };
      recordLaunch(started);
      this.startedTasks.set(id, started);
      this.taskDraft = undefined;
    }
  }

  private async sendRequest(project: string, text: string, attachments: Attachment[], skills: string[]): Promise<boolean> {
    if (!this.connected) return false;
    const engine = this.engineFor(project);
    const settings = this.chatModel.selection(`${engine}:${project}`);
    const claudeSettings = engine === 'claude' && settings;
    if (engine === 'claude' && (!claudeSettings || this.workspace.data?.claudeTeamNative)) {
      return this.startHost(engine, project, text, attachments, settings);
    }
    if (engine === 'antigravity') {
      if (exceedsAntigravityLimit(text)) {
        this.problem = antigravityLimitNotice();
        this.ctx.invalidate();
        return false;
      }
      return this.startHost(engine, project, text, [], settings);
    }
    if (engine !== 'codex' && !claudeSettings) return false;
    if (!this.active || !this.workspace.available() || !this.workspace.ready || this.workspace.busy) return false;
    if (this.codexLaunch(project, engine)) return false;
    this.problem = '';
    try {
      const { id } = claudeSettings
        ? await this.workspace.startClaudeWithSettings({ project, text, receptionNotes: true, settings: claudeSettings,
          images: attachments.map(file => ({ mime: file.mime, data: file.data })) })
        : await this.workspace.start({ project, text, attachments, skills, receptionNotes: true, settings });
      const chat: StartingCodexChat = { id, project: this.projectLabel(project), text, at: this.ctx.now(),
        ...(claudeSettings && { engine: 'Claude Code' }) };
      const reveal = this.active && this.project === project && this.workspace.available();
      const opened = reveal && !!this.ctx.terminals?.openStartingCodex(chat, () => this.recess());
      this.launches.set(id, { project, chat, reveal: reveal && !opened, opened });
      this.rememberTask(id, project, engine);
      this.saveLaunches();
      this.ctx.invalidate();
      return true;
    } catch (error) {
      this.problem = error instanceof Error ? messageError(error.message) : tr("Could not send the request.");
      this.ctx.invalidate();
      return false;
    }
  }

  private async startHost(engine: 'claude' | 'antigravity', project: string, text: string, attachments: Attachment[],
    settings?: MessageSettings): Promise<boolean> {
    const path = this.projectPath(project);
    if (!this.active || !path || this.hostStarting || !this.engineAvailable(engine) || this.hostLaunch(project, engine)) return false;
    this.hostStarting = true;
    this.problem = '';
    const since = Date.now() - 5_000;
    this.ctx.invalidate();
    try {
      if (attachments.some(file => !file.mime?.startsWith('image/'))) {
        throw new Error(tr("Use PNG, JPEG, GIF or WebP images."));
      }
      const images = attachments.map(file => ({ mime: file.mime!, data: file.data }));
      const request = { folder: path, prompt: text, receptionNotes: true, settings };
      const reply = engine === 'claude'
        ? await spawnRequest<HostLaunchReply>('', { ...request, inOffice: true, ...(images.length && { images }) })
        : await antigravityRequest('', request);
      if (!reply.id) {
        this.problem = unconfirmedLaunch();
        return false;
      }
      if (reply.status === 'failed') throw new Error(this.hostError(engine, reply.error));
      const id = this.hostId(engine, reply.id);
      const launch = { project, path, since, text, engine, reveal: this.active && this.project === project, reply };
      this.hostLaunches.set(id, launch);
      this.rememberTask(id, project, engine);
      this.acceptHostReply(launch);
      return true;
    } catch (error) {
      this.problem = error instanceof Error ? messageError(error.message) : tr("Could not send the request.");
      return false;
    } finally {
      this.hostStarting = false;
      this.ctx.invalidate();
    }
  }

  private hostError(engine: HostLaunch['engine'], error?: string): string {
    if (error === 'claude workspace not trusted') return tr("Open Claude Code in this project, review the workspace trust prompt, then retry here.");
    if (error && error !== 'claude background launch not confirmed') return messageError(error);
    return engine === 'claude' ? tr('Claude Code did not start the session.') : tr('Antigravity did not start the session.');
  }

  private hostId(engine: HostLaunch['engine'], id: string): string {
    return `${engine}:${id}`;
  }

  private acceptHostReply(launch: HostLaunch): void {
    const { engine, reply, project, text } = launch;
    const id = this.hostId(engine, reply.id);
    if (reply.status === 'failed') {
      this.failures.push({ id, engine, project, text, error: this.hostError(engine, reply.error) });
      this.startedTasks.delete(id);
      this.hostLaunches.delete(id);
    } else if (reply.status === 'opened' && reply.how === 'app') {
      if (this.active && this.project === project) this.problem = reply.note || tr("The session opened in the Claude app.");
      this.startedTasks.delete(id);
      this.hostLaunches.delete(id);
    } else if (hostLaunchPending(reply.status)) {
      const delay = reply.status === 'uncertain' || Date.now() - launch.since >= HOST_CONFIRMATION_MS ? 10_000 : 700;
      setTimeout(() => { if (!this.ctx.signal?.aborted) void this.pollHost(launch); }, delay);
    }
    this.saveLaunches();
    this.ctx.invalidate();
  }

  private async pollHost(launch: HostLaunch): Promise<void> {
    if (this.connected && this.workspace.available()) {
      try {
        const path = '/' + encodeURIComponent(launch.reply.id);
        const reply = launch.engine === 'claude' ? await spawnRequest<HostLaunchReply>(path) : await antigravityRequest(path);
        if (reply.id === launch.reply.id) launch.reply = reply;
      } catch {
        // A missing receipt or failed request leaves the original start uncertain.
        launch.reply = { ...launch.reply, status: 'uncertain' };
      }
    }
    this.acceptHostReply(launch);
  }

  private failed(project: string, engine: Engine): FailedLaunch | undefined {
    const failed = this.failures.findLast(item => item.project === project && item.engine === engine);
    if (failed || engine !== 'codex') return failed;
    const tab = this.workspace.failedStart(project, this.dismissed);
    if (!tab?.error) return undefined;
    const error = tab.error === 'This reasoning level is no longer available for the Codex model.'
      ? tr("This reasoning level is no longer available for the Codex model.")
      : tab.error === 'Could not load Codex reasoning levels.' ? tr("Could not load Codex reasoning levels.") : messageError(tab.error);
    return { id: tab.id, project, engine, error, text: tab.interrupted ? '' : undefined };
  }

  private async recoverFailed(): Promise<void> {
    const failed = this.failed(this.project, this.engineFor(this.project));
    if (!failed) return;
    try {
      const text = failed.text ?? await this.workspace.initialPrompt(failed.id);
      if (!text || this.project !== failed.project) return;
      if (this.composer.prefill(failed.project, text)) this.composer.focus();
      else this.ctx.announce(await copyText(text) ? tr('Copied.') : tr("Couldn't copy."));
    } catch (error) {
      this.problem = error instanceof Error ? error.message : tr("Could not send the request.");
      this.ctx.invalidate();
    }
  }

  private dismissFailed(): void {
    const engine = this.engineFor(this.project);
    const launch = this.codexLaunch(this.project, engine) ?? this.hostLaunch(this.project, engine);
    if (launch) {
      launch.detached = true;
      launch.reveal = false;
    } else {
      const failed = this.failed(this.project, engine);
      if (!failed) return;
      this.dismissed.add(failed.id);
      this.failures = this.failures.filter(item => item.id !== failed.id);
    }
    this.problem = '';
    this.saveLaunches();
    this.render();
    this.composer.focus();
  }

  private saveLaunches(): void {
    try {
      sessionStorage.setItem(launchesKey, JSON.stringify({
        codex: [...this.launches.values()].map(launch => ({ ...launch, opened: false, reveal: false })),
        host: [...this.hostLaunches.values()].map(launch => ({ ...launch, reveal: false })),
        failures: this.failures, dismissed: [...this.dismissed], tasks: [...this.startedTasks],
      }));
    } catch { /* Session storage may be unavailable. */ }
  }

  private restoreLaunches(): void {
    try {
      const data = JSON.parse(sessionStorage.getItem(launchesKey) ?? '{}') as {
        codex?: CodexLaunch[]; host?: HostLaunch[]; failures?: FailedLaunch[]; dismissed?: string[];
        tasks?: [string, TaskDraft][];
      };
      this.failures = data.failures ?? [];
      this.dismissed = new Set(data.dismissed ?? []);
      this.startedTasks = new Map(data.tasks ?? []);
      for (const launch of data.codex ?? []) this.launches.set(launch.chat.id, launch);
      for (const launch of data.host ?? []) {
        this.hostLaunches.set(this.hostId(launch.engine, launch.reply.id), launch);
        this.acceptHostReply(launch);
      }
    } catch { /* Ignore an unreadable snapshot. */ }
  }
}
