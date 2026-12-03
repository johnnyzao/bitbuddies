import { describe, expect, it } from 'vitest';
import type { Activity, ShellJob } from '../../../../shared/types';
import { betFor, pickKind, rpsResult, type Gesture } from '../social/gathering';
import { bondBetween, personaFor } from '../social/persona';
import { START_COINS, TASK_REWARD, Wallets } from '../social/wallet';
import {
  cobwebScale, countShells, FOREGROUND_WAIT_MS, foregroundWaiting, formatShellAge,
  latestShellDone, oldestShell, SHELL_DONE_TOOL, shellAgeKey, shellBubbleAlpha, shellStage,
  spinPhase, yawnPhase,
} from './shell';

describe('office scenes for running commands', () => {
  it.each([
    [0, 'popcorn', 0], [179_999, 'popcorn', 0], [180_000, 'restless', 0],
    [600_000, 'cobweb', 1], [1_200_000, 'cobweb', 2], [1_500_000, 'nap', 2],
  ] as const)('uses the right animation and cobweb for age %s', (age, pose, scale) => {
    expect(shellStage(age)).toBe(pose);
    expect(cobwebScale(age)).toBe(scale);
  });

  it('distinguishes foreground waiting from an older background monitor', () => {
    const foreground: ShellJob = { id: 'command', label: 'Build', kind: 'shell', background: false, startedAt: 30_000 };
    const monitor: ShellJob = { id: 'watcher', label: 'Watch', kind: 'monitor', background: true, startedAt: 18_000 };
    expect(oldestShell([foreground, monitor], false)).toBe(monitor);
    expect(oldestShell([monitor, foreground], true)).toBe(foreground);
    expect(countShells([monitor, foreground], true)).toBe(1);
    expect(foregroundWaiting([monitor], 99_000)).toBe(false);
    expect(foregroundWaiting([foreground], 30_000 + FOREGROUND_WAIT_MS)).toBe(false);
    expect(foregroundWaiting([foreground], 30_001 + FOREGROUND_WAIT_MS)).toBe(true);
  });

  it('finds the last completion independently of how recent events were batched', () => {
    const activity = (at: number, tool: string): Activity => ({ id: `${at}`, at, tool, kind: 'read', icon: 'x', text: tool });
    const completion = activity(28, SHELL_DONE_TOOL);
    expect(latestShellDone({ recent: [completion, activity(12, SHELL_DONE_TOOL), activity(43, 'Read')],
      activity: activity(44, 'Search') })).toEqual(completion);
    expect(latestShellDone({ activity: activity(44, 'Read') })).toBeNull();
  });

  it('replays the same seeded motion and only shows the important bubble in its visible windows', () => {
    for (const [lo, hi] of [[0, 50_000], [180_000, 330_000], [605_000, 680_000], [1_520_000, 1_590_000]]) {
      const sample = Array.from({ length: 60 }, (_, i) => lo + i * (hi - lo) / 60);
      const read = () => sample.map(age => [spinPhase(age, 85), yawnPhase(age, 85)]);
      expect(read()).toEqual(read());
    }
    expect(shellBubbleAlpha(400)).toBe(1);
    expect(shellBubbleAlpha(7_000)).toBe(0);
    expect(shellBubbleAlpha(30_400)).toBe(1);
    expect(formatShellAge(3_926_000)).toBe('1 h 05');
    expect(shellAgeKey(3_926_000)).toBe(shellAgeKey(3_900_000));
  });
});

describe('local social outcomes', () => {
  it('never selects a closed activity and keeps the affinity symmetric across pairs', () => {
    for (let seed = 7; seed < 100; seed++) {
      const character = personaFor(seed);
      expect(character).toEqual(personaFor(seed));
      expect(bondBetween(seed, seed + 29)).toEqual(bondBetween(seed + 29, seed));
      expect(pickKind(() => .91, character, {})).toBeNull();
      expect(pickKind(() => .09, character, { pingpong: true })).toBe('pingpong');
      expect(betFor('rps', character, personaFor(seed + 6), 300, 3, null, () => .5)).toBeLessThanOrEqual(3);
      expect(betFor('rps', character, personaFor(seed + 6), 300, 0, null, () => .5)).toBe(0);
    }
  });

  it('covers all pairs of gestures with one draw and reversed winners', () => {
    const gestures: Gesture[] = ['paper', 'scissors', 'rock'];
    for (const first of gestures) for (const second of gestures) {
      if (first === second) expect(rpsResult(first, second)).toBe(0);
      else expect([rpsResult(first, second), rpsResult(second, first)].sort()).toEqual([1, 2]);
    }
  });

  it('does not pay a task twice, mint coins on transfer, or mix an archived wallet into the office', () => {
    const wallets = new Wallets(null);
    const host = { id: 'local:host', kind: 'main' as const, name: 'Rita', tasks: [] };
    const winner = { id: 'local:guest', kind: 'sub' as const, name: 'Silas', tasks: [] };
    const archived = { ...host, id: 'world:archived' };
    for (const agent of [host, winner, archived]) wallets.ensure(agent, 200);
    const task = { id: '5', status: 'completed' as const, title: 'Review UI' };
    expect(wallets.observe({ ...host, tasks: [task] }, 800)).toBe(TASK_REWARD);
    expect(wallets.observe({ ...host, tasks: [task] }, 900)).toBe(0);
    const before = wallets.coins(host.id) + wallets.coins(winner.id);
    expect(wallets.transfer(host.id, winner.id, 5000, 'x', 'friendly match', 1200)).toBe(START_COINS.main + TASK_REWARD);
    expect(wallets.coins(host.id)).toBe(0);
    expect(wallets.coins(winner.id)).toBe(before);
    expect(wallets.transfer(archived.id, winner.id, 20, 'x', 'old replay', 1300)).toBe(0);
  });
});
