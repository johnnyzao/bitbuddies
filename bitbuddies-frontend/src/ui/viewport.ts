// Keeps the selected target visible while the office panels change size.
import type { Selection, ViewInsets, WorldApi } from '../world/api';

import { observeCameraFocus } from './canvas-focus-gesture';
import { computeInsets, sameInsets, type PanelFlags } from './free-area-layout';
import { ViewportFocus, withinOffice } from './viewport-focus';
import { attachViewportSurface, viewportFrame, type FreeAreaPanels } from './viewport-surface';
export type { FreeAreaPanels } from './viewport-surface';
export { computeInsets, INSET_GAP, MIN_FREE, sameInsets, type PanelFlags, type PanelGeometry } from './free-area-layout';
export { DBLCLICK_GUARD_MS, sameSelection } from './viewport-focus';

export class FreeArea {
  private applied: ViewInsets | null = null;
  private readonly surface: ReturnType<typeof attachViewportSurface>;
  private readonly frame = viewportFrame(() => this.sync());
  private readonly focus: ViewportFocus;

  constructor(
    private world: WorldApi,
    panels: FreeAreaPanels,
    private flags: () => PanelFlags,
    private signal?: AbortSignal,
  ) {
    this.focus = new ViewportFocus(active => {
      panels.drawer.classList.toggle('is-opening', active);
      if (!active) this.sync();
    }, () => this.refocusClippedAgent());
    this.surface = attachViewportSurface(panels, () => this.schedule(), signal);
    signal?.addEventListener('abort', () => { this.frame.cancel(); this.focus.closeGuard(); }, { once: true });
    observeCameraFocus(() => this.clearIntent(), () => this.onDoubleActivate(), signal);
  }

  /** Margins currently reported to the world. */
  get insets(): ViewInsets {
    return this.applied ?? { top: 0, right: 0, bottom: 0, left: 0 };
  }

  /** The drawer is in the double click interval (it still does not count as covered area). */
  get guarding(): boolean {
    return this.focus.guarding;
  }

  schedule(): void {
    this.frame.schedule();
  }

  sync({ refocus = true }: { refocus?: boolean } = {}): void {
    if (this.signal?.aborted) return;
    this.frame.cancel();
    const flags = this.flags();
    const geometry = this.surface.read();
    const next = computeInsets(geometry, this.guarding ? { ...flags, drawer: false } : flags);
    this.surface.placeWidgets(geometry, next);
    if (!sameInsets(this.applied, next)) this.updateWorld(next, refocus);
  }

  private updateWorld(next: ViewInsets, refocus: boolean): void {
    this.applied = next;
    this.surface.placeWorld(next);
    try {
      this.world.setViewInsets?.(next);
    } catch (error) {
      console.error('[ui] setViewInsets falhou', error);
    }
    if (refocus) this.refocus();
  }

  /** The selection was opened with focus (list, feed, warning, Centralize): redo the focus when the area changes. */
  setIntent(sel: NonNullable<Selection>, follow: boolean | 'option' = 'option'): void {
    this.focus.set(sel, follow);
  }

  clearIntent(): void {
    this.focus.clear();
  }

  /** The selection changed outside UI (click on canvas, agent who left). */
  selectionChangedExternally(prev: Selection, sel: Selection): void {
    this.focus.external(prev, sel);
  }

  /** Selection made by UI : the drawer counts on time (the focus that follows already uses the right area). */
  selectingFromUi(): void {
    this.focus.closeGuard();
  }

  private refocus(): void {
    const intent = this.focus.resolve(this.world.getSelection());
    if (!intent) return;
    if (intent.target.type === 'room') this.world.focusRoom(intent.target.id);
    else this.world.focusAgent(intent.target.id, { follow: intent.follow === 'option' ? this.world.getOptions().followSelected : intent.follow });
  }

  private refocusClippedAgent(): void {
    const selection = this.world.getSelection();
    if (selection?.type !== 'agent' || this.focus.hasIntent) return;
    if (withinOffice(this.world.screenPositionOf(selection.id), this.insets, innerWidth, innerHeight)) return;
    this.world.focusAgent(selection.id, { follow: this.world.getOptions().followSelected });
  }

  /** Double clique/toque in canvas: the world has already focused on the target; UI now keeps that focus. */
  private onDoubleActivate(): void {
    const sel = this.world.getSelection();
    if (!sel) return;
    // Double click agent = focus and follow; in room = frame the room.
    this.focus.set(sel, sel.type === 'agent');
    this.focus.closeGuard();
  }
}
