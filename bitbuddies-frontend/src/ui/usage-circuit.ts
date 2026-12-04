import { tr } from '../../../shared/i18n';
import { h, setAttr, setHidden, setStyleVar, setText } from './dom';
import type { UsageWindowView } from './format';
import type { GroupReading } from './usage-card-model';

const RUN_MS = 1400;
const TRAVEL_MS = 555;
const IMPACT_MS = 620;
const DELAYS = [122, 198] as const;
const BURST = [[-34, -12], [-28, 17], [-17, -25], [-7, 20], [9, -27], [19, 19], [29, -14], [40, 4]];
const clamp = (n: number) => Math.min(1, Math.max(0, n));
const ease = (n: number) => 1 - (1 - n) ** 3;

// Approved Gelo lapidado study by GPT-6.2 Astra, at the original 17 × 8 grid.
const PALETTE: Record<string, string> = { K: '#151c1f', G: '#a9e9e9', H: '#f2fbff', S: '#57929c' };
export const USAGE_IMPACT_ART = {
  dia: [
    '............HHH..', '....KKK....HKKKG.', '...KHHGK..HKKKKG.', '..KG..GK.HKKGKKG.',
    '..KG..GK...GHKKG.', '..KG..GK....GKKG.', '..KGGSK...GKKKKKG', '...KKK....GGGGGGG',
  ],
  noite: [
    '.................', '....KKK....SSG...', '...KHHGK..SKKKG..', '..KG..GK.SKKKKG..',
    '..KG..GK..SSKKG..', '..KG..GK...SKKG..', '..KGGSK...SKKKKS.', '...KKK....SSSSSS.',
  ],
} as const;

export function quotaCircuitSample(target: number | null, time: number, delay: number): { amount: number; age: number; impact: boolean } {
  const progress = clamp((time - delay) / TRAVEL_MS);
  const age = time - delay - TRAVEL_MS;
  return { amount: (target ?? 0) * progress * (2 - progress), age, impact: !!target && age >= 0 && age < IMPACT_MS };
}

/** Segment-local position avoids counting unfilled gaps as part of the track. */
export function quotaCircuitEndpoint(pct: number): { index: number; fraction: number } | null {
  if (!Number.isFinite(pct) || pct <= 0 || pct > 100) return null;
  const index = Math.ceil(pct / 10) - 1;
  return { index, fraction: (pct - index * 10) / 10 };
}

function impactCanvas(theme: keyof typeof USAGE_IMPACT_ART): HTMLCanvasElement {
  const canvas = h('canvas', { class: `ui-quota-circuit__glyph--${theme}`, attrs: { width: '17', height: '8' } });
  const ctx = canvas.getContext('2d');
  if (ctx) USAGE_IMPACT_ART[theme].forEach((row, y) => [...row].forEach((pixel, x) => {
    if (pixel !== '.') {
      ctx.fillStyle = PALETTE[pixel];
      ctx.fillRect(x, y, 1, 1);
    }
  }));
  return canvas;
}

class CircuitMeter {
  readonly el: HTMLElement;
  readonly track: HTMLElement;
  private readonly label: HTMLElement;
  private readonly metric: HTMLElement;
  private readonly count: HTMLElement;
  private readonly used: HTMLElement;
  private readonly reset: HTMLElement;
  private readonly cells: { el: HTMLElement; fill: HTMLElement }[];
  private readonly hit: HTMLElement;
  private readonly digits: HTMLElement;
  private readonly particles: HTMLElement[];
  private target: number | null = null;
  private settled = false;

  constructor(private readonly name: string, private readonly delay: number) {
    this.label = h('span', { text: name });
    this.count = h('span', { class: 'ui-quota-circuit__value', text: '—' });
    this.used = h('small', { text: tr('used'), hidden: true });
    this.metric = h('div', { class: 'ui-quota-circuit__metric', attrs: { 'aria-hidden': 'true' } }, this.count, this.used);
    this.reset = h('p', { class: 'ui-quota-circuit__reset' });
    this.cells = Array.from({ length: 10 }, () => {
      const fill = h('span', { class: 'ui-quota-circuit__fill' });
      return { fill, el: h('span', { class: 'ui-quota-circuit__cell' }, fill) };
    });
    this.particles = BURST.map(() => h('i'));
    this.hit = h('span', { class: 'ui-quota-circuit__hit', hidden: true }, ...this.particles);
    this.digits = h('span', { class: 'ui-quota-circuit__digits', hidden: true }, impactCanvas('dia'), impactCanvas('noite'));
    this.track = h('div', { class: 'ui-quota-circuit__track', attrs: { 'data-missing': 'true' } },
      h('div', { class: 'ui-quota-circuit__cells', attrs: { 'aria-hidden': 'true' } }, ...this.cells.map(cell => cell.el)));
    this.el = h('div', { class: 'ui-quota-circuit__meter' },
      h('div', { class: 'ui-quota-circuit__heading' }, this.label, this.metric), this.track, this.reset);
  }

