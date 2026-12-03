import { expect, it } from 'vitest';
import type { ShellJob } from '../../../../shared/types';
import { modeFor, shouldRun } from './behavior';
import {
  cobwebScale, formatShellAge, hourglassIcon, shellAgeKey, shellBubbleAlpha, shellBubbleText,
  shellLabel, shellStage, shellWaitSince, spinDir, spinPhase, yawnPhase,
} from './shell';

it.each([
  [1_199, 'hourglass'], [1_200, 'hourglass_flip'], [2_399, 'hourglass_flip'], [2_400, 'hourglass'],
] as const)('renders the waiting indicator at %s ms', (age, icon) => {
  expect(hourglassIcon(age + 12_000)).toBe(icon);
});

it.each([
  [539_999, 'restless', 0], [599_999, 'restless', 0], [1_199_999, 'cobweb', 1], [1_499_999, 'cobweb', 2],
  [28_800_000, 'nap', 2],
] as const)('chooses a stable waiting prop at %s ms just before the next stage', (age, expected, scale) => {
  expect(shellStage(age)).toBe(expected);
  expect(cobwebScale(age)).toBe(scale);
});

function motionWindows(phase: (age: number) => number, end: number) {
  const starts: number[] = [];
  let active = false;
  for (let age = 0; age < end; age += 50) {
    const next = phase(age) >= 0;
    if (next && !active) starts.push(age);
    active = next;
  }
  return starts;
}

it('keeps spins in the restless period and yawns in the cobweb period without synchronizing actors', () => {
  const spinA = (time: number) => spinPhase(time, 712);
  const spinB = (time: number) => spinPhase(time, 4_223);
  const spins = motionWindows(spinA, 700_000);
  expect(spins).toEqual(motionWindows(spinA, 700_000));
  expect(spins).not.toEqual(motionWindows(spinB, 700_000));
  expect(spins.length).toBeGreaterThanOrEqual(16);
  expect(spins.length).toBeLessThan(30);
  expect(spins[0]).toBeGreaterThanOrEqual(180_000);
  expect(spins[0]).toBeLessThan(185_000);
  expect(spins.at(-1)).toBeLessThan(600_000);
  for (let i = 1; i < spins.length; i++) {
    expect(spins[i] - spins[i - 1]).toBeGreaterThanOrEqual(14_950);
    expect(spins[i] - spins[i - 1]).toBeLessThanOrEqual(25_050);
  }
  expect(spinA(spins[0] + 750)).toBeGreaterThan(.9);
  expect(spinA(spins[0] + 850)).toBe(-1);
  expect([0, .25, .5, .75].map(phase => spinDir(phase, 'right'))).toEqual(['down', 'left', 'up', 'right']);
  expect(spinDir(-1, 'down')).toBe('down');

  const yawns = motionWindows(age => yawnPhase(age, 820), 1_800_000);
  expect(yawns.length).toBeGreaterThan(20);
  expect(yawns.length).toBeLessThan(55);
  expect(yawns[0]).toBeGreaterThanOrEqual(600_000);
  expect(yawns.at(-1)).toBeLessThan(1_500_000);
});

it('uses the command focus and fallback captions without letting a shell displace an approval', () => {
  const monitor: ShellJob = { id: 'check-press', startedAt: 6_000, background: true, label: '', kind: 'monitor' };
  const print: ShellJob = { id: 'print-sheet', startedAt: 12_000, background: false, label: '  Print sheet  ', kind: 'shell' };
  const agent = { kind: 'main' as const, now: 22_001, shells: [print, monitor] };
  const visible = { ...agent, statusSince: 7_000 };
  expect(shellWaitSince({ ...visible, status: 'working' })).toBe(print.startedAt);
  expect(shellWaitSince({ ...visible, status: 'shell' })).toBe(monitor.startedAt);
  expect(shellWaitSince({ ...visible, shells: [], status: 'shell' })).toBe(7_000);
  expect(shellLabel({ ...visible, status: 'working' })).toBe('Print sheet');
  expect(shellLabel({ ...visible, status: 'shell' })).toBe('Monitoring a process');
  expect(shellLabel({ status: 'shell', shells: [{ ...print, label: '\t' }] })).toBe('Background command');
  expect(shellLabel({ status: 'working' })).toBe('Terminal command');
  expect(modeFor('working', { ...agent, now: 22_000 })).toBe('work');
  expect(modeFor('working', agent)).toBe('shell');
  expect(modeFor('waiting', agent)).toBe('wait');
  expect(modeFor('shell', { ...agent, kind: 'sub' })).toBe('shell');
  expect(modeFor('shell', { ...agent, missing: true })).toBe('leave');
  expect([3, 19, 20, 21, 28].map(distance => shouldRun(distance, 'shell'))).toEqual([false, false, false, true, true]);
});

it('changes the waiting caption cache only when what the reader sees changes', () => {
  const times = [-10_000, 0, 900, 1_000, 1_999, 59_999, 60_000, 60_700, 119_999, 120_000,
    3_599_900, 3_600_000, 3_625_000, 5_279_999, 5_280_000, 7_200_000];
  const labels = times.map(formatShellAge);
  expect(labels).toEqual(['0 s', '0 s', '0 s', '1 s', '1 s', '59 s', '1 min', '1 min', '1 min', '2 min',
    '59 min', '1 h 00', '1 h 00', '1 h 27', '1 h 28', '2 h 00']);
  for (let i = 1; i < times.length; i++) {
    expect(shellAgeKey(times[i]) === shellAgeKey(times[i - 1])).toBe(labels[i] === labels[i - 1]);
  }
  expect(shellBubbleText('Print signatures', 5_280_000)).toBe('Print signatures · 1 h 28');
});

it('pulses the priority caption at admission and in actor-specific recurrence windows', () => {
  expect([-5, 550, 6_100, 28_000, 30_550, 34_100, 60_550].map(age => shellBubbleAlpha(age))).toEqual([0, 1, 0, 0, 1, 0, 1]);
  expect(shellBubbleAlpha(30_550, 8_500)).toBe(0);
  expect(shellBubbleAlpha(39_050, 8_500)).toBe(1);
  expect(shellBubbleAlpha(2_400_550)).toBe(1);
  let shown = 0;
  for (let age = 0; age < 480_000; age += 40) if (shellBubbleAlpha(age) > 0) shown += 40;
  expect(shown / 480_000).toBeGreaterThan(.12);
  expect(shown / 480_000).toBeLessThan(.16);
});
