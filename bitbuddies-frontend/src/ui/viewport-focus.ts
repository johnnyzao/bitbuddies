import type { Selection, ViewInsets } from '../world/api';

export const DBLCLICK_GUARD_MS = 380;
const CAMERA_SETTLE_MS = 480;

type Target = NonNullable<Selection>;
type Intent = { target: Target; follow: boolean | 'option' };

export function sameSelection(a: Selection, b: Selection): boolean {
  return a === b || (a !== null && b !== null && a.type === b.type && a.id === b.id);
}

export function withinOffice(
  point: { x: number; y: number } | null | undefined, insets: ViewInsets, width: number, height: number,
): boolean {
  if (!point) return false;
  return point.x >= insets.left && point.y >= insets.top &&
    point.x <= width - insets.right && point.y <= height - insets.bottom;
}

/** Owns delayed focus separately from panel geometry and redraws. */
export class ViewportFocus {
  private intent?: Intent;
  private click?: ReturnType<typeof setTimeout>;
  private settle?: ReturnType<typeof setTimeout>;
  private inspectAfterGuard = false;

  constructor(private readonly drawGuard: (active: boolean) => void, private readonly inspect: () => void) {}

  get guarding(): boolean { return this.click !== undefined; }
  get hasIntent(): boolean { return this.intent !== undefined; }

  set(target: Target, follow: Intent['follow']): void {
    this.intent = { target, follow };
    this.cancelInspection();
  }

  clear(): void {
    this.intent = undefined;
    this.cancelInspection();
  }

  resolve(actual: Selection): Intent | undefined {
    return this.intent && sameSelection(this.intent.target, actual) ? this.intent : undefined;
  }

  external(previous: Selection, target: Selection): void {
    if (!sameSelection(previous, target)) this.cancelInspection();
    if (!this.resolve(target)) this.intent = undefined;
    if (previous || !target) {
      if (!target) this.closeGuard();
      return;
    }
    this.closeGuard();
    this.inspectAfterGuard = true;
    this.click = setTimeout(() => {
      this.closeGuard();
      if (this.inspectAfterGuard) this.settle = setTimeout(() => { this.settle = undefined; this.inspect(); }, CAMERA_SETTLE_MS);
    }, DBLCLICK_GUARD_MS);
    this.drawGuard(true);
  }

  closeGuard(): void {
    if (this.click === undefined) return;
    clearTimeout(this.click);
    this.click = undefined;
    this.drawGuard(false);
  }

  private cancelInspection(): void {
    this.inspectAfterGuard = false;
    if (this.settle === undefined) return;
    clearTimeout(this.settle);
    this.settle = undefined;
  }
}
