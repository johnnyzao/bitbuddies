// Drafts a launch request. The operation owns permissions and all communication with the host.
import { tr } from '../../../shared/i18n';
import { access, onHost } from '../net/access';
import type { UiContext } from './context';
import { DictationButton, dictationAvailable, writeDictation } from './dictation';
import { h, iconButton, setHidden, setText } from './dom';
import { ICONS } from './icons';
import { safeLocalStorage } from './prefs';
import { SpawnPopover, attachSpawnEditorKeys } from './spawn-popover';
import { claudeLaunchError, createSpawnOperation, spawnRequest, type SpawnOperation } from './spawn-operation';
import { shortPath, spawnFolders, SpawnProjectChoice, type FolderOption } from './spawn-projects';

export { shortPath, spawnFolders, type FolderOption } from './spawn-projects';

export const SPAWN_PROMPT_MAX = 8_000;
export const MAX_FILES = 8;
export const MAX_FILE_BYTES = 15 * 1024 * 1024;
const LAST_FOLDER_KEY = 'bitbuddies.spawn.folder';

export function ago(at: number, now = Date.now()): string {
  if (!at) return '';
  const minutes = Math.max(0, Math.round((now - at) / 60_000));
  if (minutes === 0) return tr("now");
  const hours = Math.round(minutes / 60);
  const readings = [[minutes, 'min'], [hours, 'h'], [Math.round(hours / 24), 'd']] as const;
  const [quantity, unit] = readings[minutes < 60 ? 0 : hours < 48 ? 1 : 2];
  return quantity + ' ' + unit;
}

export function formatBytes(n: number): string {
  const kilo = 2 ** 10;
  const mega = kilo ** 2;
  const unit = n < kilo ? 'B' : n < mega ? 'KB' : 'MB';
  const render = {
    B: () => String(n),
    KB: () => String(Math.round(n / kilo)),
    MB: () => (n / mega).toFixed(1).replace('.', ','),
  };
  return `${render[unit]()} ${unit}`;
}

function rememberedFolder(change?: string): string {
  const storage = safeLocalStorage();
  if (storage) {
    try {
      if (change !== undefined) storage.setItem(LAST_FOLDER_KEY, change);
      else return storage.getItem(LAST_FOLDER_KEY) ?? '';
    } catch { /* The folder picker still works without browser storage. */ }
  }
  return '';
}

export class SpawnPanel {
  readonly el: HTMLElement;
  private readonly folderList: HTMLElement;
  private readonly otherBtn: HTMLButtonElement;
  private readonly folder: HTMLInputElement;
  private readonly folderField: HTMLElement;
  private readonly prompt: HTMLTextAreaElement;
  private readonly fileInput: HTMLInputElement;
  private readonly fileList: HTMLElement;
  private readonly dictate: DictationButton;
  private readonly submitBtn: HTMLButtonElement;
  private readonly status: HTMLElement;
  private readonly launchHint = h('p', { class: 'ui-rename__hint' });
  private readonly popover: SpawnPopover;
  private readonly operation: SpawnOperation;
  private readonly projects = new SpawnProjectChoice();
  private folderRequest = 0;
  private readonly files = new Map<File,{element: HTMLLIElement; preview?: string}>();

