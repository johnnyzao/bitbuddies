import { tr } from '../../../shared/i18n';
import type { RoomInfo } from '../../../shared/types';
import type { GitCommit, GitFile, GitLines, GitStatus, GitSummary, GitView, ProjectChangesSource } from '../net/project-changes';
import { h, iconButton } from './dom';
import { ICONS } from './icons';
import { PopupShell } from './popup-shell';
import { projectChangesIcon } from './project-changes-icon';
import { currentDiffFile, filePath, fileSearch, parseProjectPatch } from './project-diff-model';

type FileView = Exclude<GitView, 'outgoing'>;
const views = ['working', 'staged', 'outgoing'] as const;
const labels = {
  working: tr('Unstaged'),
  staged: tr('Staged'),
  outgoing: tr('Not pushed'),
};

function stateLabel(code: string | null): string {
  switch (code) {
    case '?': return tr('Untracked');
    case 'A': return tr('Added');
    case 'D': return tr('Deleted');
    case 'U': return tr('Conflict');
    case 'T': return tr('Type changed');
    default: return tr('Modified');
  }
}

function button(text: string, click: () => void, className = 'ui-git__button', attrs?: Record<string, string>): HTMLButtonElement {
  return h('button', { type: 'button', text, class: className, attrs, on: { click } });
}

function message(text: string): HTMLParagraphElement {
  return h('p', { class: 'ui-git__message', text });
}

function fileLines(file: GitFile, view: FileView): GitLines | undefined {
  return view === 'working' ? file.workingLines : file.stagedLines;
}

function lineCount(counts?: GitLines): HTMLElement | undefined {
  if (!counts) return;
  return h('span', { class: 'ui-git__counts' },
    h('span', { class: 'ui-git__added', text: '+' + counts.added }),
    h('span', { class: 'ui-git__removed', text: '−' + counts.removed }));
}

function fileCode(code: string | null): HTMLElement {
  return h('span', { class: 'ui-git__code', text: code ?? '', attrs: { 'data-state': code ?? '', 'aria-hidden': 'true' } });
}

function patchElement(patch: string, serverLimited: boolean): HTMLElement {
  const parsed = parseProjectPatch(patch);
  const section = h('div', { class: 'ui-git__patch' });
  for (const block of parsed.blocks) {
    const body = h('div', { class: 'ui-git__hunk-body' });
    for (const line of block.lines) body.append(h('div', { class: 'ui-git__line ui-git__line--' + line.kind },
      h('span', { class: 'ui-git__line-number', text: String(line.before ?? ''), attrs: { 'aria-hidden': 'true' } }),
      h('span', { class: 'ui-git__line-number', text: String(line.after ?? ''), attrs: { 'aria-hidden': 'true' } }),
      h('span', { class: 'ui-git__sign', text: line.sign ?? '' }),
      h('code', { text: line.text || ' ' })));
    section.append(h('section', { class: 'ui-git__hunk', tabIndex: 0, attrs: { 'aria-label': tr('Diff block') } },
      block.heading && h('header', { class: 'ui-git__hunk-head', text: block.heading }), body));
  }
  if (parsed.limited || serverLimited) section.append(message(tr('Only part of this diff is shown.')));
  return section;
}

export class ProjectChangesPanel {
  private readonly crumb = h('p', { class: 'ui-git__crumb' });
  private readonly branch = h('code', { class: 'ui-git__branch', hidden: true });
  private readonly fileTotal = h('span', { class: 'ui-git__total', hidden: true });
  private readonly summary = h('p', { class: 'ui-git__summary', role: 'status' });
  private readonly content = h('div', { class: 'ui-git__content' });
  private readonly refresh = iconButton(ICONS.reload, tr('Refresh'), () => void this.load(), 'ui-git__button');
  private readonly close = button('×', () => this.dismiss(), 'ui-git__button ui-git__close', { 'aria-label': tr('Close') });
  private readonly switches = new Map(views.map(view => [view,
    button(labels[view], () => this.switchTo(view), 'ui-git__view')]));
  private readonly nav = h('nav', { class: 'ui-git__nav', attrs: { 'aria-label': tr('Project changes') } }, ...this.switches.values());
  readonly el = h('dialog', { class: 'ui-dialog ui-git', attrs: { 'aria-label': tr('Project changes') } },
    h('header', { class: 'ui-git__head' }, h('div', { class: 'ui-git__mark' }, projectChangesIcon()),
      h('div', { class: 'ui-git__title' }, this.crumb, h('h2', { text: tr('Project changes') })),
      h('div', { class: 'ui-git__meta' }, this.branch, this.fileTotal), this.refresh, this.close),
    this.nav, this.summary, this.content,
    h('footer', { class: 'ui-git__foot', text: tr('Read only') }));
  private readonly shell = new PopupShell(this.el, () => this.dismiss());
  private room?: RoomInfo;
  private opener?: HTMLElement;
  private request?: AbortController;
  private status?: GitStatus;
  private view: GitView = 'working';
  private selected?: string;
  private filter = '';

