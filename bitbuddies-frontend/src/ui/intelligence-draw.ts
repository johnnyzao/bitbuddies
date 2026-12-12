import type { IntelligenceCharacter as Character } from '../../../shared/intelligence';
import { tr } from '../../../shared/i18n';
import { h, setText } from './dom';
import { drawStar, paintWindow, skyline, type ReelFrame } from './intelligence-draw-art';
import './intelligence-draw.css';

const stops = [780, 1050, 1320, 1590, 2480];
const unit = (x: number) => Math.min(1, Math.max(0, x));
type Track = { frames: Character[]; stop: number; begin: number };

/** Close from both ends, keeping the centre (or the closest free place) for last. */
export function stopTimes(held: boolean[]): number[] {
  const order = held
    .map((_, i) => i)
    .filter((i) => !held[i])
    .sort((a, b) => Math.abs(held.length - 1 - 2 * b) - Math.abs(held.length - 1 - 2 * a));
  return held.map((_, i) => {
    const rank = order.indexOf(i);
    if (rank < 0) return 0;
    return rank === order.length - 1 && rank > 0 ? stops[4] : stops[rank];
  });
}
function frameAt({ begin, stop, frames }: Track, t: number): ReelFrame {
  const result = { pos: 0, energy: 0, wait: 0, strike: 0, elapsed: t, held: !stop, dim: false };
  if (!stop) return result;
  const u = unit((t - begin) / (stop - begin)),
    dt = t - stop,
    n = frames.length - 1;
  const last = stop === stops[4];
  // Integrate an acceleration ramp, a constant-speed strip and a longer final brake.
  const a = 0.15,
    d = last ? 0.49 : 0.25;
  const distance = u < a ? (u * u) / (2 * a) : u < 1 - d ? u - a / 2 : 1 - (a + d) / 2 - (1 - u) ** 2 / (2 * d);
  result.energy = Math.min(1, u / a, (1 - u) / d);
  result.pos = (n * distance) / (1 - (a + d) / 2);
  if (t < begin) result.pos = -0.065 * Math.sin((t / begin) * Math.PI);
  if (dt >= 0) result.pos = n + 0.067 * Math.sin(dt / 25) * Math.exp(-dt / 54);
  if (last && dt < 0 && dt > -820) result.wait = Math.sin(u * 48) * 0.22 + 0.48;
  if (dt >= 0) result.strike = 1 - unit(dt / 300);
  result.dim = !last && t > 1650 && t < 2380;
  return result;
}
const bolt = () => h('i', { class: 'ic-bolt' });
const lights = () => h('span', { class: 'ic-lights' }, ...Array.from({ length: 12 }, () => h('i')));
const grill = () => h('i', { class: 'ic-grill' });

export class IntelligenceDraw {
  private readonly bay = h('div', { class: 'ic-bay' });
  private readonly star = h('canvas', { attrs: { width: 38, height: 32, 'aria-hidden': 'true' } });
  readonly button = h(
    'button',
    { class: 'ic-lever', type: 'button' },
    this.star,
    h('span', { text: tr('Draw team') }),
    h('span', { class: 'ic-arrows' }, h('i'), h('i'), h('i')),
  );
  readonly el = h(
    'div',
    { class: 'ic-machine' },
    h('div', { class: 'ic-marquee' }, bolt(), lights(), h('strong', { text: tr('Form a team') }), lights(), bolt()),
    this.bay,
    h('div', { class: 'ic-deck' }, bolt(), grill(), h('div', { class: 'ic-socket' }, this.button), grill(), bolt()),
  );
  private readonly lamps = this.el.querySelectorAll('.ic-lights i');
  private readonly arrows = this.el.querySelectorAll<HTMLElement>('.ic-arrows i');
  private readonly observer = new ResizeObserver(() => this.fit());
  private windows: { el: HTMLButtonElement; canvas: HTMLCanvasElement; name: HTMLElement; track: Track }[] = [];
  private background?: HTMLCanvasElement;
  private time = 0;
  private end = 0;
  private frame = 0;
  private previous: Character[] = [];
  playSound?: (last: boolean) => void;

