import { expect, it } from 'vitest';
import { officePerspective } from './office-perspective';

it('releases the maintained focus before executing each camera gesture', () => {
  const events: Array<string | number> = [];
  const view = officePerspective({
    cancelFocus: () => events.push('release'), overview: () => events.push('overview'),
    zoom: factor => events.push(factor), replayOpen: () => false, terminalOpen: () => false,
    closeLiveTerminal() {}, toggleReplay() {},
  });
  view.apply('zoomIn');
  view.apply('zoomOut');
  view.apply('overview');
  expect(events).toEqual(['release', 1.25, 'release', 0.8, 'release', 'overview']);
});

it('closes a live transcript before entering replay but leaves it alone when exiting or already closed', () => {
  let playing = false;
  let terminal = true;
  const events: string[] = [];
  const view = officePerspective({
    cancelFocus() {}, overview() {}, zoom() {}, replayOpen: () => playing,
    terminalOpen: () => terminal,
    closeLiveTerminal() { terminal = false; events.push('close'); },
    toggleReplay() { playing = !playing; events.push(playing ? 'show replay' : 'show live'); },
  });
  view.toggleReplay();
  expect(view.replayOpen()).toBe(true);
  terminal = true;
  view.toggleReplay();
  expect(view.replayOpen()).toBe(false);
  terminal = false;
  view.toggleReplay();
  expect(events).toEqual(['close', 'show replay', 'show live', 'show replay']);
});
