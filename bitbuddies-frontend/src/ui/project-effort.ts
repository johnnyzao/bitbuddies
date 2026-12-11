import { tr } from '../../../shared/i18n';
import { h, setHidden, setText } from './dom';
import { effortEffects } from './project-effort-effects';
import './project-effort.css';

const ids = ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'] as const;
export type CodexEffort = typeof ids[number];
export interface EffortCatalog { model: string; levels: CodexEffort[]; default: CodexEffort | null }

const detail = {
  low:    { label: () => tr("Fast"),       codex: () => tr("Low"),        note: () => tr("Quick replies"),            effect: () => tr("Neutral"), effectId: null,      icon: 'neutral', color: [59, 77, 88],     attack: .088, release: .15, tail: 0, kick: 0 },
  medium: { label: () => tr("Balanced"),   codex: () => tr("Medium"),     note: () => tr("For everyday work"),       effect: () => tr("Flames"),  effectId: 'flame',   icon: 'flame',   color: [104, 126, 170], attack: .088, release: .228, tail: .47, kick: .75 },
  high:   { label: () => tr("Deep"),       codex: () => tr("High"),       note: () => tr("More room to think"),      effect: () => tr("Crystal"), effectId: 'crystal', icon: 'crystal', color: [111, 171, 178], attack: .1, release: .151, tail: .2, kick: .92 },
  xhigh:  { label: () => tr("Extra High"), codex: () => tr("Extra High"), note: () => tr("For complex problems"),    effect: () => tr("Plasma"),  effectId: 'plasma',  icon: 'plasma',  color: [139, 198, 205], attack: .056, release: .107, tail: .24, kick: 1 },
  max:    { label: () => tr("Max"),        codex: () => tr("Max"),        note: () => tr("In-depth reasoning"),     effect: () => tr("Orbit"),   effectId: 'orbit',   icon: 'orbit',   color: [169, 233, 233], attack: .088, release: .164, tail: .17, kick: .86 },
  ultra:  { label: () => tr("Ultra"),      codex: () => tr("Ultra"),      note: () => tr("For the toughest requests"), effect: () => tr("Bits"), effectId: 'bits',    icon: 'bits',    color: [208, 243, 244], attack: .07, release: .167, tail: .22, kick: 1 },
} as const;

export function effortLabel(level: string): string {
  if (level in detail && Object.hasOwn(detail, level)) return detail[level as CodexEffort].codex();
  return level;
}

function visual(level: string) {
  return Object.hasOwn(detail, level) ? detail[level as CodexEffort] : detail.low;
}

const clamp = (x: number, min = 0, max = 1) => Math.min(max, Math.max(min, x));
const smooth = (x: number) => x * x * (3 - 2 * x);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const approach = (a: number, b: number, dt: number, tau: number) => mix(a, b, 1 - Math.exp(-dt / tau));

export class ChatEffort {
  private readonly detents = h('div', { class: 'effort-detents', attrs: { 'aria-hidden': 'true' } });
  private readonly slider = h('div', { class: 'effort-slider', role: 'slider', tabIndex: 0, attrs: {
    'aria-label': tr("Reasoning level"), 'aria-valuemin': 0,
  } }, h('div', { class: 'effort-track', attrs: { 'aria-hidden': 'true' } }, h('div', { class: 'effort-fill' }), this.detents),
  h('i', { class: 'effort-thumb', attrs: { 'aria-hidden': 'true' } }));
  private readonly canvas = h('canvas', { class: 'effort-canvas', attrs: { 'aria-hidden': 'true' } });
  private readonly ctx = this.canvas.getContext('2d');
  private readonly labels = h('div', { class: 'effort-labels' });
  private readonly name = h('strong');
  private readonly effect = h('span');
  private readonly restore = h('button', { type: 'button', class: 'effort-restore' });
  readonly el = h('section', { class: 'chat-effort', hidden: true },
    h('h3', { class: 'effort-head', text: tr('Effort') }),
    h('div', { class: 'effort-stage' }, this.slider, this.canvas), this.labels,
    h('div', { class: 'effort-summary' },
      h('div', { attrs: { 'aria-live': 'polite', 'aria-atomic': 'true' } }, this.name, this.effect), this.restore));