  constructor(private readonly ctx: UiContext) {
    this.operation = createSpawnOperation(() => access().spawn && !ctx.store.mock && !ctx.store.replaying);
    this.folderList = h('div', { class: 'ui-spawn__folders', role: 'radiogroup', attrs: { 'aria-label': tr("Recent projects") } });
    this.otherBtn = h('button', { class: 'ui-spawn__other', type: 'button', attrs: { 'aria-controls': 'ui-spawn-custom-path', 'aria-expanded': 'false' }, on: { click: () => {
      this.projects.enterPath(this.folder.value);
      this.renderFolders();
      this.folder.focus();
    } } }, tr("+ Other folder"));
    this.folder = h('input', {
      class: 'ui-rename__input ui-spawn__path',
      type: 'text',
      attrs: { id: 'ui-spawn-folder', placeholder: '/Users/you/project', spellcheck: 'false', autocomplete: 'off', autocapitalize: 'none', 'aria-label': tr("Folder path") },
    });
    this.folderField = h('span', { class: 'bb-field', hidden: true, attrs: { id: 'ui-spawn-custom-path' } }, this.folder);
    this.prompt = h('textarea', {
      class: 'ui-rename__input ui-spawn__prompt',
      attrs: { id: 'ui-spawn-prompt', rows: 5, maxlength: SPAWN_PROMPT_MAX, placeholder: tr("What the agent should do (optional)") },
    });
    this.fileInput = h('input', { type: 'file', hidden: true, attrs: { multiple: true, 'aria-hidden': 'true', tabindex: '-1' } });
    this.fileInput.addEventListener('change', () => {
      const picked = Array.from(this.fileInput.files ?? []);
      this.addFiles(picked);
      this.fileInput.value = '';
    });
    const attachBtn = h('button', { class: 'ui-btn ui-spawn__attach', type: 'button', attrs: { title: tr("Attach images or files to the request") }, on: { click: () => this.fileInput.click() } });
    const clip = h('span', { attrs: { 'aria-hidden': 'true' } });
    clip.innerHTML = ICONS.attach;
    attachBtn.append(clip, h('span', { text: tr("Attach") }));
    this.dictate = new DictationButton(
      (t) => {
        const caret = writeDictation(this.prompt, t.text, SPAWN_PROMPT_MAX);
        this.prompt.setSelectionRange(caret, caret);
      },
      (text, error) => this.say(text, error),
    );
    setHidden(this.dictate.el, true);
    this.fileList = h('ul', { class: 'ui-spawn__files', attrs: { 'aria-label': tr("Attachments") } });
    this.submitBtn = h('button', { class: 'ui-btn ui-perm__btn ui-perm__btn--allow ui-spawn__go', type: 'button', on: { click: () => void this.submit() } }, tr("Start"));
    this.status = h('p', { class: 'ui-rename__hint ui-spawn__status', attrs: { role: 'status', 'aria-live': 'polite' } });
    this.folder.addEventListener('input', () => {
      this.projects.enterPath(this.folder.value);
    });
    const close = iconButton(ICONS.close, tr("Close"), () => this.hide(), 'ui-icon-btn--sm');
    this.el = h(
      'div',
      { class: 'ui-popover ui-spawn', role: 'dialog', tabIndex: -1, attrs: { 'aria-label': tr("New agent"), id: 'ui-spawn', popover: 'auto' } },
      h('div', { class: 'ui-popover__head' }, h('h2', { text: tr("New agent") }), close),
      h(
        'div',
        { class: 'ui-set-group ui-spawn__body' },
        h('p', { class: 'ui-spawn__label', attrs: { id: 'ui-spawn-folders-label' }, text: tr("Project") }),
        this.folderList,
        this.otherBtn,
        this.folderField,
        h('label', { class: 'ui-spawn__label', attrs: { for: 'ui-spawn-prompt' }, text: tr("Request") }),
        h('span', { class: 'bb-field' }, this.prompt),
        h('div', { class: 'ui-spawn__tools' }, this.dictate.el, attachBtn, this.fileInput),
        this.fileList,
        this.launchHint,
        this.submitBtn,
        this.status,
      ),
    );
    this.popover = new SpawnPopover(this.el, this.prompt, () => this.dictate.cancel());
    attachSpawnEditorKeys(this.el, new Set([this.folder, this.prompt]), () => { void this.submit(); });
  }

  get isOpen(): boolean {
    return this.popover.open;
  }

  toggle(trigger: HTMLElement): void {
    if (this.popover.open) {
      this.popover.hide();
      return;
    }
    const { snapshot } = this.ctx.store;
    if (this.projects.options.length === 0) {
      this.setFolders(spawnFolders(snapshot).map(path => {
        const name = path.split(/[\\/]/).at(-1) || path;
        return { path, name, lastAt: 0 };
      }));
    }
    void this.loadFolders();
    void this.checkDictation();
    setText(this.launchHint, onHost()
      ? tr("Starts Claude Code in the chosen folder on the office computer. If needed, the Claude app opens there and waits for Enter.")
      : tr("Starts Claude Code in the background on the office computer. Choose a folder that Claude Code already trusts. The desktop app will not open."));
    if (!this.operation.busy) setText(this.status, '');
    this.popover.show(trigger);
  }

  hide(): void {
    this.popover.hide();
  }

  private async loadFolders(): Promise<void> {
    const request = ++this.folderRequest;
    try {
      const r = await spawnRequest<{ folders: FolderOption[] }>('/folders');
      if (request === this.folderRequest && Array.isArray(r.folders) && r.folders.length) this.setFolders(r.folders);
    } catch {
      // is the list of rooms
    }
  }

  private async checkDictation(): Promise<void> {
    setHidden(this.dictate.el, !(await dictationAvailable()));
  }

  private setFolders(list: FolderOption[]): void {
    const wasCustom = this.projects.custom;
    this.projects.refresh(list,rememberedFolder());
    if (!wasCustom && this.projects.custom && this.projects.path) this.folder.value = this.projects.path;
    this.renderFolders();
  }

