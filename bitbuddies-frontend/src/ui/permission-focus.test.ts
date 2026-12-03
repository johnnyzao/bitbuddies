import { afterEach, expect, it, vi } from 'vitest';
import { PermissionFocus } from './permission-focus';
import { officeElements } from './test-support/office-elements';

afterEach(() => vi.unstubAllGlobals());

it('skips retired requests and forwards only the freshest focus request to the visible permission card', () => {
  const { document, frame } = officeElements();
  const card = document.createElement('section');
  document.body.append(card);
  const scrollIntoView = vi.fn();
  Object.assign(card, { scrollIntoView });
  const el = card as unknown as HTMLElement;
  const requests = new PermissionFocus();
  let matches = true;
  requests.request('first');
  requests.present('first', el, () => matches);
  requests.request('second');
  requests.present('second', el, () => matches);
  matches = false;
  frame(16);
  expect(scrollIntoView).not.toHaveBeenCalled();
  expect(document.activeElement).not.toBe(card);
  requests.request('second');
  requests.present('second', el, () => true);
  frame(16);
  expect(scrollIntoView).toHaveBeenCalledOnce();
  expect(document.activeElement).toBe(card);
});
