/** One pending, expiring confirmation per group of destructive controls. */
export class TerminalConfirmation<T> {
  private pending?: { action: T; timeout: ReturnType<typeof setTimeout> };

  constructor(private readonly duration: number, private readonly refresh: () => void) {}

  isArmed(action: T): boolean {
    return this.pending?.action === action;
  }

  reset(): void {
    if (this.pending) clearTimeout(this.pending.timeout);
    this.pending = undefined;
  }

  accept(action: T): boolean {
    const confirmed = this.isArmed(action);
    this.reset();
    if (!confirmed) {
      this.pending = {
        action,
        timeout: setTimeout(() => {
          this.pending = undefined;
          this.refresh();
        }, this.duration),
      };
      this.refresh();
    }
    return confirmed;
  }
}
