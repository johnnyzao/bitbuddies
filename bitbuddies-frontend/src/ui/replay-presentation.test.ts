import { afterEach, expect, it, vi } from 'vitest';
import { ReplayPresentation } from './replay-presentation';
import { officeElements } from './test-support/office-elements';

afterEach(() => vi.unstubAllGlobals());

it('projects archive mode on both surfaces and clears it once before reconnecting to live', () => {
  const { document } = officeElements();
  const office = document.createElement('main');
  const badge = document.createElement('span');
  const vignette = document.createElement('div');
  badge.hidden = vignette.hidden = true;
  const mode = new ReplayPresentation(office as unknown as HTMLElement, [badge, vignette] as unknown as HTMLElement[]);
  expect(mode.leave()).toBe(false);
  mode.enter();
  expect(office.classList.contains('is-replay')).toBe(true);
  expect(document.documentElement.classList.contains('is-replay')).toBe(true);
  expect(badge.hidden || vignette.hidden).toBe(false);
  mode.enter();
  expect(mode.leave()).toBe(true);
  expect(mode.leave()).toBe(false);
  expect(office.classList.contains('is-replay')).toBe(false);
  expect(document.documentElement.classList.contains('is-replay')).toBe(false);
  expect(badge.hidden && vignette.hidden).toBe(true);
});
