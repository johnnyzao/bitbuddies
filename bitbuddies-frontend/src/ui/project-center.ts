import { tr } from '../../../shared/i18n';
import { messageError, type MessageSettings } from '../../../shared/messages';
import type { AgentInfo } from '../../../shared/types';
import type { Rect } from '../art/api';
import { access } from '../net/access';
import type { OfficeSurfaceWorld } from '../world';
import { brandMark } from './brand';
import { ChatLaunchView } from './chat-launch';
import { ChatModelControls } from './chat-model-controls';
import { PROJECT_CENTER_ICON } from './office-menu-art';
import { projectFolder, ROOT_PROJECT, tabAction, type CodexWorkspace } from './codex-workspace';
import { attachScrollbar, ChoiceMenu, componentMotion } from './component-motion';
import type { StartingCodexChat, UiContext } from './context';
import { h, iconButton, setHidden, setText } from './dom';
import { normalizeSearch } from './format';
import { mountOfficeSurface } from './office-surface-launch';
import { PopupShell, type PopupOrigin } from './popup-shell';
import { ProjectComposer, type Attachment } from './project-composer';
import { ProjectEffort } from './project-effort';
import { createProjectIcon, paintProjectIcon, ProjectIconEditor, projectPathKey } from './project-icons';
import { antigravityRequest, spawnRequest, type AntigravityReply, type HostLaunchReply } from './spawn-operation';
import './project-center.css';
import './project-select.css';
import './project-library.css';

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

export class ProjectCenter {
  readonly button: HTMLButtonElement;
  readonly el: HTMLDialogElement;
  private readonly shell: PopupShell;
  private mobile = matchMedia('(max-width: 680px)');
  private search = h('input', {
    type: 'search', attrs: { placeholder: tr("Search projects"), 'aria-label': tr("Search projects"), autocomplete: 'off' },
  });
  private searchClear = button('×', () => this.clearSearch(), 'cp-search-clear bb-press');
  private filterMenu = new ChoiceMenu('cp-project-filter', tr("Filter projects"), [
    { value: 'recent', label: tr("Recent") }, { value: 'all', label: tr("All") },
  ], value => { this.showAll = value === 'all'; this.render(); });
  private rows = h('div', { class: 'cp-project-list', role: 'region', attrs: { 'aria-label': tr("Projects"), 'aria-busy': 'false' } });
  private rootRow = button('', () => this.selectProject(ROOT_PROJECT), 'cp-project-row cp-root-row bb-press');
  private rootName = h('strong');
  private rootIcon = createProjectIcon();
  private listStatus = h('p', { class: 'cp-no-results cp-loading-status', role: 'status', hidden: true });
  private count = h('span', { class: 'cp-project-count', hidden: true });
  private title = h('h2', { attrs: { id: 'cp-start-title', tabindex: -1 } });
  private path = h('p', { class: 'cp-project-path', hidden: true });
  private projectMark = createProjectIcon();
  private emptyTitle = h('h2', { text: tr("Choose a project"), attrs: { id: 'cp-empty-title' } });
  private emptyPane = h('div', { class: 'cp-empty-pane' });
  private projectPane = h('div', { class: 'cp-project-pane', hidden: true });
  private startPanel = h('section', { class: 'cp-start', attrs: { 'aria-labelledby': 'cp-empty-title' } });
  private feedbackText = h('span');
  private feedbackSpinner = h('span', { class: 'bb-loading-spinner', attrs: { 'aria-hidden': 'true' }, hidden: true });
  private feedback = h('p', { class: 'cp-feedback', role: 'status', hidden: true }, this.feedbackSpinner, this.feedbackText);
  private cleanup = button(tr("Close session"), () => void this.closeFailed(), 'cp-quiet-button cp-close-failed');
  private engineMenu = new ChoiceMenu('cp-engine', tr("Session engine"), [], value => this.chooseEngine(value as Engine), { placement: 'up' });
  private effort = new ProjectEffort(project => this.workspace.effort(project));
  private projectModel = new ChatModelControls('cp-model', () => this.workspace.antigravityModels());
  private launchOptions = h('div', { class: 'cp-launch-options' }, this.effort.el, this.projectModel.el);
  private engineOptionsKey = '';
  private engines = storedEngines();
  private claudeLaunch: ClaudeLaunch | undefined;
  private claudeStarting = false;
  private composer: ProjectComposer;
  private iconEditor: ProjectIconEditor;
  private recent = storedRecents();
  private showAll = false;
  private project = '';
  private problem = '';
  private launches = new Map<string, CodexLaunch>();
  private rowsKey = '';
  private projectsLoading = false;
  private chat?: ChatLaunchView;
  private chatModel?: ChatModelControls;
  private preferredChatRoom = '';