  private levels: string[] = [];
  private fallback?: string;
  private inherited = '';
  private override?: string;
  private readout = -1;
  private labelsByIndex: HTMLButtonElement[] = [];
  private drag: { id: number; offset: number; initial: number; moved: boolean } | null = null;
  private position = 0;
  private target = 0;
  private velocity = 0;
  private follower: number | undefined;
  private clock = 0;
  private lastTick = 0;
  private frame = 0;
  private width = 0;
  private height = 0;
  private trackWidth = 0;
  private xBase = 0;
  private y = 0;
  private readonly inset = 42;
  private layers: { id: string; index: number; strength: number; weight: number; pulse: number; latched: boolean }[] = [];

  constructor(private readonly choose: (value: string | undefined) => void, signal?: AbortSignal) {
    this.restore.addEventListener('click', () => {
      this.setSelection(this.defaultIndex(), false);
      this.slider.focus({ preventScroll: true });
    });
    this.slider.addEventListener('keydown', event => this.onKey(event));
    this.slider.addEventListener('pointerdown', event => this.onDown(event));
    this.slider.addEventListener('pointermove', event => {
      if (this.drag?.id !== event.pointerId) return;
      if (Math.abs(event.clientX - this.drag.initial) > 2) this.drag.moved = true;
      if (this.drag.moved) this.move(event);
    });
    this.slider.addEventListener('pointerup', event => this.release(event, false));
    this.slider.addEventListener('pointercancel', event => this.release(event, true));
    this.slider.addEventListener('lostpointercapture', event => this.release(event, true));
    const observer = new ResizeObserver(() => this.measure());
    observer.observe(this.slider);
    signal?.addEventListener('abort', () => { observer.disconnect(); this.sleep(); }, { once: true });
  }

  sync(levels: string[], override: string | undefined, fallback: string | undefined, inherited: string): void {
    const next = [...new Set(levels.filter(Boolean))];
    if (JSON.stringify(this.levels) === JSON.stringify(next) && this.override === override
      && this.fallback === fallback && this.inherited === inherited) return;
    this.levels = next;
    this.override = override && next.includes(override) ? override : undefined;
    this.fallback = fallback && next.includes(fallback) ? fallback : undefined;
    this.inherited = inherited;
    setText(this.restore, inherited);
    setHidden(this.el, !next.length);
    if (next.length) this.renderCatalog();
    else this.sleep();
  }

  wake(): void { this.measure(); }

  sleep(): void {
    cancelAnimationFrame(this.frame);
    this.frame = this.lastTick = 0;
    this.drag = null;
    delete this.slider.dataset.dragging;
    if (this.levels.length) {
      const index = this.override ? this.levels.indexOf(this.override) : this.defaultIndex();
      this.position = this.target = this.fraction(index);
      this.showLevel(index, false);
    }
  }

  private defaultIndex(): number { return this.fallback ? this.levels.indexOf(this.fallback) : 0; }
  private get intervals(): number { return Math.max(1, this.levels.length - 1); }
  private fraction(index: number): number { return this.levels.length === 1 ? .5 : index / this.intervals; }

  private renderCatalog(): void {
    const count = this.levels.length;
    this.el.dataset.single = String(count === 1);
    this.detents.replaceChildren(...this.levels.map((_, index) => h('i', { attrs: { style: `--detent:${this.fraction(index) * 100}%` } })));
    this.labelsByIndex = this.levels.map((id, i) => {
      const node = h('button', { type: 'button', text: effortLabel(id), attrs: { 'data-level': id,
        style: `--detent:${this.fraction(i) * 100}%` },
      });
      node.addEventListener('click', () => this.setSelection(i));
      return node;
    });
    this.labels.replaceChildren(...this.labelsByIndex);
    this.slider.setAttribute('aria-valuemax', String(count - 1));
    this.layers = this.levels.map((id, index) => ({ id, index, strength: 0, weight: 0, pulse: 0, latched: false }));
    this.readout = -1;
    const initial = this.override ? this.levels.indexOf(this.override) : this.defaultIndex();
    this.position = this.target = this.fraction(initial);
    this.velocity = 0;
    this.follower = undefined;
    this.showLevel(initial, false);
    this.measure();
  }

