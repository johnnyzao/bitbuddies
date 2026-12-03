import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DemoSimulator } from '../shared/demo/simulator';
import { compactSnapshot, dayKey, diffFrames, isDayKey, keyframeOf, shiftDay, type TimelineFrame, type TimelineRecord } from '../shared/timeline';

const hour = 3_600_000;
const keyframeInterval = 5 * 60_000;
const usage = `Usage: npm run demo:timeline [-- options]

Generate a synthetic timeline for the Timelapse view.

Options:
  --date YYYY-MM-DD    Recording date (default: yesterday)
  --start H[:MM]      Start time (default: 9)
  --hours N           Simulated hours (default: 10, maximum: 24)
  --sessions N        Peak number of open sessions (default: 6)
  --pace X            Simulation speed (default: 0.25, live demo speed: 1)
  --seed N            Seed for reproducible timelines (default: 1)
  --data-dir DIR      Data directory (default: <tmp>/bitbuddies-demo)
  --force             Replace an existing recording for the selected date
  -h, --help          Show this help

To watch, set BITBUDDIES_DATA_DIR=DIR and BITBUDDIES_TIMELINE=0, run npm start, and open Timelapse.`;

export interface DemoTimelineOptions {
  date: string;
  startMin: number;
  hours: number;
  sessions: number;
  pace: number;
  seed: number;
  dataDir: string;
  force: boolean;
  help: boolean;
}

type NumericOption = 'hours' | 'sessions' | 'pace' | 'seed';
const numeric = new Map<string, [key: NumericOption, min: number, max: number, whole?: true]>([
  ['--hours', ['hours', 0.1, 24]],
  ['--sessions', ['sessions', 1, 20, true]],
  ['--pace', ['pace', 0.05, 10]],
  ['--seed', ['seed', 0, 2 ** 31, true]],
]);

function startMinutes(value: string | undefined): number {
  const match = /^(\d{1,2})(?::(\d{2}))?$/.exec(value ?? '');
  const hours = Number(match?.[1]);
  const minutes = Number(match?.[2] ?? 0);
  if (!match || hours > 23 || minutes > 59) throw new Error('--start: use H or H:MM (0 to 23:59)');
  return 60 * hours + minutes;
}

export function parseArgs(args: string[], now = Date.now()): DemoTimelineOptions {
  const settings: DemoTimelineOptions = {
    date: shiftDay(dayKey(now), -1), startMin: 540, hours: 10, sessions: 6, pace: 0.25, seed: 1,
    dataDir: join(tmpdir(), 'bitbuddies-demo'), force: false, help: false,
  };
  const flags = args.values();
  for (const flag of flags) {
    const numberOption = numeric.get(flag);
    if (numberOption) {
      const [key, min, max, whole] = numberOption;
      const raw = flags.next().value;
      const value = Number(raw);
      if (!raw?.trim() || !Number.isFinite(value) || value < min || value > max) {
        throw new Error(`${flag}: expected a number between ${min} and ${max}`);
      }
      settings[key] = whole ? Math.round(value) : value;
    } else if (flag === '--start') {
      settings.startMin = startMinutes(flags.next().value);
    } else if (flag === '--date') {
      const date = flags.next().value;
      if (!isDayKey(date)) throw new Error('--date: use YYYY-MM-DD');
      settings.date = date;
    } else if (flag === '--data-dir') {
      const directory = flags.next().value;
      if (!directory) throw new Error('--data-dir: specify a directory');
      settings.dataDir = resolve(directory);
    } else if (flag === '--force') {
      settings.force = true;
    } else if (flag === '--help' || flag === '-h') {
      settings.help = true;
    } else {
      throw new Error(`unknown option: ${flag}`);
    }
  }
  return settings;
}

// The scenario is part of the demo contract. Each value is a fraction of the day and of peak occupancy.
const attendance = [
  [0, 0.2], [0.08, 0.6], [0.2, 1], [0.36, 0.85], [0.44, 0.35],
  [0.54, 0.55], [0.68, 1], [0.84, 0.75], [0.94, 0.2], [1, 0],
] as const;

