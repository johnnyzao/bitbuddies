import { totalMs, type StatusMs, type TimedStatus } from '../../../shared/daystats';
import { intlLocale, tr } from '../../../shared/i18n';
import { h } from './dom';
import { formatAgentTime, STATUS_TEXT } from './daystats-model';
import { shares } from './day-diary-model';

export const chartPercent = (amount: number) => new Intl.NumberFormat(intlLocale(), { style: 'percent', maximumFractionDigits: 1 }).format(amount);

type Slice = { label: string; value: number; color: string };
const svgNs = 'http://www.w3.org/2000/svg';

function point(turn: number, radius: number) {
  const angle = turn * 2 * Math.PI - Math.PI / 2;
  return [80 + Math.cos(angle) * radius, 80 + Math.sin(angle) * radius];
}

function sector(start: number, share: number, inner: number) {
  const end = start + share, mid = start + share / 2, outer = 65;
  const arc = (at: number, radius: number, sweep: number) => ` A ${radius} ${radius} 0 0 ${sweep} ${point(at, radius)}`;
  const edge = `M ${point(start, outer)}${arc(mid, outer, 1)}${arc(end, outer, 1)}`;
  return edge + (inner ? ` L ${point(end, inner)}${arc(mid, inner, 0)}${arc(start, inner, 0)} Z` : ' L 80 80 Z');
}

export function diaryWheel(slices: readonly Slice[], selected: number, ring: boolean, activate: (i: number) => void) {
  const fractions = shares(slices.map(slice => slice.value));
  const svg = document.createElementNS(svgNs, 'svg');
  svg.setAttribute('viewBox', '0 0 160 160');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'ui-diary__wheel');
  const circle = (radius: number, kind: string) => {
    const node = document.createElementNS(svgNs, 'circle');
    for (const [k, v] of Object.entries({ class: kind, cx: '80', cy: '80', r: String(radius) })) node.setAttribute(k, v);
    return node;
  };
  if (ring) svg.append(circle(73, 'ui-diary__ticks'));
  svg.append(circle(ring ? 56.5 : 65, ring ? 'ui-diary__ring-track' : 'ui-diary__pie-track'));
  const arcs = document.createElementNS(svgNs, 'g');
  arcs.setAttribute('class', 'ui-diary__slices');
  svg.append(arcs);
  let start = 0;
  fractions.forEach((value, i) => {
    const path = document.createElementNS(svgNs, 'path');
    path.setAttribute('d', value ? sector(start, value, ring ? 48 : 0) : '');
    path.dataset.share = String(value);
    path.dataset.painted = String(value);
    path.setAttribute('fill', slices[i].color);
    if (i === selected) {
      const [x, y] = point(start + value / 2, 4);
      path.setAttribute('transform', `translate(${x - 80} ${y - 80})`);
    }
    const label = document.createElementNS(svgNs, 'title');
    label.textContent = `${slices[i].label} · ${chartPercent(value)}`;
    path.append(label);
    path.addEventListener('click', () => activate(i));
    arcs.append(path);
    start += value;
  });
  return svg;
}

const states: readonly TimedStatus[] = ['working', 'waiting', 'shell', 'idle'];
export function stateRing(ms: StatusMs, scope: string, selected: TimedStatus | undefined, change: (key: TimedStatus) => void) {
  const total = totalMs(ms);
  const slices = states.map(key => ({ label: STATUS_TEXT[key], value: ms[key], color: `var(--day-${key})` }));
  const chart = diaryWheel(slices, selected ? states.indexOf(selected) : -1, true, i => change(states[i]));
  const amount = selected ? chartPercent(total ? ms[selected] / total : 0) : formatAgentTime(total);
  const controls = states.map((key) => h('button', {
    class: 'ui-btn ui-diary__key', type: 'button',
    attrs: { 'aria-pressed': String(selected === key), 'data-focus-key': 'status:' + key,
      'aria-label': `${STATUS_TEXT[key]} · ${formatAgentTime(ms[key])} · ${chartPercent(total ? ms[key] / total : 0)}` },
    on: { click: () => change(key) },
  }, h('i', { class: 'ui-day__swatch is-' + key, attrs: { 'aria-hidden': 'true' } }),
  h('span', { text: STATUS_TEXT[key] }), h('b', { text: formatAgentTime(ms[key]) })));
  return h('section', { class: 'ui-day__card ui-diary__states' },
    h('div', { class: 'ui-diary__chart-head' }, h('h3', { text: tr('Time by status') }), h('span', { text: scope })),
    h('div', { class: 'ui-diary__dial' }, h('div', { class: 'ui-diary__ring' }, chart,
      h('div', { class: 'ui-diary__hub' }, h('strong', { text: amount }), h('span', { text: selected ? STATUS_TEXT[selected] : tr('Agent time') }))),
    h('div', { class: 'ui-diary__legend' }, ...controls)));
}

