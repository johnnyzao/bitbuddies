import { tr } from '../../../shared/i18n';
import type { DeliveryAttachment, DeliveryInfo, PreviewInfo } from '../../../shared/types';
import type { Rect } from '../art/api';
import { access, onAccessChange, ownerAccess } from '../net/access';
import type { OfficeStore } from '../net/store';
import type { ReviewScreenWorld } from '../world';
import { ChoiceMenu, type ChoiceOption } from './component-motion';
import { DELIVERIES_URL, fileUrl, parseDeliveries } from './deliveries';
import { h } from './dom';
import { mountOfficeSurface } from './office-surface-launch';
import { safeLocalStorage } from './prefs';
import { createReviewCrt } from './review-crt';
import { mountImageComparison } from './review-image-comparison';
import { reviewPreviewKey, reviewPreviewLabel, reviewWebPreview } from './review-web-preview';
import './review-room.css';

const REVIEW_KEY = 'bitbuddies:reviewed-deliveries';
const REFRESH_MS = 60_000;
const PREVIEW_REFRESH_MS = 5_000;

function isVisual(attachment: DeliveryAttachment): boolean {
  return attachment.kind === 'image' || attachment.kind === 'page';
}

function comparisonImages(attachments: DeliveryAttachment[]): DeliveryAttachment[] {
  const images = attachments.filter(attachment => attachment.kind === 'image');
  if (images.length < 2) return [];
  const before: DeliveryAttachment[] = [];
  const after: DeliveryAttachment[] = [];
  for (const image of images) {
    const words = `${image.name} ${image.caption ?? ''}`.toLowerCase().split(/[^\p{L}\p{N}]+/u);
    const hasBefore = words.some(word => ['antes', 'before', 'avant'].includes(word));
    const hasAfter = words.some(word => ['depois', 'after', 'después', 'après'].includes(word));
    if (hasBefore && !hasAfter) before.push(image);
    if (hasAfter && !hasBefore) after.push(image);
  }
  if (before.length === 1 && after.length === 1) return [before[0], after[0]];
  return images.length === 2 ? images : [];
}

function preview(attachment: DeliveryAttachment, url = fileUrl(attachment)): HTMLElement {
  const caption = attachment.caption ?? attachment.name;
  const screen = h('div', { class: 'ui-review-media' });
  if (attachment.kind === 'page') {
    screen.append(h('iframe', {
      class: 'ui-review-frame', title: caption,
      attrs: { sandbox: 'allow-scripts', referrerpolicy: 'no-referrer', src: url },
    }));
    return screen;
  }
  const image = h('img', { attrs: { src: url, alt: caption, decoding: 'async' } });
  image.addEventListener('load', () => {
    if (Math.max(image.naturalWidth, image.naturalHeight) <= 128) image.style.imageRendering = 'pixelated';
  }, { once: true });
  image.addEventListener('error', () => {
    screen.replaceChildren(h('p', { role: 'status', text: tr("Image unavailable") }));
  }, { once: true });
  screen.append(image);
  return screen;
}

