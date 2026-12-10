import { tr } from '../../../shared/i18n';
import type { PreviewMark } from './chat-preview-request-model';
import { MAX_PREVIEW_IMAGE_BYTES, PREVIEW_IMAGE_TYPES, previewHistoryKey, savedPreviewImages, savePreviewImage, type SavedPreviewImage } from './chat-preview-history';
import { h, setHidden, setText } from './dom';
import { mountImageComparison } from './review-image-comparison';

type Capture = { file: Blob; name: string; savedId?: string };
type Point = { mark: PreviewMark; reviewed: boolean };
type Review = { at: number; points: Point[]; captures: [Capture?, Capture?] };
const button = (label: string, click: () => void) => h('button', { type: 'button', class: 'ui-btn', text: label, on: { click } });
const empty = (): Review => ({ at: 0, points: [], captures: [] });

/** Local comparison and archive. Only the normal composer can send attachments. */
export class PreviewRevisions {
  readonly toggle = button(tr('Compare revisions'), () => this.visible ? this.close() : this.open());
  private readonly head = h('div', { class: 'ui-preview-revisions__head' }, h('strong', { text: tr('Compare revisions') }),
    button(tr('Close comparison'), () => { this.close(); this.toggle.focus(); }));
  private readonly request = h('select', { attrs: { 'aria-label': tr('Points to review') },
    on: { change: () => { this.selected = Number(this.request.value); this.render(); } } });
  private readonly uploads = h('div', { class: 'ui-preview-revisions__uploads' });
  private readonly comparison = h('div');
  private readonly points = h('ol', { class: 'ui-preview-revisions__points' });
  private readonly status = h('p', { class: 'ui-preview-request__note', role: 'status' });
  private readonly panel = h('section', { class: 'ui-preview-revisions', hidden: true, attrs: { 'aria-label': tr('Compare revisions') } },
    this.head, this.request, h('p', { class: 'ui-preview-request__note', text: tr('Choose two screenshots of the same view to compare revisions. Manual screenshots stay in this tab unless you save them.') }),
    this.uploads, this.status, this.comparison, this.points);
  private readonly scopes = new Map<string, Review[]>();
  private historyKey?: string;
  private history: SavedPreviewImage[] = [];
  private historyRead = 0;
  private choices: HTMLSelectElement[] = [];
  private key?: string;
  private selected = 0;
  private urls: string[] = [];

  constructor(stage: HTMLElement, private readonly pauseMarking: () => void, signal?: AbortSignal) {
    stage.append(this.panel);
    this.toggle.setAttribute('aria-pressed', 'false');
    signal?.addEventListener('abort', () => { this.close(); this.scopes.clear(); }, { once: true });
  }

  get visible(): boolean { return !this.panel.hidden; }

  bind(session?: string, preview?: string, project?: string): void {
    const historyKey = previewHistoryKey(project, session, preview);
    const key = historyKey ?? (session && preview ? JSON.stringify([session, preview]) : undefined);
    if (key === this.key) return;
    this.close();
    this.key = key;
    this.historyKey = historyKey;
    this.selected = 0;
  }

  remember(marks: readonly PreviewMark[]): void {
    if (!this.key || !marks.length) return;
    const reviews = this.reviews();
    reviews.push({ at: Date.now(), captures: [], points: marks.map(mark => ({ mark: structuredClone(mark), reviewed: false })) });
    if (reviews.length > 6) reviews.splice(1, 1);
    this.selected = reviews.length - 1;
  }

  close(): void {
    setHidden(this.panel, true);
    this.toggle.setAttribute('aria-pressed', 'false');
    this.historyRead++;
    this.history = [];
    this.choices = [];
    this.uploads.replaceChildren();
    this.release();
  }

  private open(): void {
    if (!this.key) return;
    this.pauseMarking();
    setHidden(this.panel, false);
    this.toggle.setAttribute('aria-pressed', 'true');
    setText(this.status, '');
    this.render();
    void this.loadHistory();
    this.head.querySelector('button')?.focus();
  }

  private captureLabel(entry: SavedPreviewImage): string {
    return tr('Saved screenshot from {0}', [new Date(entry.at).toLocaleString()]);
  }

  private async loadHistory(): Promise<void> {
    const key = this.historyKey;
    if (!key || !this.visible) return;
    const read = ++this.historyRead;
    try {
      const history = await savedPreviewImages(key);
      if (read !== this.historyRead) return;
      this.history = history;
      this.paintChoices();
    } catch {
      if (read === this.historyRead) setText(this.status, tr('Saved screenshots are unavailable in this browser.'));
    }
  }

