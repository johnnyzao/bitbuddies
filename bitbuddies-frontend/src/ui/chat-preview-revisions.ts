import { tr } from '../../../shared/i18n';
import type { PreviewMark } from './chat-preview-request-model';
import { h, setHidden, setText } from './dom';
import { mountImageComparison } from './review-image-comparison';

type Capture = { file: File };
type Point = { mark: PreviewMark; reviewed: boolean };
type Review = { at: number; points: Point[]; captures: [Capture?, Capture?] };
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const allowed = ['image/png', 'image/jpeg', 'image/webp'];
const button = (label: string, click: () => void) => h('button', { type: 'button', class: 'ui-btn', text: label, on: { click } });
const empty = (): Review => ({ at: 0, points: [], captures: [] });

/** Keeps images local to the visible review. Only the normal composer can send attachments. */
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
    this.head, this.request, h('p', { class: 'ui-preview-request__note', text: tr('Choose two screenshots of the same view to compare revisions. The files stay in this tab.') }),
    this.uploads, this.status, this.comparison, this.points);
  private readonly scopes = new Map<string, Review[]>();
  private key?: string;
  private selected = 0;
  private urls: string[] = [];

  constructor(stage: HTMLElement, private readonly pauseMarking: () => void, signal?: AbortSignal) {
    stage.append(this.panel);
    this.toggle.setAttribute('aria-pressed', 'false');
    signal?.addEventListener('abort', () => { this.close(); this.scopes.clear(); }, { once: true });
  }

  get visible(): boolean { return !this.panel.hidden; }

  bind(session?: string, preview?: string): void {
    const key = session && preview ? JSON.stringify([session, preview]) : undefined;
    if (key === this.key) return;
    this.close();
    this.key = key;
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
    this.release();
  }

  private open(): void {
    if (!this.key) return;
    this.pauseMarking();
    setHidden(this.panel, false);
    this.toggle.setAttribute('aria-pressed', 'true');
    setText(this.status, '');
    this.render();
    this.head.querySelector('button')?.focus();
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
    this.uploads.replaceChildren(...([0, 1] as const).map(index => {
      const capture = review.captures[index];
      const label = index ? tr('After screenshot') : tr('Before screenshot');
      const input = h('input', { type: 'file', attrs: { accept: allowed.join(',') }, on: { change: () => {
        const file = input.files?.[0];
        if (!file) return;
        if (!allowed.includes(file.type) || !file.size || file.size > MAX_FILE_BYTES) {
          setText(this.status, tr('Choose a PNG, JPEG or WebP screenshot up to 8 MB.'));
          input.value = '';
          return;
        }
        review.captures[index] = { file };
        setText(this.status, '');
        this.render();
        this.uploads.querySelectorAll('input')[index]?.focus();
      } } });
      return h('div', {}, h('label', {}, label, input), capture && h('div', { class: 'ui-preview-revisions__file' },
        h('span', { text: capture.file.name }), button(tr('Remove {0}', [label]), () => {
          delete review.captures[index];
          this.render();
          this.uploads.querySelectorAll('input')[index]?.focus();
        })));
    }));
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