  private showLevel(index: number, animate = true): void {
    const id = this.levels[index];
    if (!id) return;
    const previous = this.readout;
    this.readout = index;
    const unknownDefault = !this.override && !this.fallback && !this.drag;
    const label = unknownDefault ? this.inherited : effortLabel(id);
    this.slider.setAttribute('aria-valuenow', String(index));
    this.slider.setAttribute('aria-valuetext', label);
    this.slider.dataset.known = String(!unknownDefault);
    this.labelsByIndex.forEach((button, i) => button.setAttribute('aria-pressed', String(i === index && !unknownDefault)));
    this.restore.disabled = !this.override;
    const effect = unknownDefault ? '' : Object.hasOwn(detail, id) ? visual(id).effect() : '';
    const fields = [[this.name, label], [this.effect, effect]] as const;
    fields.forEach(([el, value], i) => {
      setText(el, value);
      if (!animate || index === previous) return;
      el.getAnimations().forEach(animation => animation.cancel());
      el.animate([{ opacity: .31, transform: `translateY(${index > previous ? 4 : -4}px)` }, { opacity: 1, transform: 'none' }],
        { duration: 210, delay: i * 10, fill: 'backwards', easing: 'cubic-bezier(.16, 1, .3, 1)' });
    });
  }

  private setSelection(index: number, explicit = true): void {
    this.target = this.fraction(index);
    this.override = explicit ? this.levels[index] : undefined;
    this.choose(this.override);
    this.showLevel(index);
    this.schedule();
  }