export function mountReviewRoom(root: HTMLElement, world: ReviewScreenWorld, store: OfficeStore, showDelivery: (delivery: DeliveryInfo) => void): (source: HTMLElement) => void {
  const storage = store.mock ? null : safeLocalStorage();
  const reviewed = new Set<string>();
  try {
    const saved: unknown = JSON.parse(storage?.getItem(REVIEW_KEY) ?? '[]');
    if (Array.isArray(saved)) for (const id of saved) if (typeof id === 'string') reviewed.add(id);
  } catch { /* The review is available without storage. */ }

  const label = tr("Open the review room screen");
  const launch = h('button', { type: 'button', class: 'ui-meeting-launch ui-review-launch', title: label, hidden: true,
    attrs: { 'aria-label': label, 'aria-haspopup': 'dialog', 'aria-controls': 'review-room' } });
  const title = h('h2', { text: tr("Review room"), attrs: { id: 'review-room-title' } });
  const close = h('button', { type: 'button', text: tr("Back to the room"), attrs: { autofocus: true } });
  const choices = new ChoiceMenu('review-delivery', tr("Delivery"), [], () => renderDelivery());
  const picker = h('div', { class: 'ui-review-picker', hidden: true }, h('span', { text: tr("Delivery") }), choices.el);
  const message = h('div', { class: 'ui-review-message', role: 'status' });
  const content = h('div', { class: 'ui-review-content' });
  const picture = h('div', { class: 'ui-review-picture' }, h('header', {}, title, picker, close), message, content);
  const glass = h('div', { class: 'ui-review-glass' }, picture);
  const panel = h('div', { class: 'ui-review-panel' }, glass);
  const dialog = h('dialog', { class: 'ui-review-dialog', attrs: { id: 'review-room', 'aria-labelledby': title.id } }, panel);
  mountOfficeSurface(root, launch);
  root.ownerDocument.body.append(dialog);
  const crt = createReviewCrt(dialog, panel, glass, picture);

  let position: Rect | null = null;
  const demoImages = new Map([['00000001', import.meta.env.BASE_URL + 'assets/demo/review-before.svg'], ['00000002', import.meta.env.BASE_URL + 'assets/demo/review-after.svg']]);
  const attachmentUrl = (attachment: DeliveryAttachment) => (store.mock ? demoImages.get(attachment.id) : undefined) ?? fileUrl(attachment);
  let deliveries: DeliveryInfo[] = store.mock ? [{
    id: 'demo-review-screen', account: '', sessionId: '', request: '', text: '', startedAt: 0, finishedAt: 0, tools: 0, edited: 0,
    headline: tr('Review room sample'), attachments: [
      { id: '00000001', name: 'before.svg', kind: 'image', caption: tr('Before') },
      { id: '00000002', name: 'after.svg', kind: 'image', caption: tr('After') },
    ],
  }] : [];
  let status: 'idle' | 'loading' | 'loaded' | 'error' = store.mock ? 'loaded' : 'idle';
  let request: AbortController | null = null;
  let displayed = '';
  let webPreviews: PreviewInfo[] = [];
  let webRequest: AbortController | undefined;
  let webTimer: ReturnType<typeof setTimeout> | undefined;
  let attachmentMenu: ChoiceMenu | undefined;
  let origin: Rect | null = null;
  let closing = false;
  const available = () => !store.mock && !store.replaying && access().terminal && !!store.liveSnapshot?.meta.terminal;
  const selected = () => deliveries.find(delivery => delivery.id === choices.value);

  const updatePending = () => world.setDeliveries(deliveries.filter(delivery => !reviewed.has(delivery.id)).map(delivery => ({
    id: delivery.id,
    agentId: delivery.agentId,
    images: delivery.attachments.filter(isVisual).slice(0, 2).map(attachment => attachment.kind === 'image' ? attachmentUrl(attachment) : null),
  })));

  const describeChoice = (delivery: DeliveryInfo) =>
    [reviewed.has(delivery.id) ? tr("Reviewed") : null, delivery.agentName, delivery.headline].filter(Boolean).join(' · ');
  const reviewOptions = (): ChoiceOption[] => [
    ...deliveries.map(delivery => ({ value: delivery.id, label: describeChoice(delivery) })),
    ...webPreviews.map(item => ({ value: reviewPreviewKey(item.id), label: reviewPreviewLabel(item) })),
  ];

  const stopWebRefresh = () => {
    clearTimeout(webTimer);
    webRequest?.abort();
    webRequest = undefined;
  };

  const finishOpening = () => {
    picture.inert = false;
    close.focus({ preventScroll: true });
  };

  const finishLeaving = (after?: () => void) => {
    choices.close(false, true);
    attachmentMenu?.close(false, true);
    attachmentMenu = undefined;
    origin = null;
    closing = false;
    dialog.close();
    stopWebRefresh();
    content.replaceChildren();
    launch.hidden = !position;
    if (after) after();
    else if (!launch.hidden) launch.focus({ preventScroll: true });
  };

  const leave = (after?: () => void) => {
    if (!dialog.open || closing || !origin) return;
    choices.close(false, true);
    attachmentMenu?.close(false, true);
    closing = true;
    picture.inert = true;
    crt.play(origin, true, () => finishLeaving(after));
  };

  const renderDelivery = () => {
    const delivery = selected();
    const web = webPreviews.find(item => reviewPreviewKey(item.id) === choices.value);
    const signature = JSON.stringify(delivery ?? web);
    if (content.firstChild && displayed === signature) return;
    displayed = signature ?? '';
    attachmentMenu?.close(false, true);
    attachmentMenu = undefined;
    content.replaceChildren();
    if (web) {
      content.append(...reviewWebPreview(web));
      return;
    }
    if (!delivery) return;
    const attachments = delivery.attachments.filter(isVisual);
    const first = attachments.find(attachment => attachment.kind === 'page') ?? attachments[0];
    if (!first) return;
    const mark = h('button', { type: 'button' });
    const updateMark = () => {
      const done = reviewed.has(delivery.id);
      mark.textContent = done ? tr("Mark as pending again") : tr("Mark as reviewed");
      choices.setOptions(reviewOptions(), delivery.id);
    };
    updateMark();
    mark.addEventListener('click', () => {
      if (!reviewed.delete(delivery.id)) reviewed.add(delivery.id);
      try { storage?.setItem(REVIEW_KEY, JSON.stringify([...reviewed].slice(-500))); } catch { /* The session keeps the state. */ }
      updateMark();
      updatePending();
    });
    const details = h('button', { type: 'button', hidden: store.mock, text: tr("View full delivery"), on: { click: () => {
      leave(() => showDelivery(delivery));
    } } });
    const media = h('div', { class: 'ui-review-viewport' });
    const external = h('a', {
      text: tr("Open in new tab"),
      attrs: { target: '_blank', rel: 'noopener' },
    });
    const pair = comparisonImages(attachments);
    const pairCaption = (attachment: DeliveryAttachment) =>
      attachment.caption && attachment.caption !== attachment.name ? `${attachment.caption} · ${attachment.name}` : attachment.name;
    const attachmentOptions: ChoiceOption[] = attachments.map(attachment => ({
      value: attachment.id,
      label: attachment.caption ?? attachment.name,
    }));
    if (pair.length) {
      attachmentOptions.unshift({
        value: 'comparison',
        label: pair.map(pairCaption).join(' ↔ '),
      });
    }
    const attachmentChoice = new ChoiceMenu(
      'review-attachment',
      tr("Attachment"),
      attachmentOptions,
      () => show(),
      { placement: 'up' },
    );
    attachmentChoice.setValue(first.kind !== 'page' && pair.length ? 'comparison' : first.id);
    attachmentMenu = attachmentChoice;
    const attachmentPicker = h('div', { class: 'ui-review-picker', hidden: attachmentOptions.length < 2 },
      h('span', { text: tr("Attachment") }), attachmentChoice.el);
    const show = () => {
      external.hidden = attachmentChoice.value === 'comparison';
      if (external.hidden) {
        const side = h('div', { class: 'ui-review-comparison' }, ...pair.map(attachment =>
          h('figure', {}, preview(attachment, attachmentUrl(attachment)), h('figcaption', {}, h('a', {
            text: pairCaption(attachment), title: tr("Open in new tab"),
            attrs: { href: attachmentUrl(attachment), target: '_blank', rel: 'noopener' },
          })))));
        media.replaceChildren(mountImageComparison(side, [attachmentUrl(pair[0]), attachmentUrl(pair[1])]));
        return;
      }
      const attachment = attachments.find(item => item.id === attachmentChoice.value) ?? first;
      media.replaceChildren(preview(attachment, attachmentUrl(attachment)));
      external.href = attachmentUrl(attachment);
    };
    show();
    content.append(media, h('footer', {}, attachmentPicker, external, h('div', { class: 'ui-review-actions' }, mark, details)));
  };

  const render = (preferredDelivery?: string | null) => {
    updatePending();
    if (!dialog.open) return;
    const options = reviewOptions();
    picker.hidden = !options.length;
    message.hidden = options.length > 0;
    if (!options.length) {
      message.textContent = status === 'error' ? tr("Could not load deliveries.")
        : status === 'loading' ? tr("Loading delivery records…")
        : tr("Agent screenshots and previews appear here when included in a delivery.");
    }
    const previous = preferredDelivery && options.some(item => item.value === preferredDelivery)
      ? preferredDelivery : choices.value;
    choices.setOptions(options, options.some(item => item.value === previous) ? previous : undefined);
    renderDelivery();
  };

  const refreshWeb = async () => {
    if (webRequest || !dialog.open || !available() || !ownerAccess()) return;
    const current = new AbortController();
    webRequest = current;
    try {
      const response = await fetch('/api/previews', { cache: 'no-store', credentials: 'same-origin',
        signal: AbortSignal.any([current.signal, AbortSignal.timeout(10_000)]) });
      if (current.signal.aborted) return;
      const body = response.ok ? await response.json() as { previews: PreviewInfo[] } : undefined;
      if (current.signal.aborted) return;
      const next = body?.previews ?? [];
      if (JSON.stringify(webPreviews) !== JSON.stringify(next)) {
        webPreviews = next;
        render();
      }
    } catch {
      // Keep the last known selection through a transient connection failure.
    } finally {
      if (webRequest === current) {
        webRequest = undefined;
        webTimer = setTimeout(() => { if (!document.hidden) void refreshWeb(); else watchWhenVisible(); }, PREVIEW_REFRESH_MS);
      }
    }
  };

  const watchWhenVisible = () => {
    if (dialog.open && available() && ownerAccess()) {
      if (!document.hidden) void refreshWeb();
      else webTimer = setTimeout(watchWhenVisible, PREVIEW_REFRESH_MS);
    }
  };

  const refresh = async () => {
    if (request || !available()) return;
    const current = new AbortController();
    request = current;
    if (status !== 'loaded') {
      status = 'loading';
      render();
    }
    try {
      const response = await fetch(DELIVERIES_URL, { credentials: 'same-origin', cache: 'no-store', signal: current.signal });
      if (!response.ok) throw new Error(String(response.status));
      const next = parseDeliveries(await response.json()).filter(delivery => delivery.attachments.some(isVisual));
      if (request !== current) return;
      const changed = status !== 'loaded' || JSON.stringify(deliveries) !== JSON.stringify(next);
      status = 'loaded';
      deliveries = next;
      if (changed) render();
    } catch {
      if (request !== current) return;
      status = 'error';
      deliveries = [];
      render();
    } finally {
      if (request === current) request = null;
    }
  };

  const syncAccess = () => {
    if (!available() || !ownerAccess()) {
      stopWebRefresh();
      if (webPreviews.length) {
        webPreviews = [];
        render();
      }
    }
    if (available()) {
      if (status === 'idle') void refresh();
      return;
    }
    if (status === 'idle') return;
    request?.abort();
    request = null;
    status = 'idle';
    deliveries = [];
    render();
  };

  close.addEventListener('click', () => leave());
  dialog.addEventListener('click', event => { if (event.target === dialog) leave(); });
  dialog.addEventListener('cancel', event => { event.preventDefault(); leave(); });
  dialog.addEventListener('keydown', event => event.stopPropagation());
  const open = (from: Rect) => {
    if (dialog.open) return;
    origin = from;
    picture.inert = true;
    dialog.showModal();
    launch.hidden = true;
    render(world.activeDelivery());
    crt.play(origin, false, finishOpening);
    void refresh();
    void refreshWeb();
  };
  launch.addEventListener('click', () => { if (position) open(position); });
  world.onPosition(next => {
    if (position && next && position.x === next.x && position.y === next.y && position.w === next.w && position.h === next.h) return;
    if (!position && !next) return;
    position = next;
    launch.hidden = !next || dialog.open;
    if (!next) return;
    launch.style.left = `${next.x + next.w / 2}px`;
    launch.style.top = `${next.y + next.h / 2}px`;
    launch.style.width = `${next.w}px`;
    launch.style.height = `${next.h}px`;
    launch.style.setProperty('--meeting-asset-w', `${next.w}px`);
    launch.style.setProperty('--meeting-asset-h', `${next.h}px`);
  });
  if (!store.mock) {
    store.on('snapshot', syncAccess);
    onAccessChange(syncAccess);
    setInterval(() => { if (!document.hidden) void refresh(); }, REFRESH_MS);
  }
  return source => {
    if (!store.mock && !available()) return;
    const { x, y, width: w, height: h } = source.getBoundingClientRect();
    open({ x, y, w, h });
  };
}
