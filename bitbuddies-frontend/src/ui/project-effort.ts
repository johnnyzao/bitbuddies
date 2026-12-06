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

const icons = {
  neutral: '<circle cx="8" cy="8" r="3" fill="currentColor"/>',
  flame: '<path fill="currentColor" d="M8 1c1 3-.8 4.7.7 6.1 1.1-.4 1.3-1.6 1.5-2.6C13 6.7 14 8.5 13.8 11c-.2 2.8-2.3 4.2-5.3 4.1-3-.1-5.5-1.7-5.5-4.9 0-1.9 1.3-3.8 2.7-5.1-.4 2 .3 2.9.8 3.2C6 5.2 8.7 4.4 8 1Z"/>',
  crystal: '<path d="m8 1 4 6-4 7-4-7z" fill="currentColor" opacity=".26"/><path d="m8 1 4 6-4 7-4-7zM8 1v13M4 7l4 2 4-2" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-width="1.15"/><path d="m3 9-2-2 2 6 3 1m7-5 2-2-2 6-3 1" fill="none" stroke="currentColor" opacity=".68"/>',
  plasma: '<path d="M6 8 3 6l-2 1m9 0 3-3 2 1m-7 6 3 1-1 2" fill="none" stroke="currentColor" opacity=".68"/><path d="M9 1 4 9h4l-2 6 7-9H9l1-5z" fill="currentColor"/>',
  orbit: '<g transform="rotate(-28 8 8)"><path d="M2 7.2c0-1.6 12-1.6 12 0" fill="none" stroke="currentColor" opacity=".48"/><circle cx="8" cy="7.8" r="4.05" fill="currentColor" fill-opacity=".16" stroke="currentColor" stroke-width="1.15"/><path d="M3.3 7c-5.8 1.8-1 4.3 4.7 4.3s10.5-2.5 4.7-4.3" fill="none" stroke="currentColor"/><circle cx="12.9" cy="10.4" r="1.05" fill="currentColor"/></g>',
  bits: '<path d="M0 2h3v1H1v2H0zm13 11h2v-2h1v3h-3z" fill="currentColor" opacity=".61"/><path d="M1 4h6v8H1V4Zm2 2v4h2V6H3Zm7-2h3v6h2v2H9v-2h2V6H9V5h1Z" fill="currentColor"/>',
};

function svg(name: keyof typeof icons): SVGSVGElement {
  const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  el.setAttribute('viewBox', '0 0 16 16');
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = icons[name];
  return el;
}

export function supportedEfforts(catalog: EffortCatalog): CodexEffort[] {
  return ids.filter(id => catalog.levels.includes(id));
}

const clamp = (x: number, min = 0, max = 1) => Math.min(max, Math.max(min, x));
const smooth = (x: number) => x * x * (3 - 2 * x);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const approach = (a: number, b: number, dt: number, tau: number) => mix(a, b, 1 - Math.exp(-dt / tau));

