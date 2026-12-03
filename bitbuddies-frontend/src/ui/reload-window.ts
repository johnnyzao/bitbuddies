const gracePeriod = 5_000;

type ReloadReading =
  | { kind: 'quiet' | 'manual' | 'due' | 'sent' }
  | { kind: 'waiting'; seconds: number; untilNext: number };

export class ReloadWindow {
  private mode: 'quiet' | 'automatic' | 'manual' | 'sent' = 'quiet';
  private deadline = 0;

  offer(now: number): void {
    if (this.mode !== 'quiet') return;
    this.deadline = now + gracePeriod;
    this.mode = 'automatic';
  }

  defer(): void {
    if (this.mode === 'automatic') this.mode = 'manual';
  }

  read(now: number): ReloadReading {
    if (this.mode !== 'automatic') return { kind: this.mode };
    const remaining = this.deadline - now;
    if (remaining <= 0) return { kind: 'due' };
    const seconds = Math.ceil(remaining / 1000);
    return { kind: 'waiting', seconds, untilNext: remaining - (seconds - 1) * 1000 };
  }

  claim(): boolean {
    if (this.mode === 'quiet' || this.mode === 'sent') return false;
    this.mode = 'sent';
    return true;
  }
}
