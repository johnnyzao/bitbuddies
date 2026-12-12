import { tr } from '../../../shared/i18n';
import { MESSAGE_IMAGE_TYPES } from '../../../shared/messages';
import { antigravityLimitNotice, ANTIGRAVITY_PROMPT_MAX_BYTES, exceedsAntigravityLimit } from './composer-model';
import { DictationButton, dictationAvailable, insertDictation } from './dictation';
import { h, setHidden, setText } from './dom';
import { ProjectSkillPicker, updateSkillSelections, type ProjectSkill, type SkillSelection } from './project-skills';

export interface AttachmentLabel { id: string; name: string }
export interface Attachment extends AttachmentLabel { data: string; mime?: string }
interface DraftFile extends AttachmentLabel { file: File; url?: string }
interface Draft { text: string; files: DraftFile[]; skills: SkillSelection[]; limit: number }
interface Mode {
  key: string;
  first: boolean;
  enabled: boolean;
  attachments: boolean;
  nativeImageLimit?: number;
  skillProject?: string;
  pending: boolean;
  name: string;
  keepDraftEditable?: boolean;
  antigravity?: boolean;
}

const promptLimit = 8000;
const maxBytes = 4 * 1024 * 1024;
const empty = (): Draft => ({ text: '', files: [], skills: [], limit: promptLimit });
const imageTypes = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);

function encode(file: DraftFile): Promise<Attachment> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ id: file.id, name: file.name, mime: file.file.type, data: String(reader.result).split(',')[1] ?? '' });
    reader.onerror = () => reject(new Error(tr("Could not read {0}.", [file.name])));
    reader.readAsDataURL(file.file);
  });
}

export class ProjectComposer {
  readonly el: HTMLFormElement;
  private input = h('textarea', { attrs: { rows: 3, maxlength: promptLimit } });
  private fileInput = h('input', { type: 'file', hidden: true, attrs: { multiple: true } });
  private list = h('ul', { class: 'cp-attachments', hidden: true, attrs: { 'aria-label': tr("Draft attachments") } });
  private status = h('p', { class: 'cp-feedback', role: 'status', hidden: true });
  private lengthNotice = h('p', { class: 'cp-feedback', role: 'status', hidden: true });
  private send = h('button', { class: 'cp-primary', type: 'submit' }, h('span', { text: tr("Send") }), h('span', { text: '↑', attrs: { 'aria-hidden': 'true' } }));
  private attach = h('button', {
    class: 'cp-tool-button', type: 'button',
    attrs: { title: tr("Attach files or paste an image") }, on: { click: () => this.fileInput.click() },
  }, h('span', { class: 'cp-paperclip', attrs: { 'aria-hidden': 'true' } }), tr("Attach"));
  private label = h('label', { class: 'cp-hidden-label' });
  private dictation: DictationButton;
  private skillPicker: ProjectSkillPicker;
  private mode: Mode | undefined;
  private drafts = new Map<string, Draft>();
  private dictationEnabled = false;
  private sending = false;
  private inline = false;
  private draftStorage?: string;