  private onKey(event: KeyboardEvent): void {
    const delta = ['ArrowRight', 'ArrowUp', 'PageUp'].includes(event.key) ? 1 : ['ArrowLeft', 'ArrowDown', 'PageDown'].includes(event.key) ? -1 : 0;
    if (!delta && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    const last = this.levels.length - 1;
    this.setSelection(event.key === 'Home' ? 0 : event.key === 'End' ? last : clamp(this.readout + delta, 0, last));
  }

  private onDown(event: PointerEvent): void {
    if (!event.isPrimary || event.button !== 0 || this.drag) return;
    event.preventDefault();
    const x = this.slider.getBoundingClientRect().left + this.thumb(this.position);
    const offset = Math.abs(event.clientX - x) < 14 ? event.clientX - x : 0;
    this.drag = { id: event.pointerId, initial: event.clientX, moved: false, offset };
    this.slider.dataset.dragging = 'true';
    this.slider.focus({ preventScroll: true });
    this.slider.setPointerCapture(event.pointerId);
  }

  private move(event: PointerEvent): void {
    const rect = this.slider.getBoundingClientRect();
    this.target = this.levels.length === 1 ? .5 : clamp((event.clientX - (this.drag?.offset ?? 0) - rect.left - this.inset) / Math.max(1, rect.width - this.inset * 2));
    this.showLevel(this.levels.length === 1 ? 0 : Math.round(this.target * this.intervals));
    this.schedule();
  }

  private release(event: PointerEvent, cancelled: boolean): void {
    if (this.drag?.id !== event.pointerId) return;
    if (!cancelled) this.move(event);
    this.drag = null;
    delete this.slider.dataset.dragging;
    if (this.slider.hasPointerCapture(event.pointerId)) this.slider.releasePointerCapture(event.pointerId);
    if (cancelled) {
      const previous = this.override ? this.levels.indexOf(this.override) : this.defaultIndex();
      this.target = this.fraction(previous);
      this.showLevel(previous);
      this.schedule();
      return;
    }
    this.setSelection(this.levels.length === 1 ? 0 : Math.round(this.target * this.intervals));
  }

  private measure(): void {
    if (!this.visible) return;
    const track = this.slider;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    this.width = this.canvas.clientWidth;
    this.height = this.canvas.clientHeight;
    this.trackWidth = track.clientWidth;
    this.xBase = track.offsetLeft - this.canvas.offsetLeft;
    this.y = track.offsetTop - this.canvas.offsetTop + track.clientHeight / 2;
    this.canvas.width = Math.round(this.width * ratio);
    this.canvas.height = Math.round(this.height * ratio);
    this.ctx?.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.follower = undefined;
    this.schedule();
  }

  private get visible(): boolean { return !this.el.hidden && !!this.slider.offsetWidth; }

  private thumb(p: number): number { return this.inset + (this.trackWidth - 2 * this.inset) * p; }
  private schedule(): void {
    if (!this.frame && this.visible) this.frame = requestAnimationFrame(stamp => this.tick(stamp));
  }

  private tick(stamp: number): void {
    this.frame = 0;
    if (!this.visible) { this.lastTick = 0; return; }
    const dt = this.lastTick ? clamp((stamp - this.lastTick) / 1000, .001, .150) : 1 / 60;
    this.lastTick = stamp;
    const steps = Math.ceil(dt * 90);
    for (let i = 0; i < steps; i++) this.integrate(dt / steps);
    this.paint();
    if (this.drag || this.position !== this.target || this.layers.some(layer => visual(layer.id).effectId && layer.strength > .003)) this.schedule();
    else this.lastTick = 0;
  }

  private integrate(dt: number): void {
    this.clock += dt;
    const from = this.position;
    this.position = approach(from, this.target, dt, this.drag ? .010 : .051);
    if (Math.abs(this.position - this.target) < .00015) this.position = this.target;
    this.velocity = approach(this.velocity, clamp((this.thumb(this.position) - this.thumb(from)) / dt, -1800, 1800), dt, .061);
    const x = this.xBase + this.thumb(this.position);
    this.follower = approach(this.follower ?? x, x, dt, .079);
    for (const layer of this.layers) {
      if (!visual(layer.id).effectId) continue;
      const profile = visual(layer.id);
      layer.weight = this.override || this.fallback || this.drag
        ? smooth(1 - clamp(this.levels.length === 1 ? 0 : Math.abs(this.position * this.intervals - layer.index))) : 0;
      layer.strength = approach(layer.strength, layer.weight, dt, layer.weight > layer.strength ? profile.attack : profile.release);
      if (!layer.weight && layer.strength < .004) layer.strength = 0;
      if (!layer.latched && layer.weight >= .72) { layer.latched = true; layer.pulse = profile.kick; }
      else if (layer.weight < .31) layer.latched = false;
      layer.pulse = approach(layer.pulse, 0, dt, layer.id === 'ultra' ? .274 : .205);
    }
  }

  private paint(): void {
    if (!this.levels.length) return;
    const { ctx } = this;
    const scaled = this.position * this.intervals;
    const i = Math.floor(scaled);
    const start = visual(this.levels[Math.min(i, this.levels.length - 1)]).color;
    const end = visual(this.levels[Math.min(i + 1, this.levels.length - 1)]).color;
    const visible = this.layers.filter(layer => layer.strength > .004).sort((a, b) => a.weight - b.weight);
    const effect = clamp(visible.reduce((sum, item) => sum + item.strength, 0));
    const charge = Math.max(0, ...visible.map(item => item.strength * item.pulse));
    for (const [name, value] of Object.entries({ position: this.position, intensity: effect, charge,
      tip: `rgb(${start.map((c, channel) => Math.round(mix(c, end[channel], scaled - i))).join(' ')})` })) {
      this.el.style.setProperty(`--effort-${name}`, String(value));
    }
    if (!ctx || !this.width) return;
    ctx.clearRect(0, 0, this.width, this.height);
    const x = this.xBase + this.thumb(this.position);
    const lag = clamp((this.follower ?? x) - x, -54, 54);
    const lean = 40 * Math.tanh((-this.velocity * .071 + lag * .45) / 40);
    const light = document.documentElement.dataset.theme === 'dia';
    for (const layer of visible) {
      const { effectId, tail } = visual(layer.id);
      if (!effectId) continue;
      const trailing = Math.max(0, layer.strength - layer.weight);
      effortEffects[effectId](ctx, { x: x + lag * tail * trailing, y: this.y, time: this.clock, strength: layer.strength, pulse: layer.pulse, lean, light });
    }
  }
}