export function sessionsAt(dayFraction: number, peak: number): number {
  const position = Math.min(1, Math.max(0, dayFraction));
  const upper = attendance.findIndex(([end], i) => i > 0 && !(position > end));
  if (upper < 1) return 0;
  const [start, first] = attendance[upper - 1];
  const [end, last] = attendance[upper];
  const progress = (position - start) / (end - start);
  return Math.round(peak * (first + (last - first) * progress));
}

class SyntheticArchive {
  readonly recordings = new Map<string, TimelineRecord[]>();
  private latest?: { date: string; keyframeAt: number; frame: TimelineFrame };

  capture(at: number, changed: boolean, demo: DemoSimulator): void {
    const date = dayKey(at);
    const previous = this.latest;
    const fullFrame = !previous || previous.date !== date || at >= previous.keyframeAt + keyframeInterval;
    if (!changed && !fullFrame) return;

    const frame = compactSnapshot(demo.snapshot(at), () => true);
    const rows = this.recordings.get(date) ?? [];
    if (!this.recordings.has(date)) this.recordings.set(date, rows);
    if (!previous || fullFrame) {
      rows.push(keyframeOf(frame, at, keyframeInterval, !previous));
      this.latest = { date, keyframeAt: at, frame };
    } else {
      const patch = diffFrames(previous.frame, frame);
      if (patch) rows.push({ ...patch, t: 'd', at });
      previous.frame = frame;
    }
  }

  finish(at: number, demo: DemoSimulator): void {
    this.capture(at, true, demo);
    this.recordings.get(dayKey(at))!.push({ t: 'end', at, reason: 'stop' });
  }
}

export interface DemoTimelineResult {
  files: string[];
  from: number;
  to: number;
}

export function generateDemoTimeline(settings: Omit<DemoTimelineOptions, 'help'>, stepMs = 500): DemoTimelineResult {
  const [year, month, day] = settings.date.split('-').map(Number);
  const from = new Date(year, month - 1, day, Math.floor(settings.startMin / 60), settings.startMin % 60).getTime();
  const to = from + settings.hours * hour;
  const directory = join(settings.dataDir, 'timeline');
  const files: string[] = [];
  const finalDay = dayKey(to);
  for (let date = dayKey(from); date <= finalDay; date = shiftDay(date, 1)) {
    const path = join(directory, date + '.jsonl');
    if (!settings.force && existsSync(path)) throw new Error(`${path} already exists (use --force to replace it)`);
    files.push(path);
  }

  const demo = new DemoSimulator({ seed: settings.seed, speed: settings.pace, sessions: 1 }, from);
  const archive = new SyntheticArchive();
  archive.capture(from, true, demo);
  for (let at = from; at <= to; at += stepMs) {
    demo.setSessions(sessionsAt((at - from) / (to - from), settings.sessions));
    archive.capture(at, demo.tick(at).changed, demo);
  }
  archive.finish(to, demo);

  mkdirSync(directory, { recursive: true });
  for (const [date, rows] of archive.recordings) {
    const ndjson = rows.map(row => JSON.stringify(row) + '\n').join('');
    writeFileSync(join(directory, date + '.jsonl'), ndjson, { flag: settings.force ? 'w' : 'wx', mode: 0o600 });
  }
  return { files, from, to };
}

function run(args: string[]): number {
  let settings: DemoTimelineOptions;
  try {
    settings = parseArgs(args);
  } catch (error) {
    console.error(`${(error as Error).message}\n\n${usage}`);
    return 2;
  }
  if (settings.help) {
    console.log(usage);
    return 0;
  }
  const started = Date.now();
  const { files, from, to } = generateDemoTimeline(settings);
  const hhmm = (at: number) => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const duration = ((Date.now() - started) / 1000).toFixed(1);
  console.log(`Fictitious timeline of ${settings.date}, ${hhmm(from)}–${hhmm(to)}, generated in ${duration} s:`);
  for (const file of files) console.log('  ' + file);
  console.log(`\nTo watch:\n  BITBUDDIES_DATA_DIR=${settings.dataDir} BITBUDDIES_TIMELINE=0 npm start\nThen open Timelapse in the top bar.`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    process.exitCode = run(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