  constructor(
    inputId: string,
    private submit: (key: string, text: string, attachments: Attachment[], skills: string[]) => Promise<boolean>,
    loadSkills: (project: string) => Promise<ProjectSkill[]>,
    private sentImages: Map<string, string>,
    /** Optional control joined to the send button, such as the engine picker of a new session. */
    sendPrefix?: HTMLElement,
    sendOption?: HTMLElement,
  ) {
    this.input.id = inputId;
    this.label.htmlFor = inputId;
    this.skillPicker = new ProjectSkillPicker(this.input, loadSkills, (skill, mention) => {
      const draft = this.draft();
      if (!draft || draft.skills.length >= 32) return;
      const end = mention.end + Number(this.input.value[mention.end] === ' ');
      const replacement = `$${skill.name} `;
      if (this.input.value.length - (end - mention.start) + replacement.length > this.input.maxLength) return;
      this.input.setRangeText(replacement, mention.start, end, 'end');
      this.syncInput();
      draft.skills.push({ id: skill.id, name: skill.name, start: mention.start });
    });
    this.dictation = new DictationButton((result, key) => {
      if (key === undefined) return;
      const draft = this.drafts.get(key);
      if (!draft) return;
      const visible = this.mode?.key === key;
      const start = visible ? this.input.selectionStart : draft.text.length;
      const end = visible ? this.input.selectionEnd : start;
      const inserted = insertDictation(draft.text, start, end, result.text);
      const text = inserted.value.slice(0, draft.limit);
      if (visible) {
        this.input.value = text;
        this.input.setSelectionRange(inserted.caret, inserted.caret);
        this.syncInput();
      } else {
        this.updateText(draft, text);
      }
    }, (text) => this.say(text), { draftKey: () => this.mode?.key });
    this.dictation.el.classList.add('cp-tool-button');
    this.el = h('form', { class: 'cp-compose', hidden: true },
      this.list,
      this.label,
      h('span', { class: 'bb-field cp-compose__field' }, this.input),
      this.skillPicker.el,
      h('div', { class: 'cp-compose-bar' },
        h('div', { class: 'cp-compose-tools' }, this.fileInput, this.attach, this.dictation.el),
        sendPrefix ? (sendOption
          ? h('div', { class: 'cp-compose-actions' }, sendOption, h('div', { class: 'cp-split' }, sendPrefix, this.send))
          : h('div', { class: 'cp-split' }, sendPrefix, this.send)) : this.send,
      ),
      this.status,
      this.lengthNotice,
    );
    this.input.addEventListener('input', () => this.syncInput());
    this.input.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && this.dismissSkills()) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (this.skillPicker.keydown(event)) return;
      if (event.key === 'Enter' && !event.shiftKey && !event.altKey && !event.isComposing) {
        event.preventDefault();
        if (!this.send.disabled) this.el.requestSubmit();
      }
    });
    this.input.addEventListener('paste', (event) => {
      const items = Array.from(event.clipboardData?.items ?? []);
      const images = items.filter(item => item.kind === 'file' && imageTypes.has(item.type))
        .map(item => item.getAsFile()).filter((file): file is File => file !== null);
      if (images.length) {
        event.preventDefault();
        this.addFiles(images);
      }
    });
    this.el.addEventListener('dragover', (event) => {
      event.preventDefault();
      this.el.classList.toggle('is-dropping', !!this.mode?.attachments && !this.input.disabled);
    });
    this.el.addEventListener('dragleave', (event) => {
      if (!(event.relatedTarget instanceof Node) || !this.el.contains(event.relatedTarget)) this.el.classList.remove('is-dropping');
    });
    this.el.addEventListener('drop', (event) => {
      event.preventDefault();
      this.el.classList.remove('is-dropping');
      this.addFiles(Array.from(event.dataTransfer?.files ?? []));
    });
    this.fileInput.addEventListener('change', () => {
      this.addFiles(Array.from(this.fileInput.files ?? []));
      this.fileInput.value = '';
    });
    this.el.addEventListener('submit', (event) => {
      event.preventDefault();
      void this.sendDraft();
    });
  }

  mountChatOptions(model: HTMLElement): void {
    this.inline = true;
    this.el.classList.add('cp-compose--chat');
    this.label.classList.add('ui-sr');
    const bar = this.el.querySelector('.cp-compose-bar')!;
    const tools = bar.querySelector('.cp-compose-tools')!;
    tools.append(model);
    this.send.ariaLabel = tr('Send');
    this.send.replaceChildren(h('span', { class: 'ui-chat-launch__send-icon', attrs: { 'aria-hidden': 'true' } }));
    this.attach.ariaLabel = tr('Attach files or paste an image');
    this.attach.replaceChildren(h('span', { text: '+', attrs: { 'aria-hidden': 'true' } }));
    bar.replaceChildren(tools, this.dictation.el, this.send);
  }

  keepDraftsInSession(key: string): void {
    this.draftStorage = key;
    try {
      const drafts: [string, string][] = JSON.parse(sessionStorage.getItem(key) ?? '[]');
      for (const [project, text] of drafts) this.ensureDraft(project).text = text;
    } catch { /* Session storage may be unavailable. */ }
  }

  render(mode: Mode | undefined): void {
    const changed = mode?.key !== this.mode?.key;
    this.mode = mode;
    this.skillPicker.setProject(mode?.skillProject);
    setHidden(this.el, !mode);
    if (changed) {
      this.dictation.cancel();
      this.say('');
      this.input.value = this.draft()?.text ?? '';
      this.renderFiles();
      this.resize();
    }
    if (!mode) return;
    const limit = mode.antigravity ? ANTIGRAVITY_PROMPT_MAX_BYTES : promptLimit;
    this.input.maxLength = limit;
    this.ensureDraft(mode.key).limit = limit;
    setText(this.label, tr("Request for {0}", [mode.name]));
    this.input.placeholder = this.inline ? tr('Describe what you want to do…')
      : mode.first ? tr("Write your first request…") : tr("Write a message to {0}…", [mode.name]);
    this.input.disabled = (!mode.enabled && !mode.keepDraftEditable) || this.sending;
    if (changed || this.input.disabled) this.skillPicker.update();
    this.attach.disabled = !mode.attachments || this.input.disabled;
    this.fileInput.accept = mode.nativeImageLimit ? MESSAGE_IMAGE_TYPES.join(',') : '';
    this.attach.title = mode.attachments ? tr("Attach files or paste an image") : tr("Attachments are available in Codex sessions started in BitBuddies.");
    if (!this.dictation.busy) this.dictation.el.disabled = !this.dictationEnabled || this.input.disabled;
    this.updateSend();
  }

  prefill(project: string, text: string): boolean {
    const draft = this.ensureDraft(project);
    if (draft.text || draft.files.length || this.sending) return false;
    if (this.mode?.key === project) {
      this.input.value = text;
      this.syncInput();
    } else {
      this.updateText(draft, text);
    }
    return true;
  }

  checkDictation(): void {
    void dictationAvailable().then((available) => {
      this.dictationEnabled = available;
      if (!this.dictation.busy) this.dictation.el.disabled = !available || this.input.disabled;
      if (!available) this.dictation.el.title = tr("Dictation is unavailable.");
    });
  }

  focus(): void {
    if (!this.input.disabled && !this.el.hidden) this.input.focus({ preventScroll: true });
  }

  close(): void {
    this.dictation.cancel();
    this.skillPicker.setProject(undefined);
  }

  dismissSkills(): boolean { return this.skillPicker.dismiss(); }

  image(id: string): string | undefined { return this.sentImages.get(id); }

  pruneImages(retain: Set<string>): void {
    if (this.sending) return;
    for (const [id, url] of this.sentImages) {
      if (retain.has(id)) continue;
      URL.revokeObjectURL(url);
      this.sentImages.delete(id);
    }
  }

  private draft(): Draft | undefined {
    return this.mode && this.ensureDraft(this.mode.key);
  }

  private ensureDraft(key: string): Draft {
    let draft = this.drafts.get(key);
    if (!draft) {
      draft = empty();
      this.drafts.set(key, draft);
    }
    return draft;
  }

  private say(text: string): void {
    setText(this.status, text);
    setHidden(this.status, !text);
  }

  private syncInput(): void {
    const draft = this.draft();
    if (draft) this.updateText(draft, this.input.value);
    this.resize();
    if (this.inline && this.input.selectionStart === this.input.value.length) {
      this.input.scrollTop = this.input.scrollHeight;
    }
    this.updateSend();
    this.skillPicker.update();
  }

  private updateText(draft: Draft, text: string): void {
    draft.skills = updateSkillSelections(draft.text, text, draft.skills);
    draft.text = text;
    this.saveDrafts();
  }

  private saveDrafts(): void {
    if (!this.draftStorage) return;
    const texts = [...this.drafts].filter(([, draft]) => draft.text)
      .map(([project, draft]) => [project, draft.text]);
    try {
      if (texts.length) sessionStorage.setItem(this.draftStorage, JSON.stringify(texts));
      else sessionStorage.removeItem(this.draftStorage);
    } catch { /* Session storage may be unavailable. */ }
  }

  private resize(): void {
    if (this.inline && globalThis.CSS?.supports('field-sizing', 'content')) return;
    this.input.style.height = 'auto';
    this.input.style.height = `${this.input.scrollHeight}px`;
  }

  private updateSend(): void {
    const draft = this.draft();
    const text = draft?.text.trim() ?? '';
    const overLimit = this.mode?.antigravity
      ? exceedsAntigravityLimit(text) : new TextEncoder().encode(text).length > promptLimit;
    this.send.disabled = !draft || this.input.disabled || !this.mode?.enabled
      || (this.inline && !this.mode.attachments && !!draft.files.length)
      || (!text && !draft.files.length) || overLimit;
    const notice = this.mode?.antigravity && overLimit ? antigravityLimitNotice() : '';
    setText(this.lengthNotice, notice);
    setHidden(this.lengthNotice, !notice);
    this.send.setAttribute('aria-busy', String(this.sending || this.mode?.pending === true));
  }

  private addFiles(files: File[]): void {
    const draft = this.draft();
    if (!draft || !files.length) return;
    if (!this.mode?.attachments) {
      this.say(tr("Attachments are available in Codex sessions started in BitBuddies."));
      return;
    }
    if (this.input.disabled) return;
    const nativeLimit = this.mode?.nativeImageLimit;
    if (nativeLimit && [...draft.files.map(item => item.file), ...files].some(file => !imageTypes.has(file.type))) {
      this.say(tr("Use PNG, JPEG, GIF or WebP images."));
      return;
    }
    if (nativeLimit && [...draft.files.map(item => item.file), ...files].reduce((size, file) => size + file.size, 0) > nativeLimit) {
      this.say(tr("These images are too large to send through BitBuddies."));
      return;
    }
    if (!nativeLimit && (draft.files.length + files.length > 8
        || [...draft.files.map(item => item.file), ...files].reduce((size, file) => size + file.size, 0) > maxBytes)) {
      this.say(tr("You can send up to 8 attachments and 4 MB total per request."));
      return;
    }
    for (const file of files) {
      draft.files.push({
        file, id: crypto.randomUUID(), name: file.name || tr("Pasted image"),
        url: imageTypes.has(file.type) ? URL.createObjectURL(file) : undefined,
      });
    }
    this.say('');
    this.renderFiles();
  }

  private renderFiles(): void {
    const draft = this.draft();
    this.list.replaceChildren(...(draft?.files.map((item) => {
      const remove = h('button', {
        type: 'button', text: '×', attrs: { 'aria-label': tr("Remove {0}", [item.name]) },
        on: { click: () => {
          if (this.sending) return;
          draft.files = draft.files.filter(file => file !== item);
          if (item.url) URL.revokeObjectURL(item.url);
          this.renderFiles();
          this.focus();
        } },
      });
      return h('li', { class: 'cp-attachment' },
        item.url ? h('img', { attrs: { src: item.url, alt: '' } }) : null,
        h('span', { text: item.name }), remove,
      );
    }) ?? []));
    setHidden(this.list, !draft?.files.length);
    this.updateSend();
  }

  private async sendDraft(): Promise<void> {
    if (this.send.disabled || !this.mode) return;
    const key = this.mode.key;
    const draft = this.ensureDraft(key);
    this.sending = true;
    this.render(this.mode);
    this.say('');
    try {
      const attachments = await Promise.all(draft.files.map(encode));
      // The transcript can refresh before the POST acknowledgement.
      for (const item of draft.files) if (item.url) this.sentImages.set(item.id, item.url);
      const skills = [...new Set(draft.skills.sort((a, b) => a.start - b.start).map(skill => skill.id))];
      if (await this.submit(key, draft.text.trim(), attachments, skills)) {
        this.drafts.delete(key);
        this.saveDrafts();
        if (this.mode?.key === key) {
          this.input.value = '';
          this.resize();
          this.renderFiles();
        }
      } else {
        for (const item of draft.files) this.sentImages.delete(item.id);
      }
    } catch (error) {
      this.say(error instanceof Error ? error.message : tr("Could not send the request."));
    } finally {
      this.sending = false;
      this.render(this.mode);
      if (this.mode?.key === key) this.focus();
    }
  }
}