  constructor(private readonly source: ProjectChangesSource,
    private readonly report: (room: RoomInfo, summary: GitSummary) => void) {
    this.el.addEventListener('keydown', event => event.stopPropagation());
    this.el.addEventListener('close', () => {
      this.request?.abort();
      this.content.replaceChildren();
      this.room = undefined;
      this.status = undefined;
      this.opener?.focus({ preventScroll: true });
      this.opener = undefined;
    });
  }

  open(room: RoomInfo, opener: HTMLElement): void {
    this.opener = opener;
    this.room = room;
    this.view = 'working';
    this.selected = undefined;
    this.filter = '';
    this.status = undefined;
    this.crumb.textContent = tr('Office') + ' › ' + room.name;
    this.el.setAttribute('aria-label', tr('Project changes') + ' · ' + room.name);
    this.shell.show();
    this.close.focus();
    void this.load(true);
  }

  private dismiss(): void {
    this.request?.abort();
    this.shell.close();
  }

  private switchTo(view: GitView): void {
    if (this.view === view) return;
    this.view = view;
    if (view === 'outgoing' || !this.status) void this.load();
    else {
      this.request?.abort();
      this.paintStatus(this.status);
    }
  }

  private begin(): AbortSignal {
    this.request?.abort();
    this.request = new AbortController();
    return this.request.signal;
  }

  private syncNav(): void {
    for (const [view, control] of this.switches) {
      control.setAttribute('aria-pressed', String(this.view === view));
      const count = this.status && (view === 'outgoing' ? this.status.ahead :
        this.status.files.filter(file => file[view] !== null).length);
      control.replaceChildren(labels[view]);
      if (count != null) {
        const label = String(count) + (view !== 'outgoing' && this.status?.truncated ? '+' : '');
        control.append(h('span', { class: 'ui-git__view-count', text: label, attrs: { 'aria-hidden': 'true' } }));
        control.setAttribute('aria-label', labels[view] + ' · ' + label);
      } else control.removeAttribute('aria-label');
    }
  }

  private async load(chooseView = false): Promise<void> {
    const room = this.room;
    if (!room) return;
    const signal = this.begin();
    const view = this.view;
    this.status = undefined;
    this.branch.hidden = true;
    this.fileTotal.hidden = true;
    this.syncNav();
    this.summary.textContent = tr('Reading Git status…');
    this.content.replaceChildren();
    try {
      const data = view === 'outgoing' ? await this.source.outgoing(room, signal) : await this.source.details(room, signal);
      if (signal.aborted || this.room !== room) return;
      this.report(room, data);
      if (!data.repository) {
        this.summary.textContent = tr('This room does not have its own Git repository.');
        return;
      }
      if (chooseView && data.status.files.every(file => !file.working)) {
        if (data.status.files.some(file => file.staged)) this.view = 'staged';
        else if (data.status.ahead) { this.view = 'outgoing'; void this.load(); return; }
      }
      const outgoing = 'commits' in data ? data as { commits?: GitCommit[]; truncated?: boolean } : undefined;
      this.paintStatus(data.status, outgoing?.commits, outgoing?.truncated);
    } catch {
      if (!signal.aborted) this.summary.textContent = tr('Git status is unavailable. Try refreshing.');
    }
  }

  private paintStatus(status: GitStatus, commits: GitCommit[] = [], limited = false): void {
    this.status = status;
    this.syncNav();
    this.branch.textContent = status.branch === '(detached)' ? tr('Detached HEAD') : status.branch;
    this.branch.title = this.branch.textContent;
    this.branch.hidden = !status.branch;
    this.fileTotal.textContent = status.changed === 1 && !status.truncated ? tr('1 changed file') :
      tr('{0} changed files', [status.truncated ? status.changed + '+' : status.changed]);
    this.fileTotal.hidden = false;
    this.summary.textContent = status.truncated ? tr('Only part of the change list is shown.') : '';
    this.content.classList.toggle('ui-git__content--split', this.view !== 'outgoing');
    if (this.view === 'outgoing') {
      const note = status.upstream == null ? tr('This branch has no upstream configured.') :
        status.ahead == null ? tr('The upstream reference is not available locally.') :
        tr('Compared with the local reference for {0}. No fetch was run.', [status.upstream]);
      this.content.replaceChildren(message(note));
      if (!commits.length && status.ahead === 0) this.content.append(message(tr('No outgoing commits.')));
      if (commits.length) {
        this.content.append(h('ul', { class: 'ui-git__commits' }, ...commits.map(commit => h('li', {},
          h('code', { text: commit.id }), h('span', { text: commit.subject })))));
      }
      if (limited) this.content.append(message(tr('Only part of the commit list is shown.')));
      return;
    }
    this.paintFiles(status, this.view);
  }