  constructor(
    private ctx: UiContext,
    private workspace: CodexWorkspace,
    private onOpenIntelligence?: (draft?: string) => void,
  ) {
    this.iconEditor = new ProjectIconEditor(ctx.projectIcons);
    this.composer = new ProjectComposer(
      'cp-message',
      (project, text, attachments, skills) => this.start(project, text, attachments, skills),
      project => workspace.skills(project),
      workspace.images,
      this.engineMenu.el,
      this.launchOptions,
    );
    this.engineMenu.el.classList.add('cp-engine');
    const title = tr("Project Center");
    this.button = iconButton(PROJECT_CENTER_ICON, title, () => this.open());
    this.button.setAttribute('aria-controls', 'project-center');
    this.button.setAttribute('aria-haspopup', 'dialog');
    this.button.setAttribute('aria-expanded', 'false');
    this.searchClear.setAttribute('aria-label', tr("Clear search"));
    this.searchClear.title = tr("Clear search");
    this.searchClear.hidden = true;
    this.showAll = this.recent.length === 0;
    this.filterMenu.setValue(this.showAll ? 'all' : 'recent');
    this.rows.style.setProperty('--bb-loading-delay', `${componentMotion.loadingDelay}ms`);
    const back = button(tr("Back to projects"), () => {
      this.el.dataset.view = 'projects';
      const selectedRow = this.rows.querySelector<HTMLButtonElement>('[aria-current="true"]');
      (selectedRow ?? this.search).focus();
    }, 'cp-quiet-button cp-mobile-back bb-press');
    back.setAttribute('aria-label', tr("Back to projects"));
    back.title = tr("Back to projects");
    const recess = button('−', () => this.recess(), 'cp-icon-button');
    recess.setAttribute('aria-label', tr("Return to the office"));
    recess.title = tr("Return to the office");
    const broadcastBtn = this.onOpenIntelligence
      ? button(tr("Send to all"), () => {
        const draft = this.composer.el.querySelector('textarea')?.value ?? '';
        this.recess(false);
        this.onOpenIntelligence?.(draft);
      }, 'cp-quiet-button cp-broadcast-btn')
      : null;
    const header = h('header', { class: 'cp-window-bar' },
      h('div', { class: 'cp-window-title' },
        brandMark(32),
        h('h1', { text: title, attrs: { id: 'cp-window-title' } }),
      ),
      h('div', { class: 'cp-window-tools' },
        broadcastBtn,
        this.ctx.store.mock ? h('span', { class: 'cp-simulation', text: tr("Simulation") }) : null,
        recess,
      ),
    );
    const rowsScroll = attachScrollbar(this.rows, tr("Projects"));
    const projects = h('aside', { class: 'cp-projects', attrs: { 'aria-label': tr("Projects") } },
      h('div', { class: 'cp-library-head' },
        h('h2', { text: tr("Projects") }), this.count, this.filterMenu.el),
      h('div', { class: 'cp-search bb-field' }, h('span', { class: 'cp-search-icon', attrs: { 'aria-hidden': 'true' } }), this.search, this.searchClear),
      this.rootRow, this.listStatus, rowsScroll.el,
    );
    this.rootRow.dataset.project = ROOT_PROJECT;
    this.rootRow.hidden = true;
    this.rootRow.append(this.rootIcon,
      h('span', {}, this.rootName, h('small', { text: tr("Start new projects here") })),
      h('span', { class: 'cp-row-arrow', text: '›', attrs: { 'aria-hidden': 'true' } }));
    const folder = h('span', { class: 'cp-empty-folder', attrs: { 'aria-hidden': 'true' } });
    folder.innerHTML = PROJECT_CENTER_ICON;
    this.emptyPane.append(folder, this.emptyTitle);
    if (!this.ctx.store.mock) this.emptyPane.append(h('p', { text: tr("Select a folder to start a session.") }));
    this.projectPane.append(
      h('header', { class: 'cp-project-heading' }, this.projectMark,
        h('div', {}, this.title, this.path)),
      this.iconEditor.el, this.composer.el,
    );
    this.startPanel.append(back, this.emptyPane, this.projectPane, this.feedback, this.cleanup);
    this.el = h('dialog', {
      class: 'cp-workspace', attrs: { id: 'project-center', 'aria-labelledby': 'cp-window-title', 'data-view': 'projects' },
    }, h('div', { class: 'cp-window' }, header, h('div', { class: 'cp-window-body' }, projects, this.startPanel)));
    this.shell = new PopupShell(this.el, () => { if (!this.effort.dismiss(true) && !this.projectModel.dismiss(true) && !this.composer.dismissSkills()) this.recess(); });
    this.search.addEventListener('input', () => this.render());
    this.el.addEventListener('close', () => {
      if (!this.el.open) this.button.setAttribute('aria-expanded', 'false');
      this.ctx.invalidate();
    });
    this.el.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      if (CSS.supports('selector(select:open)') && this.el.querySelector('select:open')) return;
      event.preventDefault();
      if (this.effort.dismiss(true) || this.projectModel.dismiss(true)) return;
      if (event.target === this.search && this.search.value) { this.clearSearch(); return; }
      if (!this.composer.dismissSkills()) this.recess();
    });
  }

  mountBook(book: OfficeSurfaceWorld): void {
    const label = tr("Project Center");
    const launch = h('button', { type: 'button', class: 'ui-meeting-launch cp-book-launch', title: label, hidden: true,
      attrs: { 'aria-label': label, 'aria-haspopup': 'dialog', 'aria-controls': this.el.id } });
    mountOfficeSurface(this.ctx.root, launch);
    let position: Rect | null = null;
    book.onPosition(rect => {
      const previous = position;
      position = this.workspace.available() ? rect : null;
      setHidden(launch, !position);
      if (!position || (position.x === previous?.x && position.y === previous.y
        && position.w === previous.w && position.h === previous.h)) return;
      const { x, y, w, h } = position;
      launch.style.left = `${x + w / 2}px`;
      launch.style.top = `${y + h / 2}px`;
      launch.style.width = `${w}px`;
      launch.style.height = `${h}px`;
      launch.style.setProperty('--meeting-asset-w', `${w}px`);
      launch.style.setProperty('--meeting-asset-h', `${h}px`);
    });
    launch.addEventListener('click', () => {
      if (position) this.open({ rect: position, approach: book.approach });
    });
  }

  private open(origin?: PopupOrigin): void {
    if (!this.workspace.available() || this.el.open) return;
    this.el.dataset.view = 'projects';
    this.shell.show(origin);
    this.button.setAttribute('aria-expanded', 'true');
    this.render();
    this.search.focus();
    this.composer.checkDictation();
  }

  private recess(animate = true): void {
    for (const launch of this.launches.values()) launch.reveal = false;
    if (this.claudeLaunch) this.claudeLaunch.reveal = false;
    this.filterMenu.dismiss(false, true);
    this.engineMenu.dismiss(false, true);
    this.effort.dismiss();
    this.projectModel.dismiss();
    this.composer.close();
    if (this.chat) setHidden(this.chat.el, true);
    else this.shell.close(!animate);
  }

  mountChat(openOffice: () => void, openSessions: () => void): HTMLElement {
    this.chatModel = new ChatModelControls('new-chat', key => key.startsWith('claude:')
      ? Promise.resolve({ models: this.workspace.data?.claudeModels ?? [] })
      : key.startsWith('antigravity:')
        ? this.workspace.antigravityModels()
        : this.workspace.effort(key.slice('codex:'.length)));
    this.composer.mountChatOptions(this.chatModel.el);
    this.chat = new ChatLaunchView(this.ctx, this.composer.el, this.feedback, this.cleanup,
      project => this.selectProject(project), engine => this.chooseEngine(engine), openOffice, openSessions);
    return this.chat.el;
  }

  showChat(visible: boolean, room = '', focus = false): void {
    if (!this.chat) return;
    if (!visible) {
      if (!this.chat.el.hidden) this.recess(false);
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

  private get active(): boolean { return this.chat ? !this.chat.el.hidden : this.el.open; }
  private get connected(): boolean { return this.ctx.store.mock || this.ctx.store.connection === 'open'; }

  render(): void {
    const selection = this.ctx.selection();
    this.workspace.track(this.active || this.launches.size > 0, selection?.type === 'agent' ? this.ctx.agent(selection.id) : undefined);
    if (this.workspace.available() && this.revealCodex()) return;
    if (!this.active) return;
    if (!this.workspace.available() && !this.chat) {
      this.recess(false);
      return;
    }

    const data = this.workspace.data;
    const mock = this.ctx.store.mock;
    const projects = mock ? (this.ctx.store.snapshot?.rooms.map(room => room.name) ?? []) : (data?.projects ?? []);
    if (this.revealClaude()) return;

    if (!this.chat) this.renderProjects(projects);
    else if (projects.length || this.rootAvailable()) {
      const desired = this.preferredChatRoom && projects.find(project => projectPathKey(this.projectPath(project)) === projectPathKey(this.preferredChatRoom));
      this.preferredChatRoom = '';
      if (desired) this.project = desired;
      if (!projects.includes(this.project) && !(this.project === ROOT_PROJECT && this.rootAvailable())) {
        this.project = this.recent.find(recent => projects.includes(recent)) ?? projects[0] ?? ROOT_PROJECT;
      }
    }
    const project = projects.includes(this.project) || (this.project === ROOT_PROJECT && this.rootAvailable()) ? this.project : '';
    const engine = this.renderEngines(project);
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
    const reason = (this.chat && !this.workspace.available() ? tr('Starting new chats requires owner access to the office.') : '') ||
      this.problem || (this.connected ? this.workspace.refreshError : '') || codexError ||
      (pending ? tr("Starting the {0} session…", [ENGINE_NAME[engine]]) :
        project && data && !this.engineAvailable(engine) ? tr("{0} is not available on the office computer yet.", [ENGINE_NAME[engine]]) : '');
    setText(this.title, this.projectLabel(project));
    setText(this.path, this.projectPath(project));
    setHidden(this.path, !this.path.textContent || mock);
    paintProjectIcon(this.projectMark, this.ctx.projectIcons.get(this.projectPath(project)));
    setHidden(this.emptyPane, !!project);
    setHidden(this.projectPane, !project);
    this.startPanel.setAttribute('aria-labelledby', project ? this.title.id : this.emptyTitle.id);
    if (!project) this.el.dataset.view = 'projects';
    this.iconEditor.render(mock ? '' : project, this.projectPath(project));
    setText(this.feedbackText, reason);
    setHidden(this.feedbackSpinner, !pending || !!(this.problem || this.workspace.refreshError || failed?.error));
    setHidden(this.feedback, !reason);
    setHidden(this.cleanup, !failed);
    this.cleanup.disabled = !this.workspace.ready || this.workspace.busy;
    const busy = codex ? this.workspace.busy : this.claudeStarting;
    this.engineMenu.setDisabled(busy || pending);
    const modelsAvailable = codex && !mock && data?.effort === true && this.workspace.ready;
    const antigravityAvailable = engine === 'antigravity' && !mock && this.engineAvailable('antigravity');
    if (this.chat) {
      this.chatModel?.syncKey(engine, project && (modelsAvailable || antigravityAvailable || (engine === 'claude' && !!data?.claudeModels?.length))
        ? `${engine}:${project}` : undefined);
      const options = (this.rootAvailable() ? [ROOT_PROJECT, ...projects] : projects).map(value => ({ value, label: this.projectLabel(value) }));
      this.chat.render(options, project, engine, option => this.engineAvailable(option), busy || pending);
    } else {
      this.effort.sync(modelsAvailable ? project : '', busy || pending || !!failed);
      if (busy || pending || !!failed) this.projectModel.dismiss();
      this.projectModel.syncKey(antigravityAvailable && project ? 'antigravity' : undefined,
        antigravityAvailable && project ? `antigravity:${project}` : undefined);
    }
    this.composer.render(project && !mock ? {
      key: project, first: true, name: ENGINE_NAME[engine], pending: busy || pending,
      enabled: (!this.chat || this.connected) && this.engineAvailable(engine) && !busy && !pending && !failed,
      keepDraftEditable: !!this.chat && !this.connected && !busy && !pending,
      attachments: codex ? data?.attachments === true : engine === 'claude' && data?.claudeImages === true,
      nativeImageLimit: engine === 'claude' && data?.claudeImages ? 64 * 1024 * 1024 : undefined,
      skillProject: codex ? project : undefined,
    } : undefined);
  }

  private engineAvailable(engine: Engine): boolean {
    if (this.chat && !this.workspace.available()) return false;
    if (engine === 'codex') return this.workspace.ready;
    const live = !this.ctx.store.mock && !this.ctx.store.replaying;
    if (engine === 'claude') return access().spawn && live;
    return access().antigravity === true && live;
  }

  /** Updates the engine picker and returns the engine for the project. */
  private renderEngines(project: string): Engine {
    const available = ENGINES.filter(engine => this.engineAvailable(engine));
    const remembered = this.engines[project];
    const engine = remembered && (available.includes(remembered) || (this.chat && !this.connected))
      ? remembered : (available[0] ?? 'codex');
    const key = JSON.stringify([available, engine]);
    if (key !== this.engineOptionsKey) {
      this.engineOptionsKey = key;
      this.engineMenu.setOptions(ENGINES.map(value => ({
        value,
        label: available.includes(value) ? ENGINE_NAME[value]
          : tr("{0} · unavailable", [ENGINE_NAME[value]]),
        disabled: !available.includes(value),
      })), engine);
    }
    return engine;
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
        this.launches.delete(project);
        if (launch.opened) {
          if (!this.ctx.terminals?.finishStartingCodex(chat.id, agent.id)) continue;
        } else {
          if (!launch.reveal || !this.active || project !== this.project) continue;
          this.recess(false);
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
    this.claudeLaunch = undefined;
    if (!launch.reveal || !this.active || launch.project !== this.project) return false;
    this.recess(false);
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

  private clearSearch(): void {
    this.search.value = '';
    this.search.focus({ preventScroll: true });
    this.render();
  }

  private renderProjects(projects: string[]): void {
    setHidden(this.searchClear, !this.search.value);
    const needle = normalizeSearch(this.search.value.trim());
    const matched = projects.filter(project => normalizeSearch(project).includes(needle));
    const recent = !this.showAll && !needle ? this.recent.filter(project => matched.includes(project)) : [];
    const visible = this.showAll || needle ? matched : recent;
    const loading = !this.workspace.data && !this.workspace.refreshError && !this.ctx.store.mock;
    const error = this.workspace.refreshError;
    setText(this.count, String(visible.length));
    setHidden(this.count, loading || !!error);
    this.renderRoot();
    const key = JSON.stringify([this.project, visible, !!needle, this.showAll, loading, error, this.workspace.data?.root, this.ctx.projectIcons.revision]);
    if (key === this.rowsKey) return;
    this.rowsKey = key;
    this.rows.setAttribute('aria-busy', String(loading));
    setText(this.listStatus, loading ? tr("Loading projects…") : '');
    setHidden(this.listStatus, !loading);
    const arriving = this.projectsLoading && !loading && visible.length > 0;
    this.projectsLoading = loading;
    this.rows.classList.toggle('bb-arriving', arriving);
    const focused = (document.activeElement as HTMLElement | null)?.dataset.project;
    this.rows.replaceChildren(...visible.map(project => {
      const row = button('', () => this.selectProject(project), 'cp-project-row');
      row.dataset.project = project;
      row.setAttribute('aria-current', String(project === this.project));
      row.append(
        paintProjectIcon(createProjectIcon(), this.ctx.projectIcons.get(this.projectPath(project))),
        h('strong', { text: project }),
        h('span', { class: 'cp-row-arrow', text: '›', attrs: { 'aria-hidden': 'true' } }),
      );
      return row;
    }));
    if (loading) {
      this.rows.append(h('div', { class: 'bb-loading', attrs: { 'aria-hidden': 'true' } }, ...[1, 2, 3].map(() =>
        h('div', { class: 'cp-project-row cp-project-placeholder' },
          h('span', { class: 'bb-loading__shape' }), h('span', { class: 'bb-loading__shape' }), h('span', { class: 'bb-loading__shape' })),
      )));
    } else if (!visible.length) {
      const noRecents = !this.showAll && !needle;
      this.rows.append(h('p', { class: 'cp-no-results', text: error || (noRecents ? tr("No recent projects.") : tr("No projects found.")) }));
      if (error) this.rows.append(button(tr("Try again"), () => { this.search.focus({ preventScroll: true }); void this.workspace.retry(); }, 'cp-quiet-button cp-list-retry bb-press'));
      else if (needle) this.rows.append(button(tr("Clear search"), () => this.clearSearch(), 'cp-quiet-button cp-list-retry bb-press'));
      else if (noRecents) this.rows.append(button(tr("Show all projects"), () => {
        this.showAll = true;
        this.filterMenu.setValue('all');
        this.search.focus();
        this.render();
      }, 'cp-quiet-button cp-list-retry bb-press'));
    }
    if (focused && document.activeElement === document.body) {
      this.rows.querySelector<HTMLElement>(`[data-project="${CSS.escape(focused)}"]`)?.focus();
    }
  }

  /** The pinned row for the projects root, where a project that has no folder yet can start. */
  private renderRoot(): void {
    const available = this.rootAvailable();
    setHidden(this.rootRow, !available);
    if (!available) return;
    const label = this.projectLabel(ROOT_PROJECT);
    setText(this.rootName, label);
    this.rootRow.title = this.projectPath(ROOT_PROJECT);
    this.rootRow.setAttribute('aria-current', String(this.project === ROOT_PROJECT));
    paintProjectIcon(this.rootIcon, this.ctx.projectIcons.get(this.projectPath(ROOT_PROJECT)));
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
    this.el.dataset.view = 'start';
    this.render();
    if (this.chat) this.composer.focus();
    else if (this.mobile.matches || this.composer.el.hidden || !this.composer.el.querySelector('textarea:enabled')) this.title.focus();
    else this.composer.focus();
  }

  private async start(project: string, text: string, attachments: Attachment[], skills: string[]): Promise<boolean> {
    if (this.chat && !this.connected) return false;
    const engine = this.renderEngines(project);
    const settings = (this.chat ? this.chatModel : this.projectModel)?.selection(`${engine}:${project}`);
    const claudeSettings = engine === 'claude' && settings;
    if (engine === 'claude' && !claudeSettings) return this.startClaude(project, text, attachments);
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
        : await this.workspace.start({ project, text, attachments, skills, receptionNotes: true,
          ...(this.chat ? { settings } : { effort: this.effort.value(project) }) });
      this.effort.sync('', false);
      const chat: StartingCodexChat = { id, project: this.projectLabel(project), text, at: this.ctx.now(),
        ...(claudeSettings && { engine: 'Claude Code' }) };
      const reveal = this.active && !this.el.dataset.closing && this.project === project && this.workspace.available();
      const opened = reveal && !!this.ctx.terminals?.openStartingCodex(chat, () => this.recess(false), this.button);
      this.launches.set(project, { chat, reveal: reveal && !opened, opened, seen: false });
      this.ctx.invalidate();
      return true;
    } catch (error) {
      this.problem = error instanceof Error ? error.message : tr("Could not send the request.");
      this.ctx.invalidate();
      return false;
    }
  }

  /** Starts Claude Code in the background in the project folder. The conversation continues in the office terminal. */
  private async startClaude(project: string, text: string, attachments: Attachment[]): Promise<boolean> {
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
      let reply = await spawnRequest<HostLaunchReply>('', { folder: path, prompt: text, inOffice: true, receptionNotes: true, ...(images.length ? { images } : {}) });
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
      if (reply.status !== 'opened' || !reply.agentId) throw new Error(reply.error || tr("Antigravity did not start the session."));
      this.claudeLaunch = { project, path, since, reveal: this.active && this.project === project, agentId: reply.agentId };
      return true;
    } catch (error) {
      this.problem = error instanceof Error ? error.message : tr("Could not send the request.");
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
