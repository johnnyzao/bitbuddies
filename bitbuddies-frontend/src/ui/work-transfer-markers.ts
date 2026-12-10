import { tr } from '../../../shared/i18n';
import type { createWorld } from '../world';
import type { WorkTransferPosition } from '../world/render/work-transfer-marker-layout';
import type { UiContext } from './context';
import { h, setAttr, setHidden } from './dom';
import { transferAvailable } from './work-transfer';
import { transferKey } from './work-transfer-model';
import sheet from './work-transfer-sheet.svg';

type Marker = { key: string; button: HTMLButtonElement; position?: WorkTransferPosition };

/** Project actual focusable buttons into the slots reserved by the office head-signal renderer. */
export class WorkTransferMarkers {
  readonly el = h('div', { class: 'ui-work-transfer-markers' });
  private readonly candidates = new Map<string, number>();
  private readonly markers = new Map<string, Marker>();

  constructor(private readonly ctx: UiContext, world: ReturnType<typeof createWorld>,
    private readonly open: (id: string, opener: HTMLElement) => void) {
    const stop = world.trackWorkTransferMarkers(this.candidates, positions => this.position(positions));
    ctx.signal?.addEventListener('abort', stop, { once: true });
  }

  render(): void {
    const seen = new Set<string>();
    for (const agent of this.ctx.store.snapshot?.agents ?? []) {
      if (!transferAvailable(this.ctx, agent)) continue;
      const { id } = agent;
      const key = transferKey(agent, this.ctx.store.mock);
      seen.add(id);
      let marker = this.markers.get(id);
      if (marker?.key !== key) {
        marker?.button.remove();
        const label = tr('I’m tired…');
        const button = h('button', { type: 'button', class: 'ui-work-transfer-marker', hidden: true, title: label,
          attrs: { 'data-agent': id } },
        h('span', { class: 'ui-work-transfer-marker__pulse', attrs: { 'aria-hidden': 'true' } }),
        h('img', { attrs: { src: sheet, alt: '', draggable: 'false' } }));
        button.addEventListener('click', () => this.open(id, button));
        this.el.append(button);
        marker = { key, button };
        this.markers.set(id, marker);
        this.candidates.set(id, Date.now());
      }
      setAttr(marker.button, 'aria-label', `${agent.name} · ${tr('I’m tired…')}`);
    }
    for (const [id, marker] of this.markers) {
      if (seen.has(id)) continue;
      marker.button.remove();
      this.markers.delete(id);
      this.candidates.delete(id);
    }
  }

  private position(positions: readonly WorkTransferPosition[]): void {
    if (!this.markers.size) return;
    const visible = new Set<string>();
    for (const next of positions) {
      const marker = this.markers.get(next.id);
      if (!marker) continue;
      visible.add(next.id);
      const { button, position } = marker;
      if (next.x !== position?.x) button.style.setProperty('--marker-x', `${next.x}px`);
      if (next.y !== position?.y) button.style.setProperty('--marker-y', `${next.y}px`);
      if (next.w !== position?.w) button.style.setProperty('--marker-size', `${next.w}px`);
      if (next.lift !== position?.lift) button.style.setProperty('--marker-hop', `${next.lift}px`);
      if (next.tail !== position?.tail) button.dataset.tail = String(next.tail);
      marker.position = next;
      setHidden(button, false);
    }
    for (const [id, { button }] of this.markers) if (!visible.has(id)) setHidden(button, true);
  }
}
