import { expect, it, vi } from 'vitest';
import { OfficePanels } from './office-panels';

it('keeps the empty office collapsed without replacing desktop preferences', () => {
  const save = vi.fn();
  const panels = new OfficePanels({ sidebar: true, feed: false }, true);
  expect(panels.isOpen('sidebar')).toBe(false);
  expect(panels.isOpen('feed')).toBe(false);
  expect(panels.toggle('feed', undefined, save)).toBe(true);
  expect(panels.setCompact(true)).toBe(false);
  expect(panels.isOpen('feed')).toBe(true);
  expect(save).not.toHaveBeenCalled();

  expect(panels.setCompact(false)).toBe(true);
  expect(panels.isOpen('sidebar')).toBe(true);
  expect(panels.isOpen('feed')).toBe(false);
  expect(panels.toggle('feed', true, save)).toBe(true);
  expect(save).toHaveBeenCalledExactlyOnceWith(true);

  expect(panels.setCompact(true)).toBe(true);
  expect(panels.isOpen('feed')).toBe(false);
});
