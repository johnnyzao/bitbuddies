import { TIMED_STATUSES, type TimedStatus } from '../../../shared/daystats';
import { h } from './dom';

type TableKind = 'hours' | 'rooms';
type TipLine = { status?: TimedStatus; label: string; value: string };
const allowed = new Set<string>(TIMED_STATUSES);
const offset = 8;

export class ChartDisplay {
  private readonly statuses = new Set<TimedStatus>(TIMED_STATUSES);
  private readonly tables = new Set<TableKind>();
  get visible(): ReadonlySet<TimedStatus> { return this.statuses; }

  toggle(status: TimedStatus): boolean {
    if (!this.statuses.has(status)) this.statuses.add(status);
    else if (this.statuses.size <= 1) return false;
    else this.statuses.delete(status);
    return true;
  }

  showsTable(chart?: TableKind): boolean {
    return chart !== undefined && this.tables.has(chart);
  }

  switchTable(chart: TableKind): void {
    if (!this.tables.delete(chart)) this.tables.add(chart);
  }
}

export function nextChartIndex(key: string, current: number, size: number): number | undefined {
  if (current < 0 || current >= size) return;
  switch (key) {
    case 'Home': return 0;
    case 'End': return size - 1;
    case 'ArrowLeft': return Math.max(0, current - 1);
    case 'ArrowRight': return Math.min(size - 1, current + 1);
    default: return;
  }
}

export function wireChartNavigation(list: HTMLElement): void {
  list.addEventListener('keydown', event => {
    const items = Array.from(list.children) as HTMLElement[];
    const index = items.findIndex(item => item === list.ownerDocument.activeElement);
    const next = nextChartIndex(event.key, index, items.length);
    if (next === undefined) return;
    event.preventDefault();
    for (const [i, row] of items.entries()) row.tabIndex = i === next ? 0 : -1;
    items[next].focus();
  });
}

export function replaceChartContent(content: HTMLElement, render: () => HTMLElement[]): void {
  const active = content.ownerDocument.activeElement;
  const key = active instanceof HTMLElement && content.contains(active)
    ? active.closest<HTMLElement>('[data-focus-key]')?.dataset.focusKey : undefined;
  content.replaceChildren(...render());
  if (key) {
    const matching = Array.from(content.querySelectorAll<HTMLElement>('[data-focus-key]'))
      .find(node => node.dataset.focusKey === key);
    matching?.focus({ preventScroll: true });
  }
}

type Bounds = Pick<DOMRect, 'top' | 'bottom' | 'left' | 'width' | 'height'>;

export function tipPosition(frame: Bounds, target: Bounds, tip: Pick<Bounds, 'width' | 'height'>) {
  const x = target.left - frame.left + (target.width - tip.width) * 0.5;
  const y = target.top - frame.top - tip.height - offset;
  return {
    left: Math.round(Math.min(Math.max(offset, x), frame.width - tip.width - offset)),
    top: Math.round(y < offset ? target.bottom - frame.top + offset : y),
  };
}

export class ChartTip {
  constructor(private readonly frame: HTMLElement, private readonly el: HTMLElement) {}

  attach(
    trigger: HTMLElement, title: () => string, lines: () => TipLine[], anchor: () => Element = () => trigger,
  ): void {
    const show = (event: Event) => {
      const target = event.target;
      const category = target instanceof HTMLElement ? target.dataset.status : undefined;
      this.render(anchor(), title(), lines(), category && allowed.has(category) ? category as TimedStatus : undefined);
    };
    for (const name of ['pointerenter', 'pointermove', 'focus'] as const) trigger.addEventListener(name, show);
    for (const name of ['pointerleave', 'blur'] as const) trigger.addEventListener(name, () => this.hide());
  }

  hide(): void { this.el.hidden = true; }

  private render(anchor: Element, title: string, lines: TipLine[], selected?: TimedStatus): void {
    const fragment = document.createDocumentFragment();
    fragment.append(h('p', { class: 'ui-day__tip-title', text: title }));
    for (const { status, label, value } of lines) {
      const style = status ? (status === selected ? ' is-hl' : '') : ' is-total';
      fragment.append(h('p', { class: 'ui-day__tip-row' + style },
        h('span', { class: 'ui-day__tip-key' + (status ? ' is-' + status : ''), attrs: { 'aria-hidden': 'true' } }),
        h('strong', { text: value }), h('span', { text: label })));
    }
    this.el.replaceChildren(fragment);
    this.el.hidden = false;
    const { left, top } = tipPosition(this.frame.getBoundingClientRect(), anchor.getBoundingClientRect(), this.el.getBoundingClientRect());
    this.el.style.left = left + 'px';
    this.el.style.top = top + 'px';
  }
}
