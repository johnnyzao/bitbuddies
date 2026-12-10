import { tr } from '../../../shared/i18n';
import type { DeliveryAttachment } from '../../../shared/types';
import { onHost } from '../net/access';
import { fileUrl, responseError } from './delivery-feed';
import { h, iconButton } from './dom';
import { ICONS } from './icons';
import { PopupShell } from './popup-shell';

type Point = { x: number; y: number };
const maxText = 200_000;

/** Navigation owns one media pane at a time, including cancellation for text views. */
export class DeliveryViewer {
  readonly el: HTMLDialogElement;
  private readonly shell: PopupShell;
  private readonly body = h('div', { class: 'ui-deliv-viewer__body' });
  private readonly name = h('span', { class: 'ui-deliv-viewer__title' });
  private readonly counter = h('span', { class: 'ui-deliv-viewer__count' });
  private readonly external = h('a', { class: 'ui-btn ui-deliv-viewer__open', text: tr('Open'), attrs: { target: '_blank', rel: 'noopener' } });
  private readonly download = h('a', { class: 'ui-btn ui-deliv-viewer__open', text: tr('Download'), hidden: true });
  private readonly previous = iconButton(ICONS.chevronLeft, tr('Previous'), () => this.move(-1), 'ui-deliv-viewer__nav');
  private readonly next = iconButton(ICONS.chevronRight, tr('Next'), () => this.move(1), 'ui-deliv-viewer__nav');
  private items: readonly DeliveryAttachment[] = [];
  private cursor = 0;
  private touch?: Point;
  private presentation?: AbortController;

  constructor(private readonly mayRead: () => boolean) {
    const toolbar = h('div', { class: 'ui-deliv-viewer__bar' });
    const labels = h('div', { class: 'ui-deliv-viewer__label' }, this.name, this.counter);
    toolbar.append(this.previous, labels, this.next, this.external, this.download,
      iconButton(ICONS.close, tr('Close'), () => this.close(), 'ui-icon-btn--sm'));
    this.el = h('dialog', { class: 'ui-deliv-viewer', attrs: { 'aria-label': tr('Attachment') } }, toolbar, this.body);
    this.shell = new PopupShell(this.el, () => this.close());
    this.el.addEventListener('keydown', event => {
      const direction = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
      if (!direction) return;
      event.preventDefault();
      this.move(direction);
    });
    this.el.addEventListener('close', () => {
      if (!this.el.open) this.clearMedia();
    });
    this.body.addEventListener('touchstart', event => {
      const touch = event.touches.length === 1 ? event.touches[0] : undefined;
      this.touch = touch && { x: touch.clientX, y: touch.clientY };
    }, { passive: true });
    this.body.addEventListener('touchcancel', () => { this.touch = undefined; }, { passive: true });
    this.body.addEventListener('touchend', this.swipe, { passive: true });
  }

  show(items: readonly DeliveryAttachment[], index: number): void {
    if (!items.length || !this.mayRead()) return;
    this.items = items;
    this.present(index);
    this.shell.show();
  }

  close(immediate = false): void {
    this.clearMedia();
    this.shell.close(immediate);
    this.items = [];
  }

  private clearMedia(): void {
    this.presentation?.abort();
    this.body.replaceChildren();
    this.body.classList.remove('is-zoomed');
    this.touch = undefined;
  }

  private move(direction: number): void {
    if (this.el.open && this.items.length > 1 && this.mayRead()) this.present(this.cursor + direction);
  }

  private present(position: number): void {
    this.clearMedia();
    const count = this.items.length;
    this.cursor = ((position % count) + count) % count;
    const item = this.items[this.cursor];
    this.name.textContent = item.caption ?? item.name;
    this.counter.textContent = count > 1 ? tr('{0} of {1}', [this.cursor + 1, count]) : '';
    this.previous.hidden = this.next.hidden = count < 2;
    this.external.href = fileUrl(item);
    this.download.hidden = onHost() || item.kind === 'page';
    this.download.href = this.external.href;
    this.download.download = item.name;
    this.presentation = new AbortController();
    this.body.append(this.media(item, this.presentation.signal));
  }

  private media(item: DeliveryAttachment, signal: AbortSignal): HTMLElement {
    const url = fileUrl(item);
    switch (item.kind) {
      case 'image': {
        const image = h('img', { class: 'ui-deliv-viewer__img', attrs: { src: url, alt: item.caption ?? item.name } });
        image.onclick = event => this.zoomImage(image, event);
        this.watchMedia(image, signal);
        return image;
      }
      case 'page':
      case 'pdf': {
        const frame = h('iframe', { class: 'ui-deliv-viewer__frame', attrs: {
          title: item.name, referrerpolicy: 'no-referrer',
          sandbox: item.kind === 'page' ? 'allow-scripts' : undefined,
        } });
        this.watchMedia(frame, signal);
        frame.src = url;
        return frame;
      }
      case 'text': {
        const text = h('pre', { class: 'ui-deliv-viewer__text', text: tr('Loading…') });
        void this.readText(text, url, signal);
        return text;
      }
      case 'video':
        return h('video', { class: 'ui-deliv-viewer__video', attrs: { src: url, controls: true, playsinline: true } });
      default:
        return h('div', { class: 'ui-deliv-viewer__file' }, h('p', { text: item.name }),
          h('a', { class: 'ui-btn', text: tr('Download'), attrs: { href: url, download: item.name } }));
    }
  }

  private watchMedia(node: HTMLImageElement | HTMLIFrameElement, signal: AbortSignal): void {
    node.addEventListener('error', () => {
      if (!this.mayRead()) return;
      this.body.replaceChildren(h('p', { class: 'ui-deliv-viewer__err',
        text: tr("The attachment could not be loaded. Check whether the file is still in place and the host is responding.") }));
    }, { signal });
  }

  private async readText(text: HTMLPreElement, url: string, signal: AbortSignal): Promise<void> {
    let content: string;
    try {
      const response = await fetch(url, { credentials: 'same-origin', signal });
      if (!response.ok) throw new Error(await responseError(response));
      content = (await response.text()).slice(0, maxText);
    } catch (reason) {
      if (signal.aborted) return;
      content = tr("Couldn't open: {0}", [reason instanceof Error ? reason.message : String(reason)]);
    }
    if (!signal.aborted && this.mayRead()) text.textContent = content;
  }

  private zoomImage(image: HTMLImageElement, pointer: MouseEvent): void {
    const bounds = image.getBoundingClientRect();
    const point = [(pointer.clientX - bounds.left) / bounds.width, (pointer.clientY - bounds.top) / bounds.height];
    if (!this.body.classList.toggle('is-zoomed') || !bounds.width || !bounds.height) return;
    this.body.scrollTo({
      left: point[0] * image.offsetWidth - this.body.clientWidth / 2,
      top: point[1] * image.offsetHeight - this.body.clientHeight / 2,
    });
  }

  private readonly swipe = (event: TouchEvent) => {
    const start = this.touch;
    this.touch = undefined;
    const finish = event.changedTouches[0];
    if (!start || !finish || (window.visualViewport?.scale ?? 1) > 1.05 || this.body.classList.contains('is-zoomed')) return;
    const dx = finish.clientX - start.x;
    const dy = finish.clientY - start.y;
    if (Math.abs(dx) > Math.max(60, Math.abs(dy) * 1.5)) this.move(dx < 0 ? 1 : -1);
  };
}
