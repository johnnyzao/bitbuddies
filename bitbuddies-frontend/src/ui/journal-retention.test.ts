import { expect, it, vi } from 'vitest';
import type { FeedItem } from '../../../shared/types';
import { FeedLedger } from './feed-ledger';
import { parseDeliveries, workLine } from './delivery-feed';
import { entryTimeTitle } from './terminal-rows';
import { computeInsets, MIN_FREE } from './free-area-layout';
import { ViewportFocus } from './viewport-focus';

it('bounds retained journal owners to visible and pending rows while counting filtered arrivals independently', () => {
  const ledger = new FeedLedger(entry => entry.account);
  const row = (n: number, account: string): FeedItem => ({
    id: 'journal-' + n, agentId: 'actor-' + n, agentName: 'Iris', roomId: 'print', roomName: 'Print deck', account,
    activity: { id: 'work-' + n, at: 800 + n, text: 'Preparing page ' + n, kind: 'edit', icon: '…' },
  });
  const pinned = row(-1, 'editor');
  ledger.seed([pinned]);
  ledger.commit();
  for (let n = 0; n < 84; n++) ledger.append([row(n, n < 31 ? 'editor' : 'proof')]);
  const muted = ledger.view(['proof']);
  expect(muted.rows).toEqual([pinned]);
  expect(muted.latest).toBe(pinned);
  expect(muted.unseen).toBe(31);
  const active = ['present-before-any-event'];
  const retained = ledger.rememberAgents(active);
  expect(retained.size).toBe(52);
  expect(retained.has('actor-33')).toBe(false);
  expect(retained.has('actor-34')).toBe(true);
  expect(retained.has('actor--1')).toBe(true);
  ledger.commit();
  expect(ledger.rememberAgents(active).has('actor--1')).toBe(false);
  expect(ledger.view([]).rows.map(entry => entry.id)).toEqual(Array.from({ length: 50 }, (_, index) => 'journal-' + (34 + index)));
  expect(ledger.view([]).unseen).toBe(0);
});

it('does not expose malformed delivery payloads and distinguishes singular, plural and short work summaries', () => {
  expect(parseDeliveries(null)).toEqual([]);
  expect(parseDeliveries({ deliveries: 'not-an-array' })).toEqual([]);
  const at = 500_000;
  expect(workLine({ tools: 1, edited: 3, startedAt: at - 5 * 60_000, finishedAt: at })).toBe('1 step · 3 files changed · 5 min');
  expect(workLine({ tools: 2, edited: 0, startedAt: at - 40_000, finishedAt: at })).toBe('2 steps');
});

it('formats transcript entry timestamps in local calendar context without showing a date for a missing timestamp', () => {
  const today = new Date(2026, 4, 3, 12, 5, 23).getTime();
  const earlier = new Date(2026, 4, 2, 12, 5, 23).getTime();
  expect(entryTimeTitle(today, today)).toBe('12:05:23');
  expect(entryTimeTitle(earlier, today)).toMatch(/02.*12:05|12:05.*02/);
  expect(entryTimeTitle(NaN, today)).toBe('');
});

it('shares scarce desktop clearance between two panels and distinguishes room from agent focus', () => {
  const area = { vw: 540, vh: 290, topBottom: 80, sideRight: 288, drawerLeft: 221, drawerTop: 79,
    drawerSheet: false, feedOpenH: 240, feedClosedH: 34, feedMargin: 12 };
  const insets = computeInsets(area, { sidebar: true, feed: true, drawer: true, narrow: false });
  expect(insets.left).toBeGreaterThan(0);
  expect(insets.right).toBeGreaterThan(0);
  expect(area.vw - insets.left - insets.right).toBeGreaterThanOrEqual(MIN_FREE);
  expect(area.vh - insets.top - insets.bottom).toBeGreaterThanOrEqual(MIN_FREE);
  const focus = new ViewportFocus(vi.fn(), vi.fn());
  focus.set({ type: 'agent', id: 'studio' }, true);
  expect(focus.resolve({ type: 'agent', id: 'studio' })?.follow).toBe(true);
  expect(focus.resolve({ type: 'room', id: 'studio' })).toBeUndefined();
  expect(focus.resolve(null)).toBeUndefined();
});
