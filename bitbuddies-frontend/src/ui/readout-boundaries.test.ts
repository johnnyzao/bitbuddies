import { expect, it } from 'vitest';
import type { TerminalEntry } from '../../../shared/types';
import {
  calendarDayDiff, clampPercent, compactDuration, formatCountdown, formatDuration, formatElapsed, formatInt,
  formatResetAt, formatTokens, formatUSD, normalizeSearch, permissionLabel, plural, relativeTime, shortPath,
  usageWindowView, WEEK_MS,
} from './format';
import { filterSessions, formatSize, groupSessionsByDay, parseRecentSessions } from './history';
import { findMatches, foldQuery, copyTextOf, stepMatch } from './termtools';
import { moreLabel, splitPreview } from './terminal-preview';

it('changes relative and compact labels at unit boundaries without rounding into the next unit', () => {
  const anchor = 300_000_000;
  expect([4_999, 5_000, 59_999, 60_000, 3_600_000, 86_400_000, -500, NaN].map(age => relativeTime(anchor - age, anchor)))
    .toEqual(['now', '5 s ago', '59 s ago', '1 min ago', '1 h ago', '1 d ago', 'now', 'now']);
  const duration = 3_600_000 + 7 * 60_000;
  expect(formatDuration(duration)).toBe('1 h 7 min');
  expect(compactDuration(duration)).toBe('1h07');
  expect(formatElapsed(duration + 19_000)).toBe('1:07:19');
  expect(formatElapsed(86400_000 + duration)).toBe('1 d 1 h');
  expect([NaN, -80, 3999].map(formatElapsed)).toEqual(['0:00', '0:00', '0:03']);
  expect([0, 20_000, duration].map(ms => formatCountdown(anchor + ms, anchor)))
    .toEqual(['now', 'in less than 1 min', 'in 1 h 7 min']);
});

it('uses the consumer calendar for renewal date labels across midnight and shows a countdown only for the near window', () => {
  const now = new Date(2026, 6, 31, 23, 55).getTime();
  const after = new Date(2026, 7, 1, 0, 12).getTime();
  const later = new Date(2026, 7, 3, 10, 4).getTime();
  expect(calendarDayDiff(after, now)).toBe(1);
  expect(formatResetAt(now, now)).toBe('');
  expect(formatResetAt(now - 8_000, now)).toBe('');
  expect(formatResetAt(now + 3 * 60_000, now)).toBe('at 23:58');
  expect(formatResetAt(after, now)).toBe('tomorrow at 00:12');
  expect(formatResetAt(later, now)).toMatch(/Mon.*10:04/i);
  const quota = (resetsAt: number) => usageWindowView({ utilization: 17.7, resetsAt }, now, now, WEEK_MS);
  expect(quota(after)).toMatchObject({ pct: 18, reset: 'in 17 min', resetShort: '17min', summary: expect.stringContaining('tomorrow at 00:12') });
  expect(quota(later)?.reset).toMatch(/Mon.*10:04/i);
});

it('keeps locale-dependent numeric conventions and gives unknown permission names back without guessing', () => {
  const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
  expect(formatInt(932_617)).toBe(number.format(932_617));
  expect(formatUSD(72.31)).toBe(new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(72.31).replaceAll('\u00a0', ' '));
  expect([-12, 513, 2390, 4_300_000].map(formatTokens)).toEqual(['0', '513', '2.4 k', '4.3 M']);
  expect([1, 2].map(n => plural(n, 'record', 'records'))).toEqual(['1 record', '2 records']);
  expect([Infinity, undefined, 51.6].map(clampPercent)).toEqual([0, 0, 52]);
  expect(normalizeSearch('  CAFÉ Évora ')).toBe('cafe evora');
  expect(permissionLabel('plan')).toMatch(/plan/i);
  expect(permissionLabel('studioOnly')).toBe('studioOnly');
  expect(['/home/lia/drafts', 'E:\\Users\\lia\\drafts', '/srv/drafts'].map(shortPath)).toEqual(['~/drafts', '~\\drafts', '/srv/drafts']);
});

it('groups only valid historical sessions with local-day labels and stable recency inside the day', () => {
  const day = (offset: number, hour: number) => new Date(2026, 0, 1 + offset, hour).getTime();
  const records = [
    { sessionId: 'old', account: 'lab', lastAt: day(-3, 13), projectDir: '-fixtures-Atlas' },
    { sessionId: 'new', account: 'studio', lastAt: day(0, 7), size: 2.7 * 1024 ** 2, title: 'Café notes' },
    { sessionId: 'latest', account: 'lab', lastAt: day(0, 12), agentId: 'gone', open: false },
    { sessionId: 'overnight', account: 'lab', lastAt: day(-1, 23), agentId: 'desk', open: true },
    { sessionId: 'unowned', lastAt: day(0, 10) }, null, 'invalid',
  ];
  const parsed = parseRecentSessions({ sessions: records });
  const groups = groupSessionsByDay(parsed, day(0, 14));
  expect(groups.map(group => group.sessions.map(row => row.sessionId))).toEqual([['latest', 'new'], ['overnight'], ['old']]);
  expect(groups.map(({ label }) => label)).toEqual(['Today', 'Yesterday', expect.stringMatching(/Dec 29/i)]);
  expect(parsed[0].agentId).toBeUndefined();
  expect(parsed[2].agentId).toBe('desk');
  expect(filterSessions(parsed, 'cafe studio').map(row => row.sessionId)).toEqual(['new']);
  expect(filterSessions(parsed, 'atlas', id => id).map(row => row.sessionId)).toEqual(['old']);
  expect(filterSessions(parsed, 'cafe lab')).toEqual([]);
  expect(filterSessions(parsed, '  ')).toEqual(parsed);
  expect(groupSessionsByDay([], day(0, 14))).toEqual([]);
  expect(parseRecentSessions({ sessions: 'invalid' })).toEqual([]);
  expect(formatSize(parsed[1].size)).toBe('2,7 MB');
});

it('keeps the collapsed tail searchable and preserves exact displayed offsets and clipboard text', () => {
  const body = '🪶RÉRÉRÉ\nLater note\nResult\nArchive';
  const split = splitPreview(body + '\n ', 1, 9);
  expect(split.text).toBe(body);
  expect(split.text.slice(0, split.headEnd)).toBe('🪶RÉRÉRÉ');
  expect(split.text.slice(split.headEnd)).toContain('Later note');
  expect([0, 1, 3].map(moreLabel)).toEqual(['… show all', '… +1 line', '… +3 lines']);
  const hits = findMatches(body, foldQuery('réRé'));
  expect(hits).toEqual([[2, 6]]);
  expect(findMatches(body, foldQuery('   '))).toEqual([]);
  expect([stepMatch(-1, 4, -1), stepMatch(-1, 4, 1), stepMatch(-1, 0, 1)]).toEqual([3, 0, -1]);
  const entries: TerminalEntry[] = [
    { id: 'one', at: 1, kind: 'user', text: 'Review the draft. ' },
    { id: 'two', at: 2, kind: 'assistant', text: 'Ready for review.\n' },
    { id: 'three', at: 3, kind: 'tool', tool: 'Read', title: 'Read(agenda.md)' },
    { id: 'four', at: 4, kind: 'result', toolUseId: 'three', text: 'Room 21\n' },
    { id: 'five', at: 5, kind: 'system', text: 'Archived', detail: 'Studio copy ' },
  ];
  expect(entries.map(copyTextOf)).toEqual(['Review the draft.', 'Ready for review.', 'Read(agenda.md)', 'Room 21', 'Archived\nStudio copy']);
});
