import { afterEach, expect, it, vi } from 'vitest';
import { dayKey, emptyFrame, keyframeOf } from '../../../shared/timeline';
import type { WorldPlayback } from '../world/api';
import type { UiContext } from './context';
import { TimelapsePlayer } from './timelapse';
import { fixtureElement, officeElements } from './test-support/office-elements';

const start = new Date(2026, 8, 24, 13, 30).getTime();
const day = dayKey(start);
const length = 240_000;

function prepare() {
  const { document, frame } = officeElements();
  const root = document.createElement('main');
  document.body.append(root);
  const store = { pushReplay: vi.fn(), stopReplay: vi.fn() };
  const world = { setPlayback: vi.fn<(playback: WorldPlayback | null) => void>() };
  const announce = vi.fn();
  let player: TimelapsePlayer;
  player = new TimelapsePlayer({ root, store, world, announce, invalidate: () => player.render() } as unknown as UiContext);
  const panel = fixtureElement(player.el);
  root.append(panel);
  return { player, panel, controls: (name: string) => panel.querySelector(name)!, document, frame, world, store, root, announce };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('plays a recorded office, jumps, pauses, changes speed by keyboard and explicitly returns to live', async () => {
  vi.useFakeTimers();
  const replay = emptyFrame();
  const actor = { id: 'fixture/worker', roomId: 'desk', account: 'fixture', name: 'Rita', status: 'working',
    kind: 'main', look: 'f', role: 'Main', statusSince: start, startedAt: start, seed: 11 } as const;
  replay.agents.set(actor.id, actor);
  replay.agents.set('demo:shadow', { ...actor, id: 'demo:shadow', demo: true, name: 'Tina' });
  const file = [keyframeOf(replay, start, 120_000), keyframeOf(replay, start + 120_000, 120_000),
    { t: 'end', at: start + length, reason: 'limit' }].map(value => JSON.stringify(value)).join('\n');
  const network = vi.fn<typeof fetch>(async url => url === '/api/timeline/days'
    ? Response.json({ recording: true, days: [{ day, from: start, to: start + length, bytes: file.length }] })
    : new Response(file));
  vi.stubGlobal('fetch', network);
  const { player, panel, controls, document, world, store, frame, root, announce } = prepare();
  await player.show();
  expect(panel.open).toBe(true);
  expect(root.classList.contains('is-replay')).toBe(true);
  expect(player.replayTime).toBe(start);
  expect(store.pushReplay.mock.calls.at(-1)?.[0].agents.map((row: { id: string }) => row.id)).toEqual([actor.id]);
  const play = controls('.ui-lapse__play');
  expect(play.getAttribute('aria-label')).toBe('Pause');
  frame(210);
  const ticked = player.replayTime!;
  expect(ticked).toBeGreaterThan(start);
  play.click();
  expect(world.setPlayback.mock.calls.at(-1)?.[0]?.scale()).toBe(0);
  frame(250);
  expect(player.replayTime).toBe(ticked);
  const range = controls('.ui-lapse__range');
  range.value = '120';
  range.dispatch('change');
  expect(player.replayTime).toBe(start + 120_000);
  controls('.ui-lapse__demo').click();
  expect(store.pushReplay.mock.calls.at(-1)?.[0].agents).toHaveLength(2);
  const radio = controls('.ui-lapse__speed').children;
  const selected = radio.find(button => button.getAttribute('aria-checked') === 'true')!;
  const pan = vi.fn();
  root.addEventListener('keydown', pan);
  const key = selected.dispatch('keydown', { key: 'ArrowRight' }, true);
  const faster = radio.find(button => button.textContent === '600×');
  expect(key.defaultPrevented).toBe(true);
  expect(pan).not.toHaveBeenCalled();
  expect(radio.filter(button => button.getAttribute('aria-checked') === 'true')).toEqual([faster]);
  expect(document.activeElement).toBe(faster);
  expect(controls('.ui-lapse__chart').chart.fillRect).toHaveBeenCalled();
  expect(controls('.ui-lapse__peak')).toBeDefined();
  controls('.ui-lapse__peak').click();
  expect(player.replayTime).toBe(start);
  range.value = '240'; range.dispatch('change');
  expect(fixtureElement(player.badge).querySelector('.ui-lapse-badge__note')?.textContent).toContain('daily limit');
  play.click();
  expect(player.replayTime).toBe(start);
  frame(100);
  expect(player.replayTime).toBe(start + 60_000);
  controls('.ui-lapse__live').click();
  expect(world.setPlayback).toHaveBeenLastCalledWith(null);
  expect(store.stopReplay).toHaveBeenCalledOnce();
  expect(root.classList.contains('is-replay')).toBe(false);
  expect(player.replayTime).toBeNull();
  expect(announce).toHaveBeenCalledWith('Back to the live office.');
  expect(network.mock.calls.map(([url]) => url)).toEqual(['/api/timeline/days', `/api/timeline/${day}`]);
});

it.each([true, false])('renders the empty recorded-day list while keeping live active (recording=%s)', async recording => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ recording, days: [] })));
  const { player, controls, store } = prepare();
  await player.show();
  expect(controls('.ui-lapse__play').disabled).toBe(true);
  expect(controls('.ui-lapse__msg').textContent).toContain(recording ? 'Nothing recorded yet' : 'Recording is off');
  expect(store.pushReplay).not.toHaveBeenCalled();
  player.close();
  expect(store.stopReplay).not.toHaveBeenCalled();
});

it('does not open a stale replay when the day list resolves after Escape', async () => {
  let settle!: (response: Response) => void;
  vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(resolve => { settle = resolve; })));
  const { player, panel, store, world } = prepare();
  const request = player.show();
  expect(panel.dispatch('keydown', { key: 'Escape' }).defaultPrevented).toBe(true);
  settle(Response.json({ recording: true, days: [{ day, from: start, to: start + length, bytes: 42 }] }));
  await request;
  expect(player.isOpen).toBe(false);
  expect(store.pushReplay).not.toHaveBeenCalled();
  expect(world.setPlayback).not.toHaveBeenCalled();
});
