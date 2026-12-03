import { tr } from '../../../shared/i18n';
import { isDayKey, parseTimeline, type TimelineRecord } from '../../../shared/timeline';

export interface TimelineDayInfo {
  day: string;
  bytes: number;
  from: number;
  to: number;
}

export interface TimelineDays {
  recording: boolean;
  days: TimelineDayInfo[];
}

async function recordingRequest(path: string, signal?: AbortSignal): Promise<Response> {
  const result = await fetch('/api/timeline/' + path, { signal });
  if (!result.ok) throw new Error('HTTP ' + result.status);
  return result;
}

export async function fetchTimelineDays(signal?: AbortSignal): Promise<TimelineDays> {
  const listing = await (await recordingRequest('days', signal)).json() as Partial<TimelineDays> | null;
  const days = Array.isArray(listing?.days)
    ? listing.days.filter(info => isDayKey(info?.day) && Number.isFinite(info.from) && Number.isFinite(info.to))
    : [];
  return { days, recording: listing?.recording === true };
}

export async function fetchTimelineDay(day: string, signal?: AbortSignal): Promise<TimelineRecord[]> {
  if (!isDayKey(day)) throw new Error(tr("invalid day"));
  return parseTimeline(await (await recordingRequest(day, signal)).text());
}

// At equal timestamps, keep the last record in file order.
function upperBound(values: ArrayLike<number>, at: number): number {
  let base = 0;
  for (let span = values.length; span > 0;) {
    const half = Math.floor(span / 2);
    const pivot = base + half;
    if (values[pivot] <= at) {
      base = pivot + 1;
      span -= half + 1;
    } else {
      span = half;
    }
  }
  return base;
}

interface SeekPlan {
  reset: boolean;
  start: number;
  stop: number;
}

/** Plans reads without depending on the state of the office scene. */
export class RecordingIndex {
  private readonly moments: Float64Array;
  private readonly checkpoints: number[] = [];
  readonly hasDemo: boolean;
  readonly hasReal: boolean;

  constructor(records: readonly TimelineRecord[]) {
    let demo = false;
    let real = false;
    const register = (isDemo: true | undefined) => {
      if (isDemo) demo = true;
      else real = true;
    };
    this.moments = Float64Array.from(records, (record, index) => {
      switch (record.t) {
        case 'k':
          this.checkpoints.push(index);
          for (const agent of record.agents) register(agent.demo);
          break;
        case 'd':
          for (const [, patch] of record.agents ?? []) {
            if (typeof patch?.id === 'string') register(patch.demo ?? undefined);
          }
          break;
      }
      return record.at;
    });
    this.hasDemo = demo;
    this.hasReal = real;
  }

  get from(): number { return this.moments[0] ?? 0; }
  get to(): number { return this.moments.at(-1) ?? this.from; }

  plan(at: number, previous: number): SeekPlan | undefined {
    const stop = upperBound(this.moments, at) - 1;
    if (stop === previous) return undefined;
    const checkpoint = this.checkpoints[upperBound(this.checkpoints, stop) - 1] ?? 0;
    const reset = stop < previous;
    return { reset, start: reset ? checkpoint : Math.max(checkpoint, previous + 1), stop };
  }
}
