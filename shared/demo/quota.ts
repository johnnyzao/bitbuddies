import type { AccountUsage } from '../types';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
type Roll = () => number;
type Gauge = { value: number; reset: number; increment: number; duration: number };

class QuotaWindow {
  constructor(private readonly gauges: [short: Gauge, week: Gauge]) {}

  add(now: number, draw: Roll): void {
    for (const meter of this.gauges) {
      if (now > meter.reset && meter.duration > 0) {
        meter.value = 0;
        meter.reset = now + meter.duration;
      }
      meter.value = Math.min(100, meter.value + meter.increment * (0.5 + draw()));
    }
  }

  measure() {
    const [short, week] = this.gauges;
    const window = (gauge: Gauge) => ({ utilization: Math.round(gauge.value), resetsAt: gauge.reset });
    return { fiveHour: window(short), sevenDay: window(week) };
  }
}

/** Demo-only counters. Codex reports the reading saved at the last activity. */
export class QuotaRehearsal {
  private readings = new Map<string, QuotaWindow>();
  private codex: { id: string; readAt: number; hidden: boolean; blackout: [number, number] };

  constructor(
    ordinary: string[], codex: string, start: number, officeDraw: Roll,
    private readonly codexDraw: Roll, private readonly speed: number, private readonly alwaysHidden: boolean,
  ) {
    ordinary.forEach((id, i) => this.record(id,
      [12 + officeDraw() * 30, 20 + officeDraw() * 35],
      [start + (1.5 + i * 1.7) * HOUR, start + (2 + i * 2.5) * DAY]));
    this.record(codex,
      [30 + codexDraw() * 40, 25 + codexDraw() * 45],
      [start + (0.8 + codexDraw() * 3) * HOUR, start + (1 + codexDraw() * 5) * DAY]);
    const readAt = start - (4 + codexDraw() * 20) * MINUTE;
    this.codex = { id: codex, readAt, hidden: alwaysHidden, blackout: this.blackoutAt(start, 6, 6) };
  }

  sample(account: string, now: number, draw: Roll): void {
    if (account === this.codex.id) {
      let [opened, closes] = this.codex.blackout;
      if (now >= closes) {
        this.codex.blackout = this.blackoutAt(now, 12, 8);
        opened = this.codex.blackout[0];
      }
      this.codex.readAt = now;
      this.codex.hidden = this.alwaysHidden || now >= opened;
    }
    this.readings.get(account)?.add(now, draw);
  }

  view(account: string, now: number): { usage: AccountUsage; usageStatus: 'ok' | 'stale' } {
    const codex = account === this.codex.id;
    const source = codex ? 'codex' : 'statusline';
    const fetchedAt = codex ? this.codex.readAt : now;
    const usageStatus = codex && now - fetchedAt > 30 * MINUTE ? 'stale' : 'ok';
    const detail = codex && this.codex.hidden ? { noQuota: true } : this.readings.get(account)?.measure();
    return { usageStatus, usage: { source, fetchedAt, ...detail } };
  }

  private blackoutAt(at: number, startInMinutes: number, spread: number): [number, number] {
    const scale = MINUTE / this.speed;
    const first = at + (startInMinutes + spread * this.codexDraw()) * scale;
    return [first, first + (2 + 2 * this.codexDraw()) * scale];
  }

  private record(account: string, value: [number, number], reset: [number, number]): void {
    this.readings.set(account, new QuotaWindow([
      { value: value[0], reset: reset[0], increment: 0.02, duration: 5 * HOUR },
      { value: value[1], reset: reset[1], increment: 0.002, duration: 0 },
    ]));
  }
}
