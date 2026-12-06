import { afterEach, expect, it, vi } from 'vitest';
import { DONE_SEAL_MS, donePose } from './done-seal';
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
  expect(line.querySelector('.ui-activity__icon')?.textContent).toBe('📖');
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
  expect(donePose(180).rows.length).toBe(11);
  expect(donePose(260).dy).toBe(-1);
  expect(donePose(DONE_SEAL_MS)).toMatchObject({ dy: 0, alpha: 1 });
  expect(donePose(DONE_SEAL_MS).rows.length).toBe(12);
});
