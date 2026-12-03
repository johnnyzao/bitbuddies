import type { OfficeSnapshot } from '../../../shared/types';
import {
  applyChanges, emptyFrame, frameOf, type TimelineAgent, type TimelineFrame, type TimelineRecord,
} from '../../../shared/timeline';
import { RecordingIndex } from './timeline-archive';
import { DEFAULT_INTERVAL, RecordingScene, grace, type ReplayView } from './timeline-scene';

export { fetchTimelineDay, fetchTimelineDays, type TimelineDayInfo, type TimelineDays } from './timeline-archive';
export type { ReplayView } from './timeline-scene';

export interface TimelineBucket { at: number; present: number; working: number; waiting: number }
export interface TimelinePeak { at: number; working: number; present: number }
export const BUCKET_MS = 60_000;
const MINUTE = BUCKET_MS;

export class TimelineReplay {
  readonly from: number;
  readonly to: number;
  readonly hasDemo: boolean;
  readonly hasReal: boolean;
  private readonly index: RecordingIndex;
  private readonly scene = new RecordingScene();
  private cursor = -1;
  private revision = 0;
  private readonly startedAt = Date.now();
  private chart?: { all: TimelineBucket[]; real: TimelineBucket[] };

  constructor(readonly day: string, readonly records: TimelineRecord[]) {
    this.index = new RecordingIndex(records);
    this.hasDemo = this.index.hasDemo;
    this.hasReal = this.index.hasReal;
    this.from = this.index.from;
    this.to = this.index.to;
  }

  get empty(): boolean { return this.records.length === 0; }

  moveTo(at: number): void {
    const plan = this.index.plan(at, this.cursor);
    if (!plan) return;
    if (plan.reset) this.scene.reset();
    for (let i = plan.start; i <= plan.stop; i += 1) this.scene.apply(this.records[i]);
    this.cursor = plan.stop;
  }

  private get record(): TimelineRecord | undefined { return this.records[this.cursor]; }

  isOff(at: number): boolean {
    const record = this.record;
    return record === undefined || record.t === 'end' || at > record.at + grace(this.scene.interval);
  }

  get limited(): boolean {
    return this.record?.t === 'end' && this.record.reason === 'limit';
  }

  snapshot(at: number, view: ReplayView): OfficeSnapshot {
    const { rooms, agents, accounts, demo } = this.scene.snapshot(at, view, this.isOff(at));
    return { rev: ++this.revision, serverTime: at, rooms, agents, accounts,
      meta: { demo, sources: [], startedAt: this.startedAt, version: 'timelapse', terminal: false } };
  }

  buckets(view: ReplayView): TimelineBucket[] {
    this.chart ??= minuteChart(this.records, this.from, this.to);
    return view.includeDemo ? this.chart.all : this.chart.real;
  }

  peaks(view: ReplayView): TimelinePeak[] {
    const minimumGap = Math.max(10 * MINUTE, Math.min(60 * MINUTE, (this.to - this.from) / 8));
    const candidates = this.buckets(view).filter(row => row.working > 0);
    candidates.sort((a, b) => b.working - a.working || b.present - a.present || a.at - b.at);
    const peaks: TimelinePeak[] = [];
    for (const { at, working, present } of candidates) {
      if (peaks.every(peak => Math.abs(peak.at - at) >= minimumGap)) peaks.push({ at, working, present });
      if (peaks.length === 4) break;
    }
    return peaks.sort((a, b) => a.at - b.at);
  }
}

type Headcount = Omit<TimelineBucket, 'at'>;
const blank = (): Headcount => ({ present: 0, working: 0, waiting: 0 });

class ChartPopulation {
  all = blank();
  real = blank();
  frame: TimelineFrame = emptyFrame();

  private tally(agent: TimelineAgent | undefined, change: 1 | -1): void {
    if (!agent || agent.status === 'offline' || agent.status === 'done') return;
    const active = Number(agent.status === 'working') * change;
    const waiting = Number(agent.status === 'waiting') * change;
    this.all.present += change;
    this.all.working += active;
    this.all.waiting += waiting;
    if (!agent.demo) {
      this.real.present += change;
      this.real.working += active;
      this.real.waiting += waiting;
    }
  }

  accept(record: TimelineRecord): void {
    if (record.t === 'k') {
      this.frame = frameOf(record);
      this.all = blank();
      this.real = blank();
      for (const agent of record.agents) this.tally(agent, 1);
    } else if (record.t === 'd' && record.agents?.length) {
      const changed = new Set(record.agents.map(([id]) => id));
      for (const id of changed) this.tally(this.frame.agents.get(id), -1);
      applyChanges(this.frame, { agents: record.agents });
      for (const id of changed) this.tally(this.frame.agents.get(id), 1);
    }
  }
}

function minuteChart(records: TimelineRecord[], from: number, to: number): { all: TimelineBucket[]; real: TimelineBucket[] } {
  const all: TimelineBucket[] = [];
  const real: TimelineBucket[] = [];
  if (!records.length) return { all, real };
  const origin = Math.floor(from / MINUTE) * MINUTE;
  const slot = (at: number) => Math.floor((at - origin) / MINUTE);
  const size = Math.min(2 * 1441, slot(to) + 1);
  for (let i = 0; i < size; i += 1) {
    const at = origin + i * MINUTE;
    all.push({ at, ...blank() });
    real.push({ at, ...blank() });
  }

  const population = new ChartPopulation();
  let interval = DEFAULT_INTERVAL;
  let last = from;
  let stopped = false;
  const write = (fromAt: number, toAt: number) => {
    const limit = Math.min(slot(toAt), size - 1);
    for (let i = Math.max(0, slot(fromAt)); i <= limit; i += 1) {
      peak(all[i], population.all);
      peak(real[i], population.real);
    }
  };

  for (const record of records) {
    if (!stopped) write(last, Math.min(record.at, last + grace(interval)));
    population.accept(record);
    stopped = record.t === 'end';
    if (record.t === 'k') interval = record.every;
    if (!stopped) write(record.at, record.at);
    last = record.at;
  }
  return { all, real };
}

function peak(maximum: Headcount, current: Headcount): void {
  if (current.present > maximum.present) maximum.present = current.present;
  if (current.working > maximum.working) maximum.working = current.working;
  if (current.waiting > maximum.waiting) maximum.waiting = current.waiting;
}
