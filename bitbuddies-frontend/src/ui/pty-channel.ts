export interface PtyTransport {
  input(session: string, text: string): Promise<unknown>;
  resize(session: string, cols: number, rows: number): Promise<unknown>;
}

/** Input typed in this connection remains addressed to this session even if its window moves on. */
export class PtyChannel {
  private nextInput = '';
  private sending = false;
  private ended = false;
  private attached = true;
  private sizing: ReturnType<typeof setTimeout> | undefined;

  constructor(readonly session: string, private readonly transport: PtyTransport, private readonly released?: (channel: PtyChannel) => void) {}

  reopen(): boolean {
    if (this.ended) return false;
    this.attached = true;
    return true;
  }

  write(text: string): void {
    if (this.ended || !this.attached || !text) return;
    this.nextInput += text;
    if (!this.sending) {
      this.sending = true;
      queueMicrotask(() => void this.drain());
    }
  }

  private async drain(): Promise<void> {
    try {
      while (!this.ended && this.nextInput) {
        const batch = this.nextInput;
        this.nextInput = '';
        try { await this.transport.input(this.session, batch); } catch { /* Input is never retried. */ }
      }
    } finally {
      this.sending = false;
      if (!this.attached) this.released?.(this);
    }
  }

  fit(cols: number, rows: number): void {
    if (!this.attached || this.ended) return;
    clearTimeout(this.sizing);
    this.sizing = setTimeout(() => {
      this.sizing = undefined;
      if (this.attached && !this.ended) void this.transport.resize(this.session, cols, rows).catch(() => undefined);
    }, 120);
  }

  leave(): void {
    this.attached = false;
    clearTimeout(this.sizing);
    this.sizing = undefined;
    if (!this.sending) this.released?.(this);
  }

  exit(): void {
    this.ended = true;
    this.nextInput = '';
    this.leave();
  }
}
