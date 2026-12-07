import { tr } from '../../../shared/i18n';
import { MESSAGE_IMAGE_TYPES, type MessageImage } from '../../../shared/messages';
import { h, setHidden, setText } from './dom';

type DraftImage = { file: File; mime: MessageImage['mime']; url: string; name: string };

function imageType(type: string): type is MessageImage['mime'] {
  return MESSAGE_IMAGE_TYPES.some(mime => mime === type);
}

function encode(item: DraftImage): Promise<MessageImage> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ mime: item.mime, data: String(reader.result).split(',', 2)[1] ?? '' });
    reader.onerror = reader.onabort = reject;
    reader.readAsDataURL(item.file);
  });
}

/** Local object URLs belong to the draft, never to the session that happens to be visible. */
export class ChatImages {
  readonly input = h('input', { type: 'file', hidden: true, attrs: { accept: MESSAGE_IMAGE_TYPES.join(','), multiple: true } });
  readonly button = h('button', { type: 'button', class: 'ui-msg__attach', hidden: true,
    title: tr('Attach images'), attrs: { 'aria-label': tr('Attach images') } },
  h('span', { class: 'cp-paperclip', attrs: { 'aria-hidden': 'true' } }));
  readonly list = h('ul', { class: 'ui-msg__images', hidden: true, attrs: { 'aria-label': tr('Draft attachments') } });
  readonly notice = h('p', { class: 'ui-msg__status is-error', hidden: true, role: 'status' });
  private drafts = new Map<string, DraftImage[]>();
  private key = '';
  private visible = false;
  private enabled = false;
  private maxBytes = 0;

  constructor(private field: HTMLTextAreaElement, private surface: HTMLElement, private change: () => void) {
    this.button.addEventListener('click', () => {
      if (this.maxBytes) this.input.click();
      else this.say(tr('Attach images in the session terminal.'));
    });
    this.input.addEventListener('change', () => {
      this.add(Array.from(this.input.files ?? []));
      this.input.value = '';
    });
    field.addEventListener('paste', event => {
      const { clipboardData } = event;
      const files = Array.from(clipboardData?.items ?? [])
        .filter(item => item.kind === 'file' && item.type.startsWith('image/'))
        .map(item => item.getAsFile()).filter((file): file is File => file !== null);
      if (!files.length) return;
      event.preventDefault();
      this.add(files);
    });
    surface.addEventListener('dragover', event => {
      if (!event.dataTransfer?.types.includes('Files')) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = this.enabled && this.maxBytes ? 'copy' : 'none';
      surface.classList.toggle('is-dropping', this.enabled && this.maxBytes > 0);
    });
    surface.addEventListener('dragleave', event => {
      if (!(event.relatedTarget instanceof Node) || !surface.contains(event.relatedTarget)) surface.classList.remove('is-dropping');
    });
    surface.addEventListener('drop', event => {
      const files = Array.from(event.dataTransfer?.files ?? []);
      surface.classList.remove('is-dropping');
      if (!files.length) return;
      event.preventDefault();
      this.add(files);
    });
  }

  render(key: string, visible: boolean, enabled: boolean, maxBytes: number): void {
    if (this.key === key && this.visible === visible && this.enabled === enabled && this.maxBytes === maxBytes) return;
    if (this.key !== key || !visible) this.say('');
    this.key = key;
    this.visible = visible;
    this.enabled = enabled;
    this.maxBytes = maxBytes;
    this.button.title = maxBytes ? tr('Attach images') : tr('Attach images in the session terminal.');
    if (!enabled || !maxBytes) this.surface.classList.remove('is-dropping');
    setHidden(this.button, !visible);
    this.button.disabled = !enabled;
    this.renderList();
  }

  has(key: string): boolean { return Boolean(this.drafts.get(key)?.length); }

  submission(key: string) {
    const files = this.drafts.get(key);
    if (!files?.length) return undefined;
    return {
      encode: () => Promise.all(files.map(encode)),
      clear: () => {
        for (const item of files) URL.revokeObjectURL(item.url);
        this.drafts.delete(key);
        if (key === this.key) this.renderList();
      },
      error: tr('Could not read the images.'),
    };
  }

  private add(files: File[]): void {
    if (!this.enabled || !files.length) return;
    if (!this.maxBytes) {
      this.say(tr('Attach images in the session terminal.'));
      return;
    }
    const previous = this.drafts.get(this.key) ?? [];
    if (files.some(file => !imageType(file.type) || !file.size)) {
      this.say(tr('Use PNG, JPEG, GIF or WebP images.'));
      return;
    }
    if ([...previous.map(({ file }) => file), ...files].reduce((size, file) => size + file.size, 0) > this.maxBytes) {
      this.say(tr('These images are too large to send through BitBuddies.'));
      return;
    }
    this.drafts.set(this.key, [...previous, ...files.map(file => ({
      file, mime: file.type as MessageImage['mime'], url: URL.createObjectURL(file), name: file.name || tr('Pasted image'),
    }))]);
    this.say('');
    this.renderList();
    this.change();
    this.field.focus({ preventScroll: true });
  }

  private say(text: string): void {
    setText(this.notice, text);
    setHidden(this.notice, !text);
  }

  private renderList(): void {
    const key = this.key;
    const files = this.visible ? this.drafts.get(key) ?? [] : [];
    this.list.replaceChildren(...files.map(item => h('li', { title: item.name },
      h('img', { attrs: { src: item.url, alt: item.name } }),
      h('button', { type: 'button', text: '×', attrs: { 'aria-label': tr('Remove {0}', [item.name]), disabled: !this.enabled },
        on: { click: () => {
          if (!this.enabled || key !== this.key) return;
          URL.revokeObjectURL(item.url);
          const rest = files.filter(file => file !== item);
          if (rest.length) this.drafts.set(key, rest);
          else this.drafts.delete(key);
          this.say('');
          this.renderList();
          this.change();
          this.field.focus({ preventScroll: true });
        } },
      }),
    )));
    setHidden(this.list, !files.length);
  }
}
