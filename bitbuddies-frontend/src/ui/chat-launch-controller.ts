import { takeTaskDraft, recordLaunch, type TaskDraft } from '../projects/handoff';
import { tr } from '../../../shared/i18n';
import { messageError, type MessageSettings } from '../../../shared/messages';
import type { AgentInfo } from '../../../shared/types';
import { access } from '../net/access';
import { ChatLaunchView } from './chat-launch';
import { ChatModelControls } from './chat-model-controls';
import { projectFolder, ROOT_PROJECT, tabAction, type CodexWorkspace } from './codex-workspace';
import type { StartingCodexChat, UiContext } from './context';
import { h, setHidden, setText } from './dom';
import { ProjectComposer, type Attachment } from './project-composer';
import { projectPathKey } from './project-icons';
import { antigravityRequest, spawnRequest, type AntigravityReply, type HostLaunchReply } from './spawn-operation';
import './project-center.css';

const storageKey = 'bitbuddies.project-center.recent';
const engineKey = 'bitbuddies.project-center.engine';

type Engine = 'codex' | 'claude' | 'antigravity';
const ENGINES: readonly Engine[] = ['codex', 'claude', 'antigravity'];
const ENGINE_NAME: Record<Engine, string> = { codex: 'Codex', claude: 'Claude Code', antigravity: 'Antigravity' };