export class ProjectEffort {
  private readonly triggerIcon = h('span', { class: 'cp-effort-icon' }, svg('neutral'));
  private readonly triggerText = h('span', { text: tr("Effort") });
  private readonly trigger = h('button', { type: 'button', class: 'cp-effort-trigger', attrs: {
    'aria-expanded': 'false', 'aria-controls': 'cp-effort-panel', 'aria-label': tr("Effort"),
  } }, this.triggerIcon, this.triggerText);
  private readonly badge = h('span', { class: 'effort-recommended', text: tr("Recommended"), attrs: { 'aria-hidden': 'true' } });
  private readonly info = h('span', { class: 'effort-info', text: 'i', tabIndex: 0, role: 'img',
    attrs: { 'aria-label': tr("Reasoning effort applies to this Codex conversation."), title: tr("Reasoning effort applies to this Codex conversation.") } });
  private readonly hint = h('p', { class: 'effort-hint', role: 'status' });
  private readonly detents = h('div', { class: 'effort-detents', attrs: { 'aria-hidden': 'true' } });
  private readonly slider = h('div', { class: 'effort-slider', role: 'slider', tabIndex: 0, attrs: {
    'aria-label': tr("Reasoning level"), 'aria-valuemin': 0,
  } }, h('div', { class: 'effort-track', attrs: { 'aria-hidden': 'true' } }, h('div', { class: 'effort-fill' }), this.detents),
  h('i', { class: 'effort-thumb', attrs: { 'aria-hidden': 'true' } }));
  private readonly canvas = h('canvas', { class: 'effort-canvas', attrs: { 'aria-hidden': 'true' } });
  private readonly ctx = this.canvas.getContext('2d');
  private readonly labels = h('div', { class: 'effort-labels' });
  private readonly name = h('strong');
  private readonly note = h('span');
  private readonly codex = h('strong');
  private readonly effect = h('strong');
  private readonly restore = h('button', { type: 'button', class: 'effort-restore', text: tr("Use Codex default") });
  private readonly model = h('span', { class: 'effort-model' });
  private readonly content = h('div', { hidden: true }, h('div', { class: 'effort-stage' }, this.slider, this.canvas), this.labels,
    h('div', { class: 'effort-summary', attrs: { 'aria-live': 'polite', 'aria-atomic': 'true' } },
      h('div', {}, this.name, this.note), h('div', {}, this.codex, h('span', { text: 'Codex' })),
      h('div', {}, this.effect, h('span', { text: tr("Effect") }))),
    h('div', { class: 'effort-footer' }, this.model, this.restore));
  private readonly panel = h('section', { class: 'cp-effort-panel', hidden: true, attrs: { id: 'cp-effort-panel', popover: 'manual', 'aria-labelledby': 'cp-effort-title' } },
    h('div', { class: 'effort-head' }, h('div', {}, h('h3', { text: tr("Effort"), attrs: { id: 'cp-effort-title' } }), this.info), this.badge), this.hint, this.content);
  readonly el = h('div', { class: 'cp-effort', hidden: true }, this.trigger, this.panel);

  private project = '';
  private epoch = 0;
  private catalog: EffortCatalog | null = null;
  private levels: CodexEffort[] = [];
  private override: CodexEffort | undefined;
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
  private readonly inset = 14;
  private layers: { id: CodexEffort; index: number; strength: number; weight: number; pulse: number; latched: boolean }[] = [];

