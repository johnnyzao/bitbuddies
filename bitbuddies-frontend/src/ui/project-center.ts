import { tr } from '../../../shared/i18n';
import type { Rect } from '../art/api';
import type { OfficeSurfaceWorld } from '../world';
import { brandMark } from './brand';
import { PROJECT_CENTER_ICON } from './office-menu-art';
import { tabAction, type CodexWorkspace } from './codex-workspace';
import { attachScrollbar, ChoiceMenu, componentMotion } from './component-motion';
import type { UiContext } from './context';
import { h, iconButton, setHidden, setText } from './dom';
import { normalizeSearch } from './format';
import { PopupShell, type PopupOrigin } from './popup-shell';
import { ProjectComposer, type Attachment } from './project-composer';
import { createProjectIcon, paintProjectIcon, ProjectIconEditor } from './project-icons';
import './project-center.css';
import './project-select.css';
import './project-library.css';

const storageKey = 'bitbuddies.project-center.recent';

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
  private antigravityStart = button(tr("New Antigravity session"), () => void this.startAntigravity());
  private antigravityRunning = h('div', { class: 'cp-antigravity-actions' });
  private antigravityPanel = h('div', { class: 'cp-antigravity-actions', hidden: true }, this.antigravityStart, this.antigravityRunning);
  private antigravityKey = '';
  private antigravityPending = false;
  private composer: ProjectComposer;
  private iconEditor: ProjectIconEditor;
  private recent = storedRecents();
  private showAll = false;
  private project = '';
  private problem = '';
  private launches = new Map<string, { id: string; reveal: boolean }>();
  private rowsKey = '';
  private projectsLoading = false;

  constructor(private ctx: UiContext, private workspace: CodexWorkspace) {
    this.iconEditor = new ProjectIconEditor(ctx.projectIcons);
    this.composer = new ProjectComposer(
      'cp-message',
      (project, text, attachments, skills) => this.start(project, text, attachments, skills),
      project => workspace.skills(project),
      workspace.images,
    );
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
    const header = h('header', { class: 'cp-window-bar' },
      h('div', { class: 'cp-window-title' },
        brandMark(32),
        h('h1', { text: title, attrs: { id: 'cp-window-title' } }),
      ),
      h('div', { class: 'cp-window-tools' },
        this.ctx.store.mock ? h('span', { class: 'cp-simulation', text: tr("Simulation") }) : null,
        recess,
      ),
    );
    const rowsScroll = attachScrollbar(this.rows, tr("Projects"));
    const projects = h('aside', { class: 'cp-projects', attrs: { 'aria-label': tr("Projects") } },
      h('div', { class: 'cp-library-head' },
        h('h2', { text: tr("Projects") }), this.count, this.filterMenu.el),
      h('div', { class: 'cp-search bb-field' }, h('span', { class: 'cp-search-icon', attrs: { 'aria-hidden': 'true' } }), this.search, this.searchClear),
      this.listStatus, rowsScroll.el,
    );
    const folder = h('span', { class: 'cp-empty-folder', attrs: { 'aria-hidden': 'true' } });
    folder.innerHTML = PROJECT_CENTER_ICON;
    this.emptyPane.append(folder, this.emptyTitle);
    if (!this.ctx.store.mock) this.emptyPane.append(h('p', { text: tr("Select a folder to start a session.") }));
    this.projectPane.append(
      h('header', { class: 'cp-project-heading' }, this.projectMark,
        h('div', {}, this.title, this.path)),
      this.iconEditor.el, this.antigravityPanel, this.composer.el,
    );
    this.startPanel.append(back, this.emptyPane, this.projectPane, this.feedback, this.cleanup);
    this.el = h('dialog', {
      class: 'cp-workspace', attrs: { id: 'project-center', 'aria-labelledby': 'cp-window-title', 'data-view': 'projects' },
    }, h('div', { class: 'cp-window' }, header, h('div', { class: 'cp-window-body' }, projects, this.startPanel)));
    this.shell = new PopupShell(this.el, () => { if (!this.composer.dismissSkills()) this.recess(); });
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
      if (event.target === this.search && this.search.value) { this.clearSearch(); return; }
      if (!this.composer.dismissSkills()) this.recess();
    });
  }

  mountBook(book: OfficeSurfaceWorld): void {
    const label = tr("Project Center");
    const launch = h('button', { type: 'button', class: 'ui-meeting-launch cp-book-launch', title: label, hidden: true,
      attrs: { 'aria-label': label, 'aria-haspopup': 'dialog', 'aria-controls': this.el.id } });
    document.body.append(launch);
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
    this.filterMenu.dismiss(false, true);
    this.composer.close();
    this.shell.close(!animate);
  }

  render(): void {
    const selection = this.ctx.selection();
    this.workspace.track(this.el.open, selection?.type === 'agent' ? this.ctx.agent(selection.id) : undefined);
    if (!this.el.open) return;
    if (!this.workspace.available()) {
      this.recess(false);
      return;
    }

    const data = this.workspace.data;
    const mock = this.ctx.store.mock;
    const projects = mock ? (this.ctx.store.snapshot?.rooms.map(room => room.name) ?? []) : (data?.projects ?? []);
    for (const [project, launch] of this.launches) {
      const tab = data?.tabs.find(tab => tab.id === launch.id);
      if (!tab && data && !this.workspace.refreshError) this.launches.delete(project);
      const agent = tab && this.workspace.agentFor(tab);
      if (agent) this.launches.delete(project);
      if (agent && launch.reveal && project === this.project) {
        this.recess(false);
        this.ctx.select({ type: 'agent', id: agent.id }, { focus: true });
        return;
      }
    }

    this.renderProjects(projects);
    const project = projects.includes(this.project) ? this.project : '';
    const launch = this.launches.get(project);
    const starting = launch && data?.tabs.find(tab => tab.id === launch.id);
    const pending = !!launch && starting?.status !== 'idle';
    const failed = data?.tabs.find(tab => tab.project === project && tab.status === 'idle' && !!tab.error && !this.workspace.agentFor(tab));
    const reason = this.problem || this.workspace.refreshError || failed?.error ||
      (pending ? tr("Starting the Codex session…") :
        project && data && !this.workspace.ready ? tr("Codex is not available on this computer yet.") : '');
    setText(this.title, project);
    setText(this.path, this.projectPath(project));
    setHidden(this.path, !this.path.textContent || mock);
    paintProjectIcon(this.projectMark, this.ctx.projectIcons.get(this.projectPath(project)));
    setHidden(this.emptyPane, !!project);
    setHidden(this.projectPane, !project);
    this.startPanel.setAttribute('aria-labelledby', project ? this.title.id : this.emptyTitle.id);
    if (!project) this.el.dataset.view = 'projects';
    this.iconEditor.render(mock ? '' : project, this.projectPath(project));
    this.renderAntigravity(project);
    setText(this.feedbackText, reason);
    setHidden(this.feedbackSpinner, !pending || !!(this.problem || this.workspace.refreshError || failed?.error));
    setHidden(this.feedback, !reason);
    setHidden(this.cleanup, !failed);
    this.cleanup.disabled = !this.workspace.ready || this.workspace.busy;
    this.composer.render(project && !mock ? {
      key: project, first: true, name: 'Codex', pending: this.workspace.busy || pending,
      enabled: this.workspace.ready && !this.workspace.busy && !pending && !failed,
      attachments: data?.attachments === true, skillProject: project,
    } : undefined);
  }

  private clearSearch(): void {
    this.search.value = '';
    this.search.focus({ preventScroll: true });
    this.render();
  }

  private renderAntigravity(project: string): void {
    const available = !!project && !!this.ctx.terminals?.antigravityAvailable;
    setHidden(this.antigravityPanel, !available);
    this.antigravityStart.disabled = this.antigravityPending;
    setText(this.antigravityStart, this.antigravityPending ? tr("Opening the terminal…") : tr("New Antigravity session"));
    const terms = available ? (this.ctx.store.snapshot?.ptys ?? [])
      .filter(pty => pty.provider === 'antigravity' && pty.project === project && pty.exitedAt === undefined) : [];
    const labels = terms.map(pty => [pty.id, this.ctx.agent(pty.agentId)?.name ?? ''] as const);
    const key = JSON.stringify(labels);
    if (key === this.antigravityKey) return;
    this.antigravityKey = key;
    this.antigravityRunning.replaceChildren(...labels.map(([id, name], index) => button(
      name ? tr("Open Antigravity terminal · {0}", [name])
        : labels.length > 1 ? tr("Open Antigravity terminal · {0}", [index + 1])
        : tr("Open Antigravity terminal"),
      () => {
        this.recess(false);
        this.ctx.terminals?.showAntigravity(id);
      },
    )));
  }

  private async startAntigravity(): Promise<void> {
    const terminals = this.ctx.terminals, project = this.project;
    if (!terminals?.antigravityAvailable || !project || this.antigravityPending) return;
    this.antigravityPending = true;
    this.problem = '';
    this.render();
    try {
      await terminals.newAntigravity(project);
      if (this.el.open && this.project === project) this.recess(false);
    } catch (error) {
      if (this.project === project) this.problem = error instanceof Error ? error.message : String(error);
    } finally {
      this.antigravityPending = false;
      this.render();
    }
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

  private projectPath(project: string): string {
    const root = this.workspace.data?.root;
    if (!root || !project) return '';
    const separator = root.includes('\\') ? '\\' : '/';
    return root.replace(/[\\/]+$/, '') + separator + project;
  }

  private selectProject(project: string): void {
    for (const [name, launch] of this.launches) {
      if (name !== project) launch.reveal = false;
    }
    this.project = project;
    this.problem = '';
    this.recent = [project, ...this.recent.filter(id => id !== project)].slice(0, 12);
    try { localStorage.setItem(storageKey, JSON.stringify(this.recent)); } catch { /* storage can be disabled */ }
    this.el.dataset.view = 'start';
    this.render();
    if (this.mobile.matches || this.composer.el.hidden || !this.composer.el.querySelector('textarea:enabled')) {
      this.title.focus();
    } else {
      this.composer.focus();
    }
  }

  private async start(project: string, text: string, attachments: Attachment[], skills: string[]): Promise<boolean> {
    if (!this.el.open || !this.workspace.available() || !this.workspace.ready || this.workspace.busy) return false;
    const launch = this.launches.get(project);
    const tab = launch && this.workspace.data?.tabs.find(tab => tab.id === launch.id);
    if (launch && tab?.status !== 'idle') return false;
    this.problem = '';
    try {
      const { id } = await this.workspace.act<{ id: string }>('', { project, text, attachments, skills });
      this.launches.set(project, { id, reveal: this.el.open && this.project === project });
      this.ctx.invalidate();
      return true;
    } catch (error) {
      this.problem = error instanceof Error ? error.message : tr("Could not send the request.");
      this.ctx.invalidate();
      return false;
    }
  }

  private async closeFailed(): Promise<void> {
    const tab = this.workspace.data?.tabs.find(tab => tab.project === this.project && tab.status === 'idle' && !!tab.error && !this.workspace.agentFor(tab));
    if (!tab || !this.workspace.available() || this.workspace.busy) return;
    this.problem = '';
    try {
      await this.workspace.act(tabAction(tab.id, 'close'), {});
      if (this.launches.get(tab.project)?.id === tab.id) this.launches.delete(tab.project);
    } catch (error) {
      this.problem = error instanceof Error ? error.message : tr("Could not send the request.");
    } finally {
      this.ctx.invalidate();
    }
  }
}