  private paintChoices(): void {
    const review = this.reviews()[this.selected];
    this.choices.forEach((select, index) => {
      select.replaceChildren(h('option', { text: tr('Choose a saved screenshot'), attrs: { value: '' } }),
        ...this.history.map(entry => h('option', { text: this.captureLabel(entry), attrs: { value: entry.id } })));
      select.value = review?.captures[index]?.savedId ?? '';
      setHidden(select, !this.history.length);
    });
  }

  private async keep(file: Blob, control: HTMLButtonElement): Promise<void> {
    const key = this.historyKey;
    if (!key) return;
    control.disabled = true;
    try {
      await savePreviewImage(key, file);
      if (key !== this.historyKey || !this.visible) return;
      setText(this.status, tr('Screenshot saved in this browser.'));
      await this.loadHistory();
    } catch {
      if (key === this.historyKey && this.visible) setText(this.status, tr('Could not save this screenshot in the browser.'));
    } finally { control.disabled = false; }
  }

  private reviews(): Review[] {
    const key = this.key!;
    let result = this.scopes.get(key);
    if (result) this.scopes.delete(key);
    else {
      result = [empty()];
      if (this.scopes.size >= 8) this.scopes.delete(this.scopes.keys().next().value!);
    }
    this.scopes.set(key, result);
    return result;
  }

  private release(): void {
    this.comparison.replaceChildren();
    for (const url of this.urls) URL.revokeObjectURL(url);
    this.urls = [];
  }

  private render(): void {
    const reviews = this.reviews();
    const review = reviews[this.selected] ?? reviews[0];
    this.request.replaceChildren(...reviews.map(({ at }, index) => h('option', {
      text: index === 0 ? tr('Compare without a request') : tr('Request from {0}', [new Date(at).toLocaleString()]), attrs: { value: index },
    })));
    this.request.value = String(this.selected);
    this.release();
    this.choices = [];
    this.uploads.replaceChildren(...([0, 1] as const).map(index => {
      const capture = review.captures[index];
      const label = index ? tr('After screenshot') : tr('Before screenshot');
      const input = h('input', { type: 'file', attrs: { accept: PREVIEW_IMAGE_TYPES.join(',') }, on: { change: () => {
        const file = input.files?.[0];
        if (!file) return;
        if (!PREVIEW_IMAGE_TYPES.includes(file.type) || !file.size || file.size > MAX_PREVIEW_IMAGE_BYTES) {
          setText(this.status, tr('Choose a PNG, JPEG or WebP screenshot up to 8 MB.'));
          input.value = '';
          return;
        }
        review.captures[index] = { file, name: file.name };
        setText(this.status, '');
        this.render();
        this.uploads.querySelectorAll('input')[index]?.focus();
      } } });
      const select = h('select', { attrs: { 'aria-label': index ? tr('Saved after screenshot') : tr('Saved before screenshot') }, on: { change: () => {
        const entry = this.history.find(item => item.id === select.value);
        if (!entry) { select.value = capture?.savedId ?? ''; return; }
        review.captures[index] = { file: entry.image, name: this.captureLabel(entry), savedId: entry.id };
        setText(this.status, '');
        this.render();
        this.choices[index]?.focus();
      } } });
      this.choices.push(select);
      const keep = capture && !capture.savedId && this.historyKey
        ? button(tr('Save in this browser'), () => { void this.keep(capture.file, keep!); }) : undefined;
      return h('div', {}, h('label', {}, label, input), select, capture && h('div', { class: 'ui-preview-revisions__file' },
        h('span', { text: capture.name }), keep, button(tr('Remove {0}', [label]), () => {
          delete review.captures[index];
          this.render();
          this.uploads.querySelectorAll('input')[index]?.focus();
        })));
    }));
    this.paintChoices();
    this.points.replaceChildren(...review.points.map(point => {
      const { mark } = point;
      const label = tr('Mark point {0} as reviewed', [mark.number]);
      const check = h('input', { type: 'checkbox', on: { change: () => { point.reviewed = check.checked; } } });
      check.checked = point.reviewed;
      return h('li', {}, h('label', {}, check, label), h('p', { text: mark.comment }),
        h('details', {}, h('summary', { text: tr('Original point context') }),
          h('pre', { text: JSON.stringify({ capturedAt: mark.capturedAt, ...mark.context, adjustments: mark.changes }, null, 2) })));
    }));
    const [before, after] = review.captures;
    if (!before || !after) return;
    const urls: [string, string] = [URL.createObjectURL(before.file), URL.createObjectURL(after.file)];
    this.urls = urls;
    const side = h('div', { class: 'ui-preview-revisions__side' },
      ...urls.map((url, index) => {
        const label = index ? tr('After') : tr('Before');
        return h('figure', {}, h('img', { attrs: { src: url, alt: label } }), h('figcaption', { text: label }));
      }));
    this.comparison.append(mountImageComparison(side, urls));
  }
}
