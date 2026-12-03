/** Keep the document and local office in the same mode as the recorded scene. */
export class ReplayPresentation {
  private mode: 'live' | 'archive' = 'live';

  constructor(
    private readonly office: HTMLElement,
    private readonly overlays: readonly HTMLElement[],
  ) {}

  get active(): boolean { return this.mode === 'archive'; }

  enter(): void {
    if (this.active) return;
    this.mode = 'archive';
    this.paint();
  }

  leave(): boolean {
    if (!this.active) return false;
    this.mode = 'live';
    this.paint();
    return true;
  }

  private paint(): void {
    for (const layer of [document.documentElement, this.office]) layer.classList.toggle('is-replay', this.active);
    for (const overlay of this.overlays) overlay.hidden = !this.active;
  }
}
