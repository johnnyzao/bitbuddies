import { h } from './dom';

type GuideItem = readonly [symbol: string | Node, description: string];

export function guideLegend(className: string, entries: readonly GuideItem[]): HTMLElement {
  const list = h('ul', { class: className });
  for (const [symbol, description] of entries) {
    const row = list.appendChild(h('li'));
    if (typeof symbol === 'string') {
      row.append(h('span', { class: 'ui-icon-legend__icon', text: symbol, attrs: { 'aria-hidden': 'true' } }));
    } else {
      row.append(symbol);
    }
    row.append(h('span', { text: description }));
  }
  return list;
}

export class HelpAnchor {
  private nextFrame: number | undefined;
  private spotlight: Animation | undefined;

  show(dialog: HTMLDialogElement, section?: HTMLElement): void {
    this.clear();
    if (!section) return;
    this.nextFrame = requestAnimationFrame(() => {
      this.nextFrame = undefined;
      if (!dialog.open || !dialog.contains(section)) return;
      section.querySelector<HTMLElement>('h3')?.focus({ preventScroll: true });
      section.scrollIntoView({ block: 'start', behavior: 'smooth' });
      this.spotlight = section.animate?.([
        { boxShadow: 'inset 3px 0 var(--ui-accent)', backgroundColor: 'var(--ui-accent-soft)' },
        { boxShadow: 'inset 0 0 transparent', backgroundColor: 'transparent' },
      ], { duration: 1100, easing: 'ease-out' });
    });
  }

  clear(): void {
    if (this.nextFrame !== undefined) cancelAnimationFrame(this.nextFrame);
    this.nextFrame = undefined;
    this.spotlight?.cancel();
    this.spotlight = undefined;
  }
}