  constructor(private load: (project: string) => Promise<EffortCatalog>) {
    this.trigger.addEventListener('click', () => void (this.panel.hidden ? this.open() : this.dismiss()));
    this.restore.addEventListener('click', () => {
      this.override = undefined;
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
    document.addEventListener('pointerdown', event => {
      if (!this.panel.hidden && event.target instanceof Node && !this.el.contains(event.target)) this.dismiss();
    });
    new ResizeObserver(() => this.measure()).observe(this.slider);
    window.addEventListener('resize', () => this.measure());
    window.addEventListener('scroll', () => this.place(), true);
  }

  sync(project: string, busy: boolean): void {
    if (project !== this.project) {
      this.dismiss();
      this.epoch++;
      this.project = project;
      this.catalog = null;
      this.override = undefined;
      this.levels = [];
      this.updateTrigger();
    }
    this.trigger.disabled = busy;
    if (busy) this.dismiss();
    setHidden(this.el, !project);
  }

  value(project: string): CodexEffort | undefined { return this.project === project ? this.override : undefined; }

  dismiss(restoreFocus = false): boolean {
    if (this.panel.hidden) return false;
    this.epoch++;
    this.panel.hidePopover?.();
    this.panel.hidden = true;
    this.trigger.setAttribute('aria-expanded', 'false');
    this.drag = null;
    delete this.slider.dataset.dragging;
    cancelAnimationFrame(this.frame);
    this.frame = this.lastTick = 0;
    if (restoreFocus) this.trigger.focus({ preventScroll: true });
    return true;
  }

  private async open(): Promise<void> {
    if (!this.project || this.trigger.disabled) return;
    const revision = ++this.epoch;
    this.panel.hidden = false;
    this.panel.showPopover?.();
    this.trigger.setAttribute('aria-expanded', 'true');
    this.badge.setAttribute('aria-hidden', 'true');
    setHidden(this.content, true);
    setHidden(this.hint, false);
    setText(this.hint, tr("Loading Codex reasoning levels…"));
    this.place();
    try {
      const catalog = await this.load(this.project);
      if (revision !== this.epoch) return;
      this.catalog = catalog;
      this.levels = supportedEfforts(catalog);
      if (!this.levels.some(id => id === this.override)) this.override = undefined;
      this.updateTrigger();
      if (!this.levels.length) {
        setText(this.hint, tr("This Codex model offers no selectable reasoning levels."));
        this.place();
        return;
      }
      this.renderCatalog();
    } catch {
      if (revision !== this.epoch) return;
      this.override = undefined;
      this.updateTrigger();
      setText(this.hint, tr("Could not load Codex reasoning levels."));
      this.place();
    }
  }

  private defaultIndex(): number { return this.catalog?.default ? Math.max(0, this.levels.indexOf(this.catalog.default)) : 0; }
  private get intervals(): number { return Math.max(1, this.levels.length - 1); }

  private renderCatalog(): void {
    const count = this.levels.length;
    this.panel.style.setProperty('--effort-intervals', String(count - 1));
    this.panel.dataset.single = String(count === 1);
    this.detents.replaceChildren(...this.levels.map(() => h('i')));
    this.labelsByIndex = this.levels.map((id, i) => {
      const node = h('button', { type: 'button' }, id === 'max' || id === 'ultra' ? svg(detail[id].icon) : null, detail[id].label(),
        id === 'high' ? h('i', { attrs: { 'aria-hidden': 'true' } }) : null);
      node.addEventListener('click', () => this.setSelection(i));
      return node;
    });
    this.labels.replaceChildren(...this.labelsByIndex);
    this.slider.setAttribute('aria-valuemax', String(count - 1));
    this.layers = this.levels.map((id, index) => ({ id, index, strength: 0, weight: 0, pulse: 0, latched: false }));
    this.readout = -1;
    const initial = this.override ? this.levels.indexOf(this.override) : this.defaultIndex();
    this.position = this.target = initial / this.intervals;
    this.velocity = 0;
    this.follower = undefined;
    setText(this.model, this.catalog?.model ?? '');
    setHidden(this.hint, true);
    setHidden(this.content, false);
    this.showLevel(initial, false);
    this.measure();
    if (this.trigger === document.activeElement) this.slider.focus({ preventScroll: true });
  }

  private updateTrigger(): void {
    const id = this.override;
    setText(this.triggerText, id ? detail[id].label() : tr("Effort"));
    this.trigger.setAttribute('aria-label', id ? `${tr("Effort")} · ${detail[id].label()}` : tr("Effort"));
    this.triggerIcon.replaceChildren(svg(id ? detail[id].icon : 'neutral'));
    setHidden(this.restore, !id);
  }

  private showLevel(index: number, animate = true): void {
    const id = this.levels[index];
    if (!id) return;
    const previous = this.readout;
    this.readout = index;
    const level = detail[id];
    const unknownDefault = !this.override && !this.catalog?.default && !this.drag;
    const label = unknownDefault ? tr("Codex default") : level.label();
    this.slider.setAttribute('aria-valuenow', String(index));
    this.slider.setAttribute('aria-valuetext', label);
    this.badge.setAttribute('aria-hidden', String(id !== 'high' || unknownDefault));
    this.labelsByIndex.forEach((button, i) => button.setAttribute('aria-pressed', String(i === index && !unknownDefault)));
    const fields = [[this.name, label], [this.note, unknownDefault ? '' : level.note()],
      [this.codex, unknownDefault ? '—' : level.codex()], [this.effect, unknownDefault ? '—' : level.effect()]] as const;
    fields.forEach(([el, value], i) => {
      setText(el, value);
      if (!animate || index === previous) return;
      el.getAnimations().forEach(animation => animation.cancel());
      el.animate([{ opacity: .31, transform: `translateY(${index > previous ? 4 : -4}px)` }, { opacity: 1, transform: 'none' }],
        { duration: 210, delay: i * 10, fill: 'backwards', easing: 'cubic-bezier(.16, 1, .3, 1)' });
    });
  }

  private setSelection(index: number, explicit = true): void {
    this.target = index / this.intervals;
    if (explicit) this.override = this.levels[index];
    this.updateTrigger();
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
    this.target = this.levels.length === 1 ? 0 : clamp((event.clientX - (this.drag?.offset ?? 0) - rect.left - this.inset) / Math.max(1, rect.width - this.inset * 2));
    this.showLevel(Math.round(this.target * this.intervals));
    this.schedule();
  }

  private release(event: PointerEvent, cancelled: boolean): void {
    if (this.drag?.id !== event.pointerId) return;
    if (!cancelled) this.move(event);
    this.drag = null;
    delete this.slider.dataset.dragging;
    if (this.slider.hasPointerCapture(event.pointerId)) this.slider.releasePointerCapture(event.pointerId);
    const fallback = this.override ? this.levels.indexOf(this.override) : this.defaultIndex();
    this.setSelection(cancelled ? fallback : Math.round(this.target * this.intervals), !cancelled);
  }

  private measure(): void {
    if (this.panel.hidden) return;
    this.place();
    if (this.content.hidden) return;
    const fx = this.canvas.getBoundingClientRect();
    const track = this.slider.getBoundingClientRect();
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    this.width = fx.width;
    this.height = fx.height;
    this.trackWidth = track.width;
    this.xBase = track.left - fx.left;
    this.y = track.top - fx.top + track.height / 2;
    this.canvas.width = Math.round(fx.width * ratio);
    this.canvas.height = Math.round(fx.height * ratio);
    this.ctx?.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.follower = undefined;
    this.schedule();
  }

  private place(): void {
    if (this.panel.hidden) return;
    const anchor = this.trigger.getBoundingClientRect();
    const { width, height } = this.panel.getBoundingClientRect();
    const left = clamp(anchor.right - width, 10, Math.max(10, window.innerWidth - width - 10));
    const above = anchor.top - height - 11;
    const top = above >= 10 ? above : clamp(anchor.bottom + 11, 10, Math.max(10, window.innerHeight - height - 10));
    this.panel.dataset.side = above >= 10 ? 'above' : 'below';
    this.panel.style.left = `${left}px`;
    this.panel.style.top = `${top}px`;
    this.panel.style.setProperty('--effort-notch', `${clamp(left + width - anchor.left - anchor.width / 2, 14, width - 14)}px`);
  }

  private thumb(p: number): number { return this.inset + (this.trackWidth - 2 * this.inset) * p; }
  private schedule(): void {
    if (!this.frame && !this.panel.hidden) this.frame = requestAnimationFrame(stamp => this.tick(stamp));
  }

  private tick(stamp: number): void {
    this.frame = 0;
    if (this.panel.hidden || !this.el.isConnected) { this.lastTick = 0; return; }
    const dt = this.lastTick ? clamp((stamp - this.lastTick) / 1000, .001, .150) : 1 / 60;
    this.lastTick = stamp;
    const steps = Math.ceil(dt * 90);
    for (let i = 0; i < steps; i++) this.integrate(dt / steps);
    this.paint();
    if (this.drag || this.position !== this.target || this.layers.some(layer => detail[layer.id].effectId && layer.strength > .003)) this.schedule();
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
      if (!detail[layer.id].effectId || (!this.override && !this.catalog?.default && !this.drag)) { layer.strength = 0; continue; }
      const profile = detail[layer.id];
      layer.weight = smooth(1 - clamp(Math.abs(this.position * this.intervals - layer.index)));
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
    const start = detail[this.levels[i]].color;
    const end = detail[this.levels[Math.min(i + 1, this.levels.length - 1)]].color;
    const visible = this.layers.filter(layer => layer.strength > .004).sort((a, b) => a.weight - b.weight);
    const effect = clamp(visible.reduce((sum, item) => sum + item.strength, 0));
    const charge = Math.max(0, ...visible.map(item => item.strength * item.pulse));
    for (const [name, value] of Object.entries({ position: this.position, intensity: effect, charge,
      tip: `rgb(${start.map((c, channel) => Math.round(mix(c, end[channel], scaled - i))).join(' ')})` })) {
      this.panel.style.setProperty(`--effort-${name}`, String(value));
    }
    if (!ctx || !this.width) return;
    ctx.clearRect(0, 0, this.width, this.height);
    const x = this.xBase + this.thumb(this.position);
    const lag = clamp((this.follower ?? x) - x, -54, 54);
    const lean = 40 * Math.tanh((-this.velocity * .071 + lag * .45) / 40);
    const light = document.documentElement.dataset.theme === 'dia';
    for (const layer of visible) {
      const { effectId, tail } = detail[layer.id];
      if (!effectId) continue;
      const trailing = Math.max(0, layer.strength - layer.weight);
      effortEffects[effectId](ctx, { x: x + lag * tail * trailing, y: this.y, time: this.clock, strength: layer.strength, pulse: layer.pulse, lean, light });
    }
  }
}