  constructor(
    roll: () => void,
    private readonly hold: (i: number) => void,
  ) {
    this.button.addEventListener('click', roll);
  }
  clear(): void {
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    this.windows = [];
    this.previous = [];
    this.background = undefined;
    this.bay.replaceChildren();
  }
  spin(target: Character[], held: boolean[], cast: Character[], done: () => void): void {
    const times = stopTimes(held);
    const random = () => cast[Math.floor(Math.random() * cast.length)];
    this.time = 0;
    this.end = Math.max(...times) + 310;
    this.windows = target.map((person, i) => {
      const stop = times[i],
        begin = 145 + 18 * stops.indexOf(stop);
      const frames = stop ? [this.previous[i] ?? random()] : [];
      const length = stop ? Math.round((stop - begin) / 93) + 2 : 0;
      for (let j = 1; j < length; j++) {
        const next = random();
        frames.push(next.seed === frames.at(-1)?.seed ? random() : next);
      }
      frames.push(person);
      const canvas = h('canvas', { attrs: { 'aria-hidden': 'true' } });
      const name = h('span');
      const el = h(
        'button',
        { type: 'button', class: 'ic-slot', on: { click: () => this.hold(i) } },
        canvas,
        h('span', { class: 'ic-glass' }),
        h('span', { class: 'ic-name' }, h('i'), name),
      );
      el.disabled = true;
      return { el, canvas, name, track: { frames, stop, begin } };
    });
    this.previous = target;
    this.bay.style.gridTemplateColumns = 'repeat(' + target.length + ', minmax(0,1fr))';
    this.bay.replaceChildren(...this.windows.map((w) => w.el));
    this.observer.observe(this.bay);
    this.fit();
    const start = performance.now();
    const tick = (now: number) => {
      const previous = this.time;
      this.time = Math.min(this.end, Math.max(0, now - start));
      if (times.some((stop) => previous < stop && this.time >= stop) && this.el.getClientRects().length && !document.hidden)
        this.playSound?.(this.time >= this.end - 310);
      this.paint();
      if (this.time < this.end) this.frame = requestAnimationFrame(tick);
      else {
        for (const w of this.windows) w.el.disabled = false;
        done();
      }
    };
    this.frame = requestAnimationFrame(tick);
  }
  mark(i: number, held: boolean): void {
    const w = this.windows[i],
      name = this.previous[i].name;
    w.el.setAttribute('aria-pressed', String(held));
    w.el.title = held ? tr('Release {0}', [name]) : tr('Keep {0} for the next draw', [name]);
    w.el.setAttribute('aria-label', w.el.title);
    if (this.time >= this.end) this.paint();
  }
  private fit(): void {
    const width = this.windows[0]?.el.clientWidth;
    if (!width) return;
    const scale = width >= 145 ? 2 : width >= 94 ? 1.5 : 1;
    const w = Math.round(width / scale),
      h = Math.round((width >= 145 ? 193 : width >= 94 ? 157 : 124) / scale);
    for (const { canvas } of this.windows) {
      canvas.width = w;
      canvas.height = h;
    }
    this.background = skyline(w, h, this.windows.length);
    this.paint();
  }
  private paint(): void {
    const t = this.time,
      active = t < this.end;
    const context = this.star.getContext('2d');
    if (context) drawStar(context, active ? t / 400 : 0);
    const n = t / 120;
    const push =
      t > 380 ? 0 : n < 1 ? Math.sin((n * Math.PI) / 2) : Math.cos((n - 1) * 2.65) * Math.exp(-(n - 1) * 2.9);
    this.button.style.transform = 'translateY(' + Math.max(0, push * 4) + 'px)';
    this.lamps.forEach((lamp, i) =>
      lamp.classList.toggle('on', active ? (i + Math.floor(t / 48)) % 4 < 2 || t > this.end - 310 : i % 3 === 1),
    );
    this.arrows.forEach(
      (arrow, i) =>
        (arrow.style.opacity = String(active ? (Math.floor(t / 70) % 3 === i ? 1 : 0.36) : 0.38 + i * 0.29)),
    );
    this.windows.forEach(({ el, canvas, name, track }, i) => {
      const ctx = canvas.getContext('2d');
      const state = frameAt(track, t);
      if (!active) state.held = el.getAttribute('aria-pressed') === 'true';
      if (ctx && this.background) paintWindow(ctx, this.background, i, track.frames, state);
      setText(name, t < track.stop ? '···' : this.previous[i].name);
    });
  }
}