  private paintFiles(status: GitStatus, view: FileView): void {
    const files = status.files.filter(file => file[view] !== null);
    const list = h('ul', { class: 'ui-git__files', attrs: { 'aria-label': labels[view] } });
    const input = h('input', { class: 'ui-git__filter', type: 'search',
      attrs: { placeholder: tr('Filter files…'), 'aria-label': tr('Filter files by path') } });
    input.value = this.filter;
    const detail = h('section', { class: 'ui-git__detail', attrs: { 'aria-label': tr('Diff') } });
    this.content.replaceChildren(h('aside', { class: 'ui-git__index' },
      h('div', { class: 'ui-git__index-head' }, input), list), detail);

    const choose = (file: GitFile) => {
      this.selected = file.path;
      for (const row of list.querySelectorAll<HTMLButtonElement>('.ui-git__file')) {
        row.setAttribute('aria-current', String(row.dataset.path === file.path));
      }
      void this.showPatch(view, file, detail);
    };
    const paintList = () => {
      list.replaceChildren();
      if (!files.length) {
        list.append(h('li', {}, message(view === 'working' ? tr('No unstaged changes.') : tr('No staged changes.'))));
        return;
      }
      const groups = new Map<string, GitFile[]>();
      for (const file of fileSearch(files, this.filter)) {
        const { folder } = filePath(file.path);
        const group = groups.get(folder) ?? [];
        group.push(file);
        groups.set(folder, group);
      }
      for (const [folder, group] of groups) {
        list.append(h('li', { class: 'ui-git__folder' },
          h('div', { class: 'ui-git__folder-label', text: folder || tr('Repository root'), title: folder }),
          h('ul', { attrs: { 'aria-label': folder || tr('Repository root') } }, ...group.map(file => {
            const label = file.path + ' · ' + stateLabel(file[view]);
            const row = button('', () => choose(file), 'ui-git__file',
              { 'aria-label': label, 'aria-current': String(this.selected === file.path), 'data-path': file.path });
            row.title = label;
            row.append(fileCode(file[view]), h('span', { class: 'ui-git__file-name', text: filePath(file.path).name }),
              lineCount(fileLines(file, view)) ?? '');
            return h('li', {}, row);
          }))));
      }
      if (!groups.size) list.append(h('li', {}, message(tr('No files match the filter.'))));
    };
    input.addEventListener('input', () => { this.filter = input.value; paintList(); });
    paintList();
    const file = currentDiffFile(files, view, this.selected);
    if (file) choose(file);
  }

  private async showPatch(view: FileView, file: GitFile, detail: HTMLElement): Promise<void> {
    const room = this.room;
    if (!room) return;
    const signal = this.begin();
    const other = view === 'working' ? 'staged' : 'working';
    const twin = file[other] && button(other === 'staged' ? tr('View in next commit') : tr('View unstaged'), () => {
      this.switchTo(other);
      this.switches.get(other)?.focus({ preventScroll: true });
    });
    const header = h('header', { class: 'ui-git__file-head' },
      h('div', {}, h('h3', { text: filePath(file.path).name }), h('p', { text: file.path, title: file.path })),
      fileCode(file[view]), twin);
    const base = h('div', { class: 'ui-git__base' },
      view === 'working' ? tr('Git index') : tr('Last commit (HEAD)'),
      h('span', { text: '→', attrs: { 'aria-hidden': 'true' } }),
      view === 'working' ? tr('Working copy') : tr('Git index'), lineCount(fileLines(file, view)));
    const body = h('div', { class: 'ui-git__diff-scroll' });
    detail.replaceChildren(header, base, body);
    if (file.protected) { body.append(message(tr('The contents of this file are hidden.'))); return; }
    body.append(message(tr('Reading diff…')));
    const unavailable = () => message(tr('The diff is unavailable. Refresh to check the file again.'));
    try {
      const data = await this.source.patch(room, view, file, signal);
      if (signal.aborted) return;
      body.replaceChildren(!data.available ? unavailable() : data.patch ? patchElement(data.patch, !!data.truncated) :
        message(tr('No text diff for this file.')));
    } catch {
      if (!signal.aborted) body.replaceChildren(unavailable());
    }
  }
}
