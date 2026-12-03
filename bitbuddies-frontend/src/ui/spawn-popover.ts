type AnchorBounds = Pick<DOMRectReadOnly, 'bottom' | 'right'>;

export function spawnPosition(bounds: AnchorBounds, screenWidth: number) {
  const gap = 8;
  return {
    top: Math.round(bounds.bottom + gap),
    right: Math.max(gap, Math.round(screenWidth - bounds.right - gap / 2)),
  };
}

/** Bridges the popover lifecycle to the tool menu and the recording draft. */
export class SpawnPopover {
  private trigger: HTMLElement | undefined;
  private manuallyOpen = false;

  constructor(
    private readonly panel: HTMLElement,
    private readonly firstField: HTMLElement,
    private readonly dismissed: () => void,
  ) {
    panel.addEventListener('toggle', () => {
      if (this.open) this.expose(true);
      else this.finish();
    });
  }

  get open(): boolean {
    return this.manuallyOpen || (typeof this.panel.showPopover === 'function' && this.panel.matches(':popover-open'));
  }

  show(trigger: HTMLElement): void {
    const view = this.panel.ownerDocument.defaultView ?? window;
    const { top, right } = spawnPosition(trigger.getBoundingClientRect(), view.innerWidth);
    this.trigger = trigger;
    Object.assign(this.panel.style, { top: top + 'px', right: right + 'px' });
    if (typeof this.panel.showPopover === 'function') this.panel.showPopover();
    else {
      this.manuallyOpen = true;
      this.panel.classList.add('is-open');
    }
    this.expose(true);
    if (!view.matchMedia('(pointer: coarse)').matches) this.firstField.focus();
  }

  hide(): void {
    const nativeOpen = !this.manuallyOpen && this.open;
    this.manuallyOpen = false;
    this.panel.classList.remove('is-open');
    if (nativeOpen) this.panel.hidePopover();
    this.finish();
  }

  private finish(): void {
    this.expose(false);
    this.dismissed();
  }

  private expose(open: boolean): void {
    this.trigger?.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
}

export function attachSpawnEditorKeys(
  root: HTMLElement,
  editors: ReadonlySet<EventTarget>,
  start: () => void,
): void {
  function intercept(event: KeyboardEvent): void {
    if (event.target === null || !editors.has(event.target)) return;
    event.stopPropagation();
    if (event.type !== 'keydown' || event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;
    event.preventDefault();
    start();
  }
  root.addEventListener('keydown', intercept);
  root.addEventListener('keyup', intercept);
}