  update(view: UsageWindowView | null, resetText: string): void {
    const target = view?.pct ?? null;
    const missing = target === null;
    setText(this.reset, view?.renewed ? view.summary : missing ? tr('no data') : resetText);
    setHidden(this.reset, !missing && !resetText);
    setHidden(this.used, missing);
    setAttr(this.track, 'data-missing', String(missing));
    setAttr(this.track, 'role', missing ? 'img' : 'meter');
    setAttr(this.track, 'aria-label', missing ? view ? `${this.name}: ${view.summary}` : tr('{0}: no data', [this.name]) : this.name);
    setAttr(this.track, 'aria-valuemin', missing ? null : '0');
    setAttr(this.track, 'aria-valuemax', missing ? null : '100');
    setAttr(this.track, 'aria-valuenow', missing ? null : String(target));
    setAttr(this.track, 'aria-valuetext', missing ? null : view?.summary ?? '');
    if (this.target === target) return;
    this.target = target;
    const endpoint = target === null ? null : quotaCircuitEndpoint(target);
    if (endpoint) {
      this.cells[endpoint.index].el.append(this.hit, this.digits);
      setStyleVar(this.hit, '--impact-at', `${endpoint.fraction * 100}%`);
      setStyleVar(this.digits, '--impact-at', `${endpoint.fraction * 100}%`);
    }
    // A data refresh should update the reading, not imitate another opening.
    this.finish();
  }

  start(): void {
    this.settled = false;
    this.render(0);
  }

  finish(): void {
    this.settled = false;
    this.render(RUN_MS);
    this.settled = true;
  }

  clearLabel(): void {
    if (this.digits.hidden) return;
    const anchor = this.hit.getBoundingClientRect().left;
    const half = this.digits.getBoundingClientRect().width / 2;
    const overlaps = (el: HTMLElement) => {
      const r = el.getBoundingClientRect();
      return anchor - half < r.right + 2 && anchor + half > r.left - 2;
    };
    setAttr(this.digits, 'data-clearance', overlaps(this.metric) ? 'below' : overlaps(this.label) ? 'above' : null);
  }

  render(time: number): void {
    if (this.settled) return;
    const target = this.target;
    const { amount, age, impact } = quotaCircuitSample(target, time, this.delay);
    setText(this.count, target === null ? '—' : `${Math.round(amount)}%`);
    const rebound = age < 0 || !target ? 1 : age < 75 ? 1 - 0.38 * (1 - age / 75) : age < 137 ? 1 + 0.29 * Math.sin(Math.PI * (age - 75) / 62) : 1;
    for (const [i, cell] of this.cells.entries()) {
      const threshold = i * 10;
      const fraction = clamp((amount - threshold) / 10);
      const arrives = TRAVEL_MS * (1 - Math.sqrt(1 - clamp(threshold / (target || 1))));
      const fillAge = time - this.delay - arrives;
      const echoAge = age - Math.max(0, (target ?? 0) - threshold - 10) * 3.2;
      const echo = impact && echoAge >= 0 ? clamp(1 - echoAge / 130) : 0;
      const flash = fraction > 0 && fillAge >= 0 ? Math.max(clamp(1 - fillAge / 146), echo) : 0;
      setStyleVar(cell.fill, '--fill-x', String(fraction));
      setStyleVar(cell.fill, '--fill-y', String(rebound));
      setStyleVar(cell.fill, '--flash', String(flash));
    }
    const wasHidden = this.hit.hidden;
    setHidden(this.hit, !impact);
    setHidden(this.digits, !impact);
    if (!impact) return;
    if (wasHidden) this.clearLabel();
    setStyleVar(this.hit, '--ring-scale', String(0.4 + 1.35 * ease(clamp(age / 205))));
    setStyleVar(this.hit, '--ring-opacity', String(1 - clamp(age / 215)));
    setStyleVar(this.hit, '--pin-opacity', String(1 - clamp((age - 170) / 280)));
    const outward = ease(clamp(age / 225));
    for (const [i, pixel] of this.particles.entries()) {
      const [x, y] = BURST[i];
      setStyleVar(pixel, '--pixel-x', `${Math.round(x * outward)}px`);
      setStyleVar(pixel, '--pixel-y', `${Math.round(y * outward)}px`);
    }
    setStyleVar(this.hit, '--pixel-opacity', String(1 - clamp((age - 100) / 190)));
    setStyleVar(this.digits, '--digits-opacity', String(1 - clamp((age - 470) / 150)));
    setStyleVar(this.digits, '--impact-lift', `${Math.round(11 * ease(clamp(age / 124)))}px`);
  }
}

