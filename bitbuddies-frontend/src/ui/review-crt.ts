import type { Rect } from '../art/api';
import { h } from './dom';
import { WALL_PANEL_CLOSE_MS, WALL_PANEL_EASING, WALL_PANEL_OPEN_MS, wallPanelTransform } from './wall-panel-motion';

const clamp = (value: number) => Math.min(1, Math.max(0, value));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => 1 - (1 - t) ** 3;
const range = (p: number, start: number, end: number) => clamp((p - start) / (end - start));
const smooth = (t: number) => t * t * (3 - 2 * t);
const pulse = (p: number, start: number, peak: number, end: number) =>
  smooth(range(p, start, peak)) * (1 - smooth(range(p, peak, end)));

export function createReviewCrt(dialog: HTMLDialogElement, panel: HTMLElement, glass: HTMLElement, picture: HTMLElement) {
  const snow = h('canvas', { class: 'ui-review-snow', attrs: { width: 160, height: 90 } });
  const scanlines = h('div', { class: 'ui-review-scanlines' });
  const tracking = h('div', { class: 'ui-review-tracking' });
  const bloom = h('div', { class: 'ui-review-bloom' });
  const sweep = h('div', { class: 'ui-review-sweep' });
  const signal = h('div', { class: 'ui-review-signal', hidden: true, attrs: { 'aria-hidden': 'true' } },
    snow, scanlines, tracking, bloom, sweep);
  glass.append(signal);
  const ctx = snow.getContext('2d', { alpha: false });
  const pixels = ctx?.createImageData(snow.width, snow.height);
  let noiseFrame = -1;
  let raf = 0;
  let position = 0;
  let expansion: Animation | null = null;

  function paintSnow(progress: number): void {
    const frame = Math.floor(progress * 24);
    if (!ctx || !pixels || frame === noiseFrame) return;
    noiseFrame = frame;
    let noise = Math.imul(frame + 23, 0x9e3779b1);
    for (let y = 0; y < snow.height; y++) {
      const level = Math.cos((y - frame * 4) * .19) * 23 + (y % 3 === 0 ? -31 : 9);
      for (let x = 0; x < snow.width; x++) {
        noise = (Math.imul(noise, 1664525) + 1013904223) | 0;
        const tone = 16 + (noise >>> 24) * .74 + level;
        const i = (y * snow.width + x) * 4;
        pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = tone;
        pixels.data[i + 3] = 255;
      }
    }
    ctx.putImageData(pixels, 0, 0);
  }

  function draw(p: number, off: boolean, from: number): void {
    position = off ? from * (1 - p) : p;
    if (expansion) expansion.currentTime = position * WALL_PANEL_OPEN_MS;
    dialog.style.setProperty('--review-backdrop', String(.6 * position));

    const pictureOpacity = range(position, .36, .85);
    const flash = off ? .54 * pulse(p, .46, .62, .83) : .7 * pulse(p, .15, .235, .34);
    const noise = off ? .82 * pulse(p, .02, .17, .45)
      : .88 * smooth(range(p, .34, .46)) * (1 - smooth(range(p, .65, .9)));
    const line = off ? pulse(p, .34, .52, .82) : smooth(range(p, .05, .18)) * (1 - smooth(range(p, .31, .51)));
    const aperture = off ? Math.max(.007, 1 - smooth(range(p, .32, .62)))
      : Math.max(.007, pulse(p, .13, .235, .34), ease(range(p, .31, .64)));
    const width = off ? Math.max(.012, 1 - smooth(range(p, .48, .82))) : lerp(.1, 1, ease(range(p, .05, .27)));

    signal.hidden = Math.max(noise, flash, line) <= .001;
    signal.style.clipPath = `inset(${(1 - aperture) * 49.7}% 0)`;
    snow.style.opacity = String(noise);
    scanlines.style.opacity = String(noise);
    tracking.style.opacity = String(noise);
    tracking.style.transform = `translateY(${lerp(-95, 550, range(p, .22, .89))}%)`;
    bloom.style.opacity = String(flash);
    bloom.style.transform = `scaleX(${Math.max(.06, width)})`;
    sweep.style.opacity = String(line);
    sweep.style.transform = `scaleX(${width})`;
    if (noise > .025) paintSnow(p);
    picture.style.clipPath = `inset(${(1 - aperture) * 50}% 0)`;
    picture.style.opacity = String(pictureOpacity);
  }

  function stop(): void {
    cancelAnimationFrame(raf);
    signal.hidden = true;
    expansion?.cancel();
    expansion = null;
    picture.style.removeProperty('clip-path');
    picture.style.removeProperty('opacity');
    dialog.style.removeProperty('--review-backdrop');
  }

  function play(source: Rect, off: boolean, done: () => void): void {
    const from = position;
    stop();
    const origin = wallPanelTransform(source, panel.getBoundingClientRect());
    expansion = panel.animate([{ transform: origin }, { transform: 'none' }], {
      duration: WALL_PANEL_OPEN_MS, easing: WALL_PANEL_EASING, fill: 'both',
    });
    expansion.pause();
    const duration = off ? WALL_PANEL_CLOSE_MS : WALL_PANEL_OPEN_MS;
    const start = performance.now();
    let displayed = 0;
    const tick = (now: number) => {
      let progress = clamp((now - start) / duration);
      // Give each signal a frame if the browser skipped its brightest stretch.
      if (!off && displayed < .2 && progress > .28) progress = .235;
      else if (!off && displayed < .42 && progress > .68) progress = .52;
      else if (off && displayed < .46 && progress > .69) progress = .55;
      if (progress === 1) {
        position = off ? 0 : 1;
        stop();
        done();
        return;
      }
      draw(progress, off, from);
      displayed = progress;
      raf = requestAnimationFrame(tick);
    };
    draw(0, off, from);
    raf = requestAnimationFrame(tick);
  }

  return { play };
}