/** A Claude Code session started in the background, until it shows up in the office. */
/** A background session that is starting: Claude Code is found by folder, Antigravity by its agent id. */
interface ClaudeLaunch { project: string; path: string; since: number; reveal: boolean; agentId?: string; jobId?: string }
const CLAUDE_REVEAL_MS = 120_000;
const CODEX_REVEAL_MS = 45_000;
interface CodexLaunch { chat: StartingCodexChat; reveal: boolean; opened: boolean; seen: boolean }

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
  private cleanup = button(tr("Close session"), () => void this.closeFailed(), 'cp-quiet-button cp-close-failed');
  private engines = storedEngines();
  private claudeLaunch: ClaudeLaunch | undefined;
  private claudeStarting = false;
  private composer: ProjectComposer;
  private recent = storedRecents();
  private project = '';
  private problem = '';
  private launches = new Map<string, CodexLaunch>();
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
  ) {
    this.composer = new ProjectComposer(
      'cp-message',
      (project, text, attachments, skills) => this.start(project, text, attachments, skills),
      project => workspace.skills(project),
      workspace.images,
    );
    this.chatModel = new ChatModelControls('new-chat', key => key.startsWith('claude:')
      ? Promise.resolve({ models: this.workspace.data?.claudeModels ?? [] })
      : key.startsWith('antigravity:')
        ? this.workspace.antigravityModels()
        : this.workspace.effort(key.slice('codex:'.length)), { mode: 'launch', signal: ctx.signal });
    this.composer.mountChatOptions(this.chatModel.el);
    this.chat = new ChatLaunchView(this.ctx, this.composer.el, this.feedback, this.cleanup,
      project => this.selectProject(project), engine => this.chooseEngine(engine), openOffice, openSessions);
    this.el = this.chat.el;
  }

  private recess(): void {
    for (const launch of this.launches.values()) launch.reveal = false;
    if (this.claudeLaunch) this.claudeLaunch.reveal = false;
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
    this.workspace.track(this.active || this.launches.size > 0, selection?.type === 'agent' ? this.ctx.agent(selection.id) : undefined);
    if (this.workspace.available() && this.revealCodex()) return;
    if (!this.active) return;
    const data = this.workspace.data;
    const mock = this.ctx.store.mock;
    const projects = mock ? (this.ctx.store.snapshot?.rooms.map(room => room.name) ?? []) : (data?.projects ?? []);
    if (this.revealClaude()) return;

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
    const launch = this.launches.get(project);
    const starting = launch && data?.tabs.find(tab => tab.id === launch.chat.id);
    const codexPending = !!launch && starting?.status !== 'idle';
    const claudePending = this.claudeStarting || this.claudeLaunch?.project === project || (!!launch?.chat.engine && codexPending);
    const codex = engine === 'codex';
    const pending = codex ? codexPending : claudePending;
    const failed = codex
      ? data?.tabs.find(tab => !tab.claudeImagePilot && tab.project === project && tab.status === 'idle' && !!tab.error && !this.workspace.agentFor(tab))
      : undefined;
    const codexError = failed?.error === 'This reasoning level is no longer available for the Codex model.'
      ? tr("This reasoning level is no longer available for the Codex model.")
      : failed?.error === 'Could not load Codex reasoning levels.' ? tr("Could not load Codex reasoning levels.") : failed?.error;
    const reason = (!this.workspace.available() ? tr('Starting new chats requires owner access to the office.') : '') ||
      this.problem || (this.connected ? this.workspace.refreshError : '') || codexError ||
      (pending ? tr("Starting the {0} session…", [ENGINE_NAME[engine]]) :
        project && data && !this.engineAvailable(engine) ? tr("{0} is not available on the office computer yet.", [ENGINE_NAME[engine]]) : '');
    setText(this.feedbackText, reason);
    setHidden(this.feedbackSpinner, !pending || !!(this.problem || this.workspace.refreshError || failed?.error));
    setHidden(this.feedback, !reason);
    setHidden(this.cleanup, !failed);
    this.cleanup.disabled = !this.workspace.ready || this.workspace.busy;
    const busy = codex ? this.workspace.busy : this.claudeStarting;
    const modelsAvailable = codex && !mock && data?.effort === true && this.workspace.ready;
    const antigravityAvailable = engine === 'antigravity' && !mock && this.engineAvailable('antigravity');
    this.chatModel.syncKey(engine, project && (modelsAvailable || antigravityAvailable || (engine === 'claude' && !!data?.claudeModels?.length))
      ? `${engine}:${project}` : undefined);
    const options = (this.rootAvailable() ? [ROOT_PROJECT, ...projects] : projects).map(value => ({ value, label: this.projectLabel(value) }));
    this.chat.render(options, project, engine, option => this.engineAvailable(option), busy || pending);
    this.composer.render(project && !mock ? {
      key: project, first: true, name: ENGINE_NAME[engine], pending: busy || pending,
      enabled: this.connected && this.engineAvailable(engine) && !busy && !pending && !failed,
      keepDraftEditable: !this.connected && !busy && !pending,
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
    this.engines[this.project] = engine;
    try { localStorage.setItem(engineKey, JSON.stringify(this.engines)); } catch { /* storage can be disabled */ }
    this.problem = '';
    this.render();
    this.composer.focus();
  }

  /** Opens a background conversation once its agent reaches the office. */
  private revealCodex(): boolean {
    const data = this.workspace.data;
    for (const [project, launch] of this.launches) {
      const { chat } = launch;
      const tab = data?.tabs.find(tab => tab.id === chat.id);
      if (tab) launch.seen = true;
      const agent = tab && this.workspace.agentFor(tab);
      if (agent) {
        this.linkTask(project, agent.id);
        this.launches.delete(project);
        if (launch.opened) {
          if (!this.ctx.terminals?.finishStartingCodex(chat.id, agent.id)) continue;
        } else {
          if (!launch.reveal || !this.active || project !== this.project) continue;
          this.recess();
          this.ctx.terminals?.open(agent.id);
        }
        this.ctx.select({ type: 'agent', id: agent.id }, { focus: true });
        return true;
      }
      const error = tab?.status === 'idle' ? tab.error : undefined;
      if (error || (!tab && launch.seen && data && !this.workspace.refreshError) || this.ctx.now() - chat.at >= (chat.engine ? CLAUDE_REVEAL_MS : CODEX_REVEAL_MS)) {
        chat.error = error === 'Claude image pilot requires the official local Claude Code login.'
          ? tr("Claude image pilot requires the official local Claude Code login.")
          : error || tr("The terminal could not be opened. Check that you have local access and that the session is still running.");
        this.launches.delete(project);
        this.ctx.invalidate();
      }
    }
    return false;
  }

  private revealClaude(): boolean {
    const launch = this.claudeLaunch;
    if (!launch) return false;
    if (Date.now() - launch.since > CLAUDE_REVEAL_MS) {
      this.claudeLaunch = undefined;
      return false;
    }
    const agent = this.claudeAgent(launch);
    if (!agent) return false;
    this.linkTask(launch.project, agent.id);
    this.claudeLaunch = undefined;
    if (!launch.reveal || !this.active || launch.project !== this.project) return false;
    this.recess();
    this.ctx.select({ type: 'agent', id: agent.id }, { focus: true });
    this.ctx.terminals?.open(agent.id);
    return true;
  }

  private claudeAgent(launch: ClaudeLaunch): AgentInfo | undefined {
    if (launch.agentId) {
      return this.ctx.store.snapshot?.agents.find(agent => agent.id === launch.agentId && agent.status !== 'offline');
    }
    const path = projectPathKey(launch.path);
    const rooms = this.ctx.store.snapshot?.rooms ?? [];
    return (this.ctx.store.snapshot?.agents ?? [])
      .filter(agent => agent.kind === 'main' && (agent.provider ?? 'claude') === 'claude'
        && agent.status !== 'offline' && agent.startedAt >= launch.since
        && (!launch.jobId || agent.claudeJobId === launch.jobId)
        && rooms.some(room => room.id === agent.roomId && projectPathKey(room.path) === path))
      .sort((a, b) => a.startedAt - b.startedAt)[0];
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
    for (const [name, launch] of this.launches) {
      if (name !== project) launch.reveal = false;
    }
    if (this.claudeLaunch && this.claudeLaunch.project !== project) this.claudeLaunch.reveal = false;
    this.project = project;
    this.problem = '';
    if (project !== ROOT_PROJECT) {
      this.recent = [project, ...this.recent.filter(id => id !== project)].slice(0, 12);
      try { localStorage.setItem(storageKey, JSON.stringify(this.recent)); } catch { /* storage can be disabled */ }
    }
    this.render();
    this.composer.focus();
  }

  private linkTask(project: string, agent: string): void {
    const draft = this.startedTasks.get(project);
    if (draft) recordLaunch(draft, agent);
    this.startedTasks.delete(project);
  }

  private async start(project: string, text: string, attachments: Attachment[], skills: string[]): Promise<boolean> {
    const draft = this.taskDraft;
    const engine = this.engineFor(project);
    const sent = await this.sendRequest(project, text, attachments, skills);
    if (sent && draft && draft.project === project) {
      const started = { ...draft, engine, startedAt: Date.now() };
      recordLaunch(started);
      this.startedTasks.set(project, started);
      this.taskDraft = undefined;
    }
    return sent;
  }

  private async sendRequest(project: string, text: string, attachments: Attachment[], skills: string[]): Promise<boolean> {
    if (!this.connected) return false;
    const engine = this.engineFor(project);
    const settings = this.chatModel.selection(`${engine}:${project}`);
    const claudeSettings = engine === 'claude' && settings;
    if (engine === 'claude' && (!claudeSettings || this.workspace.data?.claudeTeamNative)) {
      return this.startClaude(project, text, attachments, settings);
    }
    if (engine === 'antigravity') return this.startAntigravity(project, text, settings);
    if (engine !== 'codex' && !claudeSettings) return false;
    if (!this.active || !this.workspace.available() || !this.workspace.ready || this.workspace.busy) return false;
    const launch = this.launches.get(project);
    const tab = launch && this.workspace.data?.tabs.find(tab => tab.id === launch.chat.id);
    if (launch && tab?.status !== 'idle') return false;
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
      this.launches.set(project, { chat, reveal: reveal && !opened, opened, seen: false });
      this.ctx.invalidate();
      return true;
    } catch (error) {
      this.problem = error instanceof Error ? messageError(error.message) : tr("Could not send the request.");
      this.ctx.invalidate();
      return false;
    }
  }

  /** Starts Claude Code in the background in the project folder. The conversation continues in the office terminal. */
  private async startClaude(project: string, text: string, attachments: Attachment[], settings?: MessageSettings): Promise<boolean> {
    const path = this.projectPath(project);
    if (!this.active || !path || this.claudeStarting || !this.engineAvailable('claude')) return false;
    this.claudeStarting = true;
    this.problem = '';
    const since = Date.now() - 5_000;
    this.ctx.invalidate();
    try {
      if (attachments.some(file => !file.mime?.startsWith('image/'))) {
        throw new Error(tr("Use PNG, JPEG, GIF or WebP images."));
      }
      const images = attachments.map(file => ({ mime: file.mime!, data: file.data }));
      let reply = await spawnRequest<HostLaunchReply>('', { folder: path, prompt: text, inOffice: true, receptionNotes: true, settings, ...(images.length ? { images } : {}) });
      const until = Date.now() + 90_000;
      while ((reply.status === 'queued' || reply.status === 'sent') && Date.now() < until) {
        await new Promise(resolve => setTimeout(resolve, 700));
        reply = await spawnRequest<HostLaunchReply>('/' + encodeURIComponent(reply.id));
      }
      if (reply.status !== 'opened') {
        if (reply.error === 'claude workspace not trusted') {
          throw new Error(tr("Open Claude Code in this project, review the workspace trust prompt, then retry here."));
        }
        if (reply.error === 'claude background launch not confirmed') {
          throw new Error(tr("Claude Code did not start the session."));
        }
        throw new Error(reply.error ? messageError(reply.error) : tr("Claude Code did not start the session."));
      }
      if (reply.how === 'app') {
        // The CLI was unavailable and the Claude app opened instead: there is no background session to follow.
        this.problem = reply.note || tr("The session opened in the Claude app.");
        return true;
      }
      this.claudeLaunch = { project, path, since, reveal: this.active && this.project === project, jobId: reply.jobId };
      return true;
    } catch (error) {
      this.problem = error instanceof Error ? messageError(error.message) : tr("Could not send the request.");
      return false;
    } finally {
      this.claudeStarting = false;
      this.ctx.invalidate();
    }
  }

  /** Starts Antigravity over ACP in the project folder. The conversation continues in the office terminal. */
  private async startAntigravity(project: string, text: string, settings?: MessageSettings): Promise<boolean> {
    const path = this.projectPath(project);
    if (!this.active || !path || this.claudeStarting || !this.engineAvailable('antigravity')) return false;
    this.claudeStarting = true;
    this.problem = '';
    const since = Date.now() - 5_000;
    this.ctx.invalidate();
    try {
      let reply = await antigravityRequest('', { folder: path, prompt: text, receptionNotes: true, ...(settings ? { settings } : {}) });
      const until = Date.now() + 90_000;
      while ((reply.status === 'queued' || reply.status === 'sent') && Date.now() < until) {
        await new Promise(resolve => setTimeout(resolve, 700));
        reply = await antigravityRequest<AntigravityReply>('/' + encodeURIComponent(reply.id));
      }
      if (reply.status !== 'opened' || !reply.agentId) throw new Error(reply.error ? messageError(reply.error) : tr("Antigravity did not start the session."));
      this.claudeLaunch = { project, path, since, reveal: this.active && this.project === project, agentId: reply.agentId };
      return true;
    } catch (error) {
      this.problem = error instanceof Error ? messageError(error.message) : tr("Could not send the request.");
      return false;
    } finally {
      this.claudeStarting = false;
      this.ctx.invalidate();
    }
  }

  private async closeFailed(): Promise<void> {
    const tab = this.workspace.data?.tabs.find(tab => !tab.claudeImagePilot && tab.project === this.project && tab.status === 'idle' && !!tab.error && !this.workspace.agentFor(tab));
    if (!tab || !this.workspace.available() || this.workspace.busy) return;
    this.problem = '';
    try {
      await this.workspace.act(tabAction(tab.id, 'close'), {});
      if (this.launches.get(tab.project)?.chat.id === tab.id) this.launches.delete(tab.project);
    } catch (error) {
      this.problem = error instanceof Error ? error.message : tr("Could not send the request.");
    } finally {
      this.ctx.invalidate();
    }
  }
}