interface GroupSection {
  el: HTMLElement;
  heading: HTMLElement;
  five: CircuitMeter;
  week: CircuitMeter;
}

export class UsageCircuit {
  private readonly primaryHeading = h('div', { class: 'ui-quota-circuit__group-title', hidden: true });
  private readonly five = new CircuitMeter(tr('5 h session'), DELAYS[0]);
  private readonly week = new CircuitMeter(tr('Week'), DELAYS[1]);
  private readonly extraWrap = h('div', { class: 'ui-quota-circuit__groups', hidden: true });
  private readonly extraGroups = new Map<string, GroupSection>();
  readonly el = h('div', { class: 'ui-quota-circuit' }, this.primaryHeading, this.five.el, this.week.el, this.extraWrap);
  private frame = 0;
  private observer: ResizeObserver | null = null;

  private allMeters(): CircuitMeter[] {
    const meters = [this.five, this.week];
    for (const section of this.extraGroups.values()) {
      meters.push(section.five, section.week);
    }
    return meters;
  }

  update(
    five: UsageWindowView | null,
    week: UsageWindowView | null,
    fiveReset: string,
    weekReset: string,
    primaryLabel = '',
    groups: readonly GroupReading[] = [],
  ): void {
    setText(this.primaryHeading, primaryLabel);
    setHidden(this.primaryHeading, !primaryLabel);
    this.five.update(five, fiveReset);
    this.week.update(week, weekReset);

    const activeIds = new Set(groups.map(group => group.id));
    for (const [id, section] of this.extraGroups) {
      if (!activeIds.has(id)) {
        section.el.remove();
        this.extraGroups.delete(id);
      }
    }
    for (const group of groups) {
      let section = this.extraGroups.get(group.id);
      if (!section) {
        const heading = h('div', { class: 'ui-quota-circuit__group-title' });
        const groupFive = new CircuitMeter(tr('5 h session'), DELAYS[0]);
        const groupWeek = new CircuitMeter(tr('Week'), DELAYS[1]);
        const el = h('div', { class: 'ui-quota-circuit__group' }, heading, groupFive.el, groupWeek.el);
        section = { el, heading, five: groupFive, week: groupWeek };
        this.extraGroups.set(group.id, section);
        this.extraWrap.append(el);
      }
      setText(section.heading, group.label);
      section.five.update(group.five.view, group.five.resetLabel);
      section.week.update(group.week.view, group.week.resetLabel);
    }
    setHidden(this.extraWrap, groups.length === 0);
  }

  open(host: HTMLElement, isOpen: () => boolean = () => host.matches(':popover-open')): void {
    this.close();
    const meters = this.allMeters();
    for (const meter of meters) meter.start();
    if (typeof ResizeObserver === 'function') {
      this.observer = new ResizeObserver(() => {
        for (const meter of this.allMeters()) meter.clearLabel();
      });
      for (const meter of meters) this.observer.observe(meter.track);
    }
    const started = performance.now();
    const tick = (now: number) => {
      const elapsed = now - started;
      if (!host.isConnected || !isOpen() || elapsed >= RUN_MS) return this.close();
      for (const meter of this.allMeters()) meter.render(elapsed);
      this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
  }

  close(): void {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.observer?.disconnect();
    this.observer = null;
    for (const meter of this.allMeters()) meter.finish();
  }
}
