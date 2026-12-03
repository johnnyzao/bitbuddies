import type { ActivityKind, AgentKind, AgentStatus, ShellJob } from '../../../../shared/types';
import type { ScreenMode } from '../../art/api';
import type { WorldOptions } from '../api';
import type { SpotDef } from '../layout/types';
import { foregroundWaiting } from './shell';

export type Mode = 'work' | 'wait' | 'idle' | 'shell' | 'deliver' | 'leave';

const statusModes: Readonly<Record<AgentStatus, Mode>> = {
  working: 'work', waiting: 'wait', idle: 'idle', shell: 'shell', done: 'idle', offline: 'leave',
};

export function modeFor(
  status: AgentStatus,
  agent: { kind: AgentKind; missing?: boolean; parentGone?: boolean; shells?: readonly ShellJob[]; now?: number },
): Mode {
  if (agent.missing) return 'leave';
  if (agent.kind === 'sub' && status !== 'offline') {
    if (status === 'done') return 'deliver';
    if (agent.parentGone) return 'leave';
  }
  const mode = statusModes[status];
  const pendingCommand = mode === 'work' && agent.now !== undefined && foregroundWaiting(agent.shells, agent.now);
  return pendingCommand ? 'shell' : mode;
}

const screenModes: Partial<Record<ActivityKind, ScreenMode>> = {
  edit: 'code', write: 'code', think: 'code',
  run: 'terminal', test: 'terminal', git: 'terminal',
  web: 'browser', browser: 'browser', mcp: 'browser', search: 'search',
  read: 'docs', respond: 'docs', compact: 'docs',
  plan: 'tasks', skill: 'tasks',
  communicate: 'chat', ask: 'chat', prompt: 'chat', delegate: 'chat',
  wait: 'alert', error: 'alert', done: 'idle',
};

export const screenModeFor = (kind: ActivityKind | undefined): ScreenMode =>
  kind === undefined ? 'code' : (screenModes[kind] ?? 'code');

const outings = {
  coffee: 18, water: 12, bathroom: 8, lounge: 12, pingpong: 9, talk: 13,
  window: 7, shelf: 6, stretch: 8, arcade: 5, snack: 5, mirror: 3, phone: 6, patio: 20,
};
export type IdleActivity = keyof typeof outings;
export const IDLE_WEIGHTS: Readonly<typeof outings> = Object.freeze(outings);
const itinerary = Object.keys(outings) as IdleActivity[];

export function pickIdleActivity(
  random: () => number,
  available: Partial<Record<IdleActivity, boolean>> = {},
  weights: Readonly<Record<IdleActivity, number>> = IDLE_WEIGHTS,
): IdleActivity | null {
  const ranges: Array<{ activity: IdleActivity; upper: number }> = [];
  let total = 0;
  for (const activity of itinerary) {
    if (available[activity] === false) continue;
    total += weights[activity];
    ranges.push({ activity, upper: total });
  }
  if (total <= 0) return null;
  const draw = total * random();
  return ranges.find(range => range.upper > draw)?.activity ?? null;
}

const waitWindow = { calm: [16, 26], normal: [6, 14], lively: [3, 7] } as const;

export function idleSitMs(random: () => number, liveliness: WorldOptions['liveliness']): number {
  const [offset, spread] = waitWindow[liveliness] ?? waitWindow.normal;
  return offset * 1000 + random() * (spread * 1000);
}

export const LONG_IDLE_MS = 600_000;

export const isLongIdle = (status: AgentStatus, since: number, now: number): boolean =>
  status === 'idle' && now > since + LONG_IDLE_MS;

const seatPriority: Partial<Record<SpotDef['kind'], number>> = { desk: 0, stool: 1, nook: 2, stand: 3 };

export function chooseSeat(spots: readonly SpotDef[], free: (id: string) => boolean, _kind: AgentKind): SpotDef | null {
  let nearest: SpotDef | null = null;
  let priority = Infinity;
  for (const spot of spots) {
    const tier = seatPriority[spot.kind];
    if (tier === undefined || tier > priority || !free(spot.id)) continue;
    if (tier === priority && (tier !== 0 || (spot.rank ?? 99) >= (nearest?.rank ?? 99))) continue;
    nearest = spot;
    priority = tier;
  }
  return nearest;
}

const runThreshold: Partial<Record<Mode, number>> = { wait: 2, work: 12, shell: 20 };

export const shouldRun = (tiles: number, mode: Mode): boolean => tiles > (runThreshold[mode] ?? Infinity);

export function isLastInRoom(
  room: string, except: string, characters: Iterable<{ id: string; roomId: string; leaving: boolean }>,
): boolean {
  for (const actor of characters) {
    if (actor.roomId === room && !actor.leaving && actor.id !== except) return false;
  }
  return true;
}

export function canDismantle(
  room: { listed: boolean; occupants: number; lightOn: boolean; dark: boolean; unlistedForMs: number }, delay: number,
): boolean {
  const vacant = room.occupants === 0;
  const powerOff = room.dark && !room.lightOn;
  const retired = !room.listed && room.unlistedForMs >= delay;
  return vacant && powerOff && retired;
}

// Hold each flash until the next cue, then interpolate the final change.
const switchOn = [[70, 0.75], [160, 0.1], [220, 0.9], [330, 0.25]] as const;
const switchOff = [[60, 0.55], [120, 0.95]] as const;

export function lightLevel(on: boolean, elapsed: number): number {
  for (const [cutoff, brightness] of on ? switchOn : switchOff) {
    if (elapsed < cutoff) return brightness;
  }
  return on
    ? Math.min(1, 0.25 + (elapsed - 330) / 220)
    : Math.max(0, 0.95 * ((600 - elapsed) / 480));
}
