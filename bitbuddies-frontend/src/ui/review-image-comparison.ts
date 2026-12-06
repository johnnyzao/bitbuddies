import { tr } from '../../../shared/i18n';
import { h, setHidden, setText } from './dom';
import { formatInt } from './format';

const MAX_DIFF_PIXELS = 4_000_000;
type Mode = 'side' | 'wipe' | 'diff';

export function highlightPixelChanges(before: Uint8ClampedArray, after: Uint8ClampedArray): number {
  if (before.length !== after.length || before.length % 4) return 0;
  let changed = 0;
  for (let i = 0; i < after.length; i += 4) {
    const alphaChanged = before[i + 3] !== after[i + 3];
    const colorsChanged = after[i + 3] !== 0 && (before[i] !== after[i] || before[i + 1] !== after[i + 1] || before[i + 2] !== after[i + 2]);
    if (alphaChanged || colorsChanged) {
      changed++;
      after[i] = 255; after[i + 1] = 227; after[i + 2] = 149; after[i + 3] = 255;
    } else for (let c = 0; c < 3; c++) after[i + c] *= .4;
  }
  return changed;
}

export function mountImageComparison(side: HTMLElement, urls: [string, string]): HTMLElement {
  const before = h('img', { attrs: { alt: tr('Before') } });
  const after = h('img', { attrs: { alt: tr('After') } });
  const canvas = h('canvas', { role: 'img', attrs: { 'aria-label': tr('Changed pixels') } });
  const stage = h('div', { class: 'ui-review-compare__stage', hidden: true }, before, after, canvas);
  const divider = h('input', { type: 'range', attrs: { min: '0', max: '100', value: '50', 'aria-label': tr('Before and after divider') } });
  const slide = h('label', { class: 'ui-review-compare__slider', hidden: true }, tr('Before'), divider, tr('After'));
  const info = h('p', { class: 'ui-review-compare__info', role: 'status' });
  const screen = h('div', { class: 'ui-review-compare__screen' }, side, stage);
  const modes: Mode[] = ['side', 'wipe', 'diff'];
  const labels = [tr('Side by side'), tr('Overlay'), tr('Changed pixels')];
  const buttons = modes.map((mode, index) => h('button', { type: 'button', text: labels[index],
    attrs: { disabled: mode !== 'side', 'aria-pressed': String(mode === 'side') }, on: { click: () => show(mode) } }));
  const controls = h('div', { class: 'ui-review-compare__controls' }, h('div', { class: 'ui-review-actions' }, ...buttons), slide, info);
  const el = h('div', { class: 'ui-review-compare' }, screen, controls);
  let diffSummary = '';
  let notice = '';
  let viewport: ResizeObserver | undefined;

  function resize(): void {
    const { naturalWidth: width, naturalHeight: height } = before;
    if (!width || !height) return;
    const fit = Math.min(screen.clientWidth / width, screen.clientHeight / height);
    const factor = width <= 128 && height <= 128 && fit >= 1 ? Math.floor(fit) : fit;
    stage.style.width = `${width * factor}px`;
    stage.style.height = `${height * factor}px`;
  }

  function show(mode: Mode): void {
    if (buttons[modes.indexOf(mode)].disabled) return;
    if (mode === 'diff' && !diffSummary) {
      try {
        const { naturalWidth: width, naturalHeight: height } = before;
        canvas.width = width; canvas.height = height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) throw new Error('Canvas unavailable');
        ctx.drawImage(before, 0, 0);
        const left = ctx.getImageData(0, 0, width, height);
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(after, 0, 0);
        const right = ctx.getImageData(0, 0, width, height);
        const changed = highlightPixelChanges(left.data, right.data);
        ctx.putImageData(right, 0, 0);
        diffSummary = tr('{0} of {1} pixels changed.', [formatInt(changed), formatInt(width * height)]);
      } catch {
        buttons[2].disabled = true;
        buttons[0].focus();
        notice = tr('Pixel comparison is unavailable for these images.');
        mode = 'side';
      }
    }
    buttons.forEach((button, index) => button.setAttribute('aria-pressed', String(modes[index] === mode)));
    setHidden(side, mode !== 'side'); setHidden(stage, mode === 'side');
    setHidden(slide, mode !== 'wipe'); setHidden(canvas, mode !== 'diff');
    setHidden(before, mode !== 'wipe'); setHidden(after, mode !== 'wipe');
    setText(info, mode === 'diff' ? diffSummary : notice);
    resize();
  }

  divider.addEventListener('input', () => stage.style.setProperty('--review-wipe', `${100 - Number(divider.value)}%`));
  function move(event: PointerEvent): void {
    const bounds = stage.getBoundingClientRect();
    divider.value = String(Math.round(100 - (event.clientX - bounds.left) / bounds.width * 100));
    divider.dispatchEvent(new Event('input'));
  }
  stage.addEventListener('pointerdown', event => { if (!slide.hidden) { stage.setPointerCapture(event.pointerId); move(event); } });
  stage.addEventListener('pointermove', event => { if (!slide.hidden && stage.hasPointerCapture(event.pointerId)) move(event); });
  const read = (image: HTMLImageElement, url: string) => {
    image.src = url;
    return image.decode();
  };
  void Promise.all([read(before, urls[0]), read(after, urls[1])]).then(() => {
    if (!el.isConnected) return;
    const { naturalWidth: width, naturalHeight: height } = before;
    if (!width || !height || width !== after.naturalWidth || height !== after.naturalHeight) {
      notice = tr('Overlay and pixel comparison require images of the same size.');
    } else {
      buttons[1].disabled = false;
      buttons[2].disabled = width * height > MAX_DIFF_PIXELS;
      if (buttons[2].disabled) notice = tr('These images are too large for pixel comparison.');
      viewport = new ResizeObserver(() => { if (screen.isConnected) resize(); else viewport?.disconnect(); });
      viewport.observe(screen);
    }
    setText(info, notice);
  }).catch(() => { if (el.isConnected) setText(info, tr('Could not load the comparison images.')); });
  return el;
}