  private renderFolders(): void {
    const { custom,options,path } = this.projects;
    const now = Date.now(), doc=this.folderList.ownerDocument;
    const cards = options.map(folder => {
      const card = doc.createElement('button');
      card.type = 'button';
      card.title = folder.path;
      card.setAttribute('role','radio');
      const pieces = [['name',folder.name],['path',shortPath(folder.path)],['when',ago(folder.lastAt,now)]];
      for (const [part,label] of pieces) if (label) card.append(h('span',{class:`ui-spawn__folder-${part}`,text:label}));
      card.onclick = () => { this.projects.select(folder.path); sync(); };
      return card;
    });
    const sync = () => {
      const chosen=options.findIndex(folder=>!this.projects.custom&&folder.path===this.projects.path);
      cards.forEach((card,index)=>{
        card.className = index===chosen ? 'ui-spawn__folder is-on' : 'ui-spawn__folder';
        card.setAttribute('aria-checked',String(index===chosen));
        card.tabIndex = index===Math.max(0,chosen) ? 0 : -1;
      });
      setHidden(this.folderField,!this.projects.custom);
      this.otherBtn.classList.toggle('is-on',this.projects.custom);
      this.otherBtn.setAttribute('aria-expanded',String(this.projects.custom));
    };
    const active=this.folderList.contains(doc.activeElement) ? doc.activeElement?.getAttribute('title') : null;
    this.folderList.replaceChildren(...cards);
    sync();
    if (!custom && active) {
      const index=options.findIndex(folder=>folder.path===active), selected=options.findIndex(folder=>folder.path===path);
      (cards[index] ?? cards[selected] ?? cards[0])?.focus();
    }
    for (const [index,card] of cards.entries()) card.onkeydown = event => {
      const direction=event.key==='ArrowRight'||event.key==='ArrowDown' ? 1 : event.key==='ArrowLeft'||event.key==='ArrowUp' ? -1 : 0;
      if (!direction) return;
      event.preventDefault();
      event.stopPropagation();
      const next = (index+direction+cards.length)%cards.length;
      this.projects.select(options[next].path);
      sync();
      cards[next].focus();
    };
  }

  private addFiles(list: File[]): void {
    const newElements: HTMLLIElement[] = [];
    for (const file of list) {
      if (this.files.size === MAX_FILES) {
        this.say(tr("At most {0} attachments per request.", [MAX_FILES]),true);
        break;
      }
      if (!file.size || this.files.has(file)) continue;
      if (file.size > MAX_FILE_BYTES) {
        this.say(tr("{0} is over {1} MB.", [file.name,MAX_FILE_BYTES/(1024**2)]),true);
        continue;
      }
      const preview = file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined;
      const thumbnail = preview ? h('img',{attrs:{src:preview,alt:''}}) : h('span',{
        class:'ui-spawn__thumb--doc', text:file.name.slice(file.name.lastIndexOf('.')+1,undefined).slice(0,4).toUpperCase() || tr("FILE"),
        attrs:{'aria-hidden':'true'},
      });
      thumbnail.classList.add('ui-spawn__thumb');
      const remove=iconButton(ICONS.close,tr("Remove {0}",[file.name]),()=>this.removeFile(file),'ui-icon-btn--sm ui-spawn__file-x');
      const meta=h('span',{class:'ui-spawn__file-meta'},
        h('span',{class:'ui-spawn__file-name',attrs:{title:file.name},text:file.name}),
        h('span',{class:'ui-spawn__file-size',text:formatBytes(file.size)}));
      const element=h('li',{class:'ui-spawn__file'},thumbnail,meta,remove);
      this.files.set(file,{element,preview});
      newElements.push(element);
    }
    this.fileList.append(...newElements);
  }

  private removeFile(file: File): void {
    const row = this.files.get(file);
    if (!row) return;
    this.files.delete(file);
    row.element.remove();
    if (row.preview) URL.revokeObjectURL(row.preview);
  }

  private clearFiles(): void {
    for (const file of this.files.keys()) this.removeFile(file);
  }

  private say(text: string, error = false): void {
    setText(this.status, text);
    this.status.classList.toggle('is-error', error);
  }

  private async submit(): Promise<void> {
    if (this.operation.busy) return;
    if (this.dictate.busy) return this.say(tr("Wait for the dictation to finish."), true);
    const folder = this.projects.custom ? this.folder.value.trim() : this.projects.path;
    if (!folder) return this.say(tr("Choose the project."), true);
    const request = this.operation.begin({
      folder, prompt: this.prompt.value, files: [...this.files.keys()],
    }, step => {
      if (step.phase === 'start') this.say(tr("Starting on the office computer…"));
      else if (step.total === 1) this.say(tr("Sending the attachment…"));
      else this.say(tr("Sending attachments ({0} of {1})…", [step.done, step.total]));
    });
    if (!request) return this.say(tr("Starting new agents is disabled."), true);
    this.submitBtn.disabled = true;
    try {
      const info = await request;
      if (info.status === 'opened') {
        const running = info.how === 'cli';
        this.say(
          running
            ? tr("The session has started on the office computer. It will appear here when there is activity.")
            : info.note
              ? tr("The Claude app opened. Press Enter there to start the session manually. Automatic start reported: {0}.", [info.note])
              : tr("The Claude app is ready. Press Enter there to start the session."),
          !running && !!info.note,
        );
        this.prompt.value = '';
        this.clearFiles();
        rememberedFolder(folder);
        this.ctx.announce(running ? tr("New agent running.") : tr("The new session is open in Claude."));
      } else this.say(info.error ? tr("Didn't open: {0}", [claudeLaunchError(info.error)]) : tr("The host did not confirm the launch."), true);
    } catch (err) {
      this.say(tr("Didn't open: {0}", [claudeLaunchError((err as Error).message)]), true);
    } finally {
      this.submitBtn.disabled = false;
    }
  }
}
