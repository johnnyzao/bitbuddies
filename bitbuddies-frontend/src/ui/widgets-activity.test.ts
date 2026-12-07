import { afterEach, expect, it, vi } from 'vitest';
import { activityIcon, iconFrames, iconPixels, presenceIconRef } from './circuit-icons';
import { paintAgentPresence } from './agent-presence';
import { DONE_SEAL_MS, DONE_SEAL_ROWS, donePose } from './done-seal';
import { officeElements } from './test-support/office-elements';
import { createActivityLine, updateActivityLine } from './widgets';

afterEach(() => vi.unstubAllGlobals());

const done = (id: string, at: number) => ({ id, kind: 'done' as const, icon: '?', text: 'Turn completed', at });

it('stamps the approved seal on a fresh finished turn, whatever glyph the source recorded', () => {
  officeElements();
  const line = createActivityLine();
  updateActivityLine(line, done('turn-1', Date.now()));
  expect(line.classList.contains('is-done')).toBe(true);
  expect(line.classList.contains('is-done-stamp')).toBe(true);
  expect(line.querySelector('.ui-done-seal')).not.toBeNull();
  expect(line.querySelector('.ui-activity__icon')?.textContent).toBe('');

  updateActivityLine(line, { id: 'read', kind: 'read', icon: '📖', text: 'Reading', at: Date.now() });
  expect(line.classList.contains('is-done')).toBe(false);
  expect(line.classList.contains('is-done-stamp')).toBe(false);
  expect(line.querySelector('.ui-done-seal')).toBeNull();
  const icon = line.querySelector<HTMLElement>('.ui-activity__icon')!;
  expect(icon.textContent).toBe('');
  expect(icon.dataset.icon).toBe('activity:read');
  expect(icon.classList.contains('ui-px-sprite')).toBe(true);
});

it('maps every recorded emoji of the Circuit inventory to an approved icon and keeps unknown glyphs as text', () => {
  const glyphs = ['💬', '✍️', '📖', '📝', '🔎', '👥', '❓', '⚙️', '🔧', '⏳', '✅', '❌', '🛑', '🔐', '🔓', '🔒', '🎉', '🚀', '🚨', '·'];
  for (const glyph of glyphs) expect(activityIcon(glyph), glyph).toBeDefined();
  expect(activityIcon('⚙️')).toEqual(['activity', 'run']);
  expect(activityIcon('⏳')).toEqual(['states', 'hourglass']);
  expect(activityIcon('🧠', 'write')).toEqual(['activity', 'edit']);
  expect(activityIcon('🧠', 'think')).toBeUndefined();

  officeElements();
  const line = createActivityLine();
  updateActivityLine(line, { id: 'think', kind: 'think', icon: '🧠', text: 'Thinking', at: Date.now() });
  const icon = line.querySelector<HTMLElement>('.ui-activity__icon')!;
  expect(icon.textContent).toBe('🧠');
  expect(icon.classList.contains('ui-px-sprite')).toBe(false);
});

it('shows a static three-dot icon while waiting for instructions without an activity', () => {
  officeElements();
  const line = createActivityLine();
  updateActivityLine(line, undefined, 'Waiting for instructions');
  const icon = line.querySelector<HTMLElement>('.ui-activity__icon');
  expect(line.textContent).toContain('Waiting for instructions');
  expect(icon?.dataset.icon).toBe('activity:blank');
  expect(iconFrames('activity', 'blank')).toBe(1);
  const pixels = iconPixels('activity', 'blank');
  expect(pixels).toHaveLength(16 * 16);
  const rows = Array.from({ length: 16 }, (_, y) =>
    pixels.slice(y * 16, (y + 1) * 16).map(color => color ? '#' : '.').join(''));
  expect(rows.slice(6, 10)).toEqual([
    '..##...##...##..',
    '.####.####.####.',
    '.####.####.####.',
    '..##...##...##..',
  ]);
  expect(pixels.filter(Boolean)).toHaveLength(36);
});

it('paints a distinct presence lamp for each agent state', () => {
  const states = ['working', 'waiting', 'shell', 'idle', 'done', 'offline'] as const;
  expect(new Set(states.map(state => presenceIconRef(state)[1])).size).toBe(states.length);
  officeElements();
  const dot = document.createElement('span');
  paintAgentPresence(dot, 'shell');
  expect(dot.dataset.icon).toBe('presence:shell');
  expect(dot.classList.contains('is-shell')).toBe(true);
});

it('shows an older finished turn at rest instead of replaying the stamp', () => {
  officeElements();
  const line = createActivityLine();
  updateActivityLine(line, done('turn-old', Date.now() - 60_000));
  expect(line.querySelector('.ui-done-seal')).not.toBeNull();
  expect(line.classList.contains('is-done-stamp')).toBe(false);
});

it('drops, squashes on contact and settles on the resting seal', () => {
  expect(donePose(0).dy).toBe(-5);
  expect(donePose(180).rows.length).toBe(DONE_SEAL_ROWS - 1);
  expect(donePose(260).dy).toBe(-1);
  expect(donePose(DONE_SEAL_MS)).toMatchObject({ dy: 0, alpha: 1 });
  expect(donePose(DONE_SEAL_MS).rows.length).toBe(DONE_SEAL_ROWS);
});
