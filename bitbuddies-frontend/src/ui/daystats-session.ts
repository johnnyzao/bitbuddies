import { tr } from '../../../shared/i18n';
import type { DayStatsResponse, StatsDaysResponse, StatsSource } from '../../../shared/daystats';
import { daysUrl, shouldRefresh, statsUrl } from './daystats-model';

export interface DaySource {
  days(zone: string, signal?: AbortSignal): Promise<StatsDaysResponse>;
  day(day: string, zone: string, source?: StatsSource, signal?: AbortSignal): Promise<DayStatsResponse>;
}

async function requestJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { cache: 'no-store', signal });
  const data = await response.json().catch(() => undefined) as T & { error?: string } | undefined;
  if (response.ok && data) return data;
  const message = typeof data?.error === 'string' ? data.error : tr('error {0}', [response.status]);
  throw new Error(message);
}

export const httpDaySource: DaySource = {
  days(zone, signal) { return requestJson(daysUrl(zone), signal); },
  day(date, zone, source, signal) { return requestJson(statsUrl(date, zone, source), signal); },
};

type Surface = {
  open: () => boolean;
  change: (event: 'loading' | 'resolved' | 'failed' | 'settled') => void;
};

/** Owns the query selection independently of the current view and ignores obsolete responses. */
export class DayStatsSession {
  calendar?: StatsDaysResponse;
  report?: DayStatsResponse;
  loading = false;
  error?: string;
  private date?: string;
  private mode?: StatsSource;
  private request?: AbortController;
  private nextPoll?: ReturnType<typeof setTimeout>;

  constructor(private readonly source: DaySource, private readonly zone: string, private readonly surface: Surface) {}

  resetToday(): void {
    this.date = undefined;
  }

  browse(date: string): Promise<void> {
    this.date = date;
    this.mode ??= this.report?.source;
    return this.refresh(false);
  }

  switchTo(mode: StatsSource): Promise<void> {
    if (mode === this.report?.source && !this.loading) return Promise.resolve();
    this.mode = mode;
    const available = mode === 'demo' ? this.calendar?.demoDays : this.calendar?.days;
    if (this.date && available && !available.includes(this.date)) this.resetToday();
    return this.refresh(false);
  }

  stop(): void {
    clearTimeout(this.nextPoll);
    this.request?.abort();
    this.request = undefined;
    this.loading = false;
  }

  async refresh(recheckCalendar: boolean): Promise<void> {
    this.stop();
    const operation = new AbortController();
    const signal = operation.signal;
    this.request = operation;
    this.loading = true;
    this.surface.change('loading');

    try {
      if (recheckCalendar || !this.calendar) {
        const calendar = await this.source.days(this.zone, signal);
        if (signal.aborted) return;
        this.calendar = calendar;
        if (!calendar.demoAvailable && this.mode === 'demo') this.mode = undefined;
      }

      const report = await this.source.day(this.date ?? this.calendar.today, this.zone, this.mode, signal);
      if (signal.aborted) return;
      this.report = report;
      this.date = report.stats.day;
      this.error = undefined;
      this.surface.change('resolved');
    } catch (reason) {
      if (signal.aborted) return;
      this.error = reason instanceof Error ? reason.message : String(reason);
      if (this.report) this.date = this.report.stats.day;
      this.surface.change('failed');
    } finally {
      if (!signal.aborted) {
        this.loading = false;
        this.request = undefined;
        this.surface.change('settled');
        if (shouldRefresh(this.surface.open(), this.date ?? '', this.report?.today ?? '')) {
          this.nextPoll = setTimeout(() => { void this.refresh(true); }, 30_000);
        }
      }
    }
  }
}
