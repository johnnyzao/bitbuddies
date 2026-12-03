import type { PanelName } from './context';

type PanelState = Record<PanelName, boolean>;

/** Opening a panel during the empty state must not change the occupied office's layout. */
export class OfficePanels {
  private compactOverrides: Partial<PanelState> = {};

  constructor(private regular: PanelState, private compact: boolean) {}

  setCompact(compact: boolean): boolean {
    if (this.compact === compact) return false;
    this.compactOverrides = {};
    this.compact = compact;
    return true;
  }

  isOpen(name: PanelName): boolean {
    return this.compact ? (this.compactOverrides[name] ?? false) : this.regular[name];
  }

  toggle(name: PanelName, open: boolean | undefined, persist: (open: boolean) => void): boolean {
    const current = this.isOpen(name);
    const next = open ?? !current;
    if (current === next) return false;
    if (this.compact) this.compactOverrides[name] = next;
    else {
      this.regular[name] = next;
      persist(next);
    }
    return true;
  }
}