export function ringReading(root: HTMLElement): number[] {
  return Array.from(root.querySelectorAll<SVGPathElement>('.ui-diary__states path'), path => Number(path.dataset.painted));
}

function morphRing(root: HTMLElement, previous: number[], duration: number) {
  const paths = Array.from(root.querySelectorAll<SVGPathElement>('.ui-diary__states path'));
  if (!paths.length || paths.length !== previous.length) return;
  const end = paths.map(path => Number(path.dataset.share));
  const origin = performance.now();
  const frame = (now: number) => {
    if (!paths[0].isConnected) return;
    const elapsed = Math.min(1, Math.max(0, (now - origin) / duration));
    const progress = 1 - (1 - elapsed) ** 3;
    let start = 0;
    for (const [i, path] of paths.entries()) {
      const share = previous[i] + (end[i] - previous[i]) * progress;
      path.setAttribute('d', share > .00001 ? sector(start, share, 48) : '');
      path.dataset.painted = String(share);
      start += share;
    }
    if (elapsed < 1) requestAnimationFrame(frame);
  };
  frame(origin);
}

export function animateDiary(root: HTMLElement, event: 'open' | 'hour' | 'room' | 'status' | 'rank' | 'account', previous: number[]) {
  const duration = { open: 1200, hour: 540, room: 630, status: 370, rank: 480, account: 370 }[event];
  const only = (selector: string) => root.querySelectorAll<HTMLElement>(selector);
  if (event === 'open' || event === 'room') {
    only('.ui-day__stack').forEach((el, i) => el.animate(
      [{ transform: 'scaleY(0)' }, { transform: 'scaleY(1)' }],
      { duration: duration * .5, delay: Math.min(i * 16, 300), easing: 'cubic-bezier(.16,1,.3,1)', fill: 'backwards' }));
  }
  if (event === 'open') {
    only('.ui-diary__states .ui-diary__slices').forEach(el => el.animate(
      [{ '--day-sweep': '0deg' }, { '--day-sweep': '360deg' }],
      { duration: duration * .72, delay: duration * .1, easing: 'cubic-bezier(.22,.7,.25,1)', fill: 'backwards' }));
  }
  if (event === 'hour' || event === 'room') morphRing(root, previous, duration * .82);
  if (event === 'open' || event === 'hour' || event === 'room') {
    only('.ui-diary__hub').forEach(el => el.animate(
      [{ transform: 'scale(1)' }, { transform: 'scale(1.055)' }, { transform: 'scale(1)' }],
      { duration: duration * .35, delay: duration * .57, easing: 'ease-out' }));
  }
  if (event === 'open' || event === 'rank') animateFills(root, '.ui-diary__rank-fill', duration * .65);
  if (event === 'status' || event === 'account') {
    only(event === 'status' ? '.ui-diary__ring path[transform]' : '.ui-diary__token-chart path[transform]').forEach(el => {
      const part = el as unknown as SVGGraphicsElement;
      const matrix = part.transform.baseVal.getItem(0).matrix;
      el.animate([{ transform: 'translate(0)' }, { transform: `translate(${matrix.e * 1.3}px,${matrix.f * 1.3}px)` },
        { transform: `translate(${matrix.e}px,${matrix.f}px)` }], { duration, easing: 'ease-out' });
    });
  }
}

export function animateFills(root: HTMLElement, selector: string, duration: number) {
  root.querySelectorAll<HTMLElement>(selector).forEach((el, i) => el.animate(
    [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }],
    { duration, delay: Math.min(i * 45, 250), easing: 'cubic-bezier(.16,1,.3,1)', fill: 'backwards' }));
}

