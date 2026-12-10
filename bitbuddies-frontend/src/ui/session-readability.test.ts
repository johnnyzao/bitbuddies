import { describe, expect, it } from 'vitest';
import type { OfficeSnapshot } from '../../../shared/types';
import { filterSessions, formatSize, groupSessionsByDay, parseRecentSessions } from './history';
import { DEFAULT_PREFS, loadPrefs, PREFS_KEY, sanitizePrefs, savePrefs, worldOptionsFrom } from './prefs';
import { clampPercent, FIVE_HOURS_MS, formatElapsed, usageLevel, usageWindowView } from './format';
import { findMatches, stepMatch } from './termtools';
import { diffLineKind, previewText, showToolInput, splitToolTitle } from './terminal-preview';
import { ReleaseNotices, safeGithubUrl, versionInfo } from './release-state';

describe('saved office settings', () => {
  it('saves under the current key and round-trips the options consumed by the office', () => {
    const data = new Map<string, string>();
    const storage = { getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => { data.set(key, value); } };
    const prefs = { ...DEFAULT_PREFS, daylight: 'night', theme: 'halloween', sidebarOpen: false, hiddenAccounts: ['demo'] } as const;
    savePrefs(storage, { ...prefs, hiddenAccounts: [...prefs.hiddenAccounts] });
    expect([...data.keys()]).toEqual([PREFS_KEY]);
    const loaded = loadPrefs(storage);
    expect(loaded).toEqual(prefs);
    expect(worldOptionsFrom(loaded)).toEqual({
      showNames: prefs.showNames, bubbles: prefs.bubbles, liveliness: prefs.liveliness,
      daylight: 'night', theme: 'halloween', dayNight: true,
    });
    data.set(PREFS_KEY, '{bad-json');
    expect(loadPrefs(storage)).toEqual(DEFAULT_PREFS);
  });

  it('retains explicit choices while accepting the older stored day toggle', () => {
    const verified = sanitizePrefs({ dayNight: false, theme: '_bad_', bubbles: 'none', sound: true, feedOpen: 'off',
      hiddenAccounts: [true, ...Array.from({ length: 31 }, (_, i) => `account-${i}`)] });
    expect(verified).toMatchObject({ daylight: 'day', theme: 'auto', bubbles: 'none', sound: true, feedOpen: true });
    expect(verified.hiddenAccounts).toHaveLength(20);
    expect(verified.hiddenAccounts[0]).toBe('account-0');
    expect(sanitizePrefs({ dayNight: false, daylight: 'night' }).daylight).toBe('night');
  });

  it('still opens the office when the browser denies storage', () => {
    const unavailable = () => { throw new Error('Unavailable storage'); };
    const storage = { getItem: unavailable, setItem: unavailable };
    expect(loadPrefs(storage)).toEqual(DEFAULT_PREFS);
    expect(() => savePrefs(storage, DEFAULT_PREFS)).not.toThrow();
  });
});

describe('reopening sessions', () => {
  it('keeps confirmed file paths when a conversation is reopened from history', () => {
    const [closed, unchanged] = parseRecentSessions({ sessions: [
      { sessionId: 'closed', account: '.claude', lastAt: 20, changedFiles: ['src/note.txt', null, '', 'tests/note.txt'] },
      { sessionId: 'unchanged', account: '.claude', lastAt: 10 },
    ] });
    expect(closed.changedFiles).toEqual(['src/note.txt', 'tests/note.txt']);
    expect(unchanged.changedFiles).toBeUndefined();
  });

  it('normalizes labels, groups by a local midnight, and searches provider, project and account together', () => {
    const current = new Date(2026, 8, 24, 0, 2).getTime();
    const earlier = new Date(2026, 8, 23, 23, 58).getTime();
    const list = parseRecentSessions({ sessions: [
      { sessionId: 'earlier', account: 'other', lastAt: earlier, provider: 'unrecognized', agentId: 'old', open: false },
      { account: 'x', title: 'No id', lastAt: current },
      { sessionId: 'now', account: 'me', lastAt: current, provider: 'codex', project: 'Demonstração',
        title: 'Sessão da receção', size: 2_500, agentId: 'visible', open: true },
      { sessionId: 'broken', account: 'other', lastAt: '2026-09-24' },
    ] });
    expect(list.map(({ sessionId, provider, agentId }) => [sessionId, provider, agentId])).toEqual([
      ['now', 'codex', 'visible'], ['earlier', undefined, undefined],
    ]);
    expect(filterSessions(list, 'recECAo LiA CODEx', id => id === 'me' ? 'Lía' : id).map(row => row.sessionId)).toEqual(['now']);
    expect(groupSessionsByDay(list, current).map(group => group.sessions[0].sessionId)).toEqual(['now', 'earlier']);
    expect(list.map(row => formatSize(row.size))).toEqual(['2 KB', '1 KB']);
  });
});

describe('reading terminal output', () => {
  it('keeps the original terminal text while the excerpt respects both character and line budgets', () => {
    const body = ['Build report', 'A🌍B', 'Compile', 'Analyze', 'Save log', 'Archive'].join('\n');
    const preview = previewText(body, 3, 500);
    expect(preview).toEqual({ text: body, head: 'Build report\nA🌍B\nCompile', total: 6, hiddenLines: 3, collapsed: true });
    expect(previewText('a🌍b', 1, 2).head).toBe('a…');
    expect(previewText('a\nb', 1, 30).collapsed).toBe(false);
  });

  it('can find and highlight accented or decomposed names at original offsets', () => {
    const line = 'Évora, E\u0301VORA e Setúbal';
    const matches = findMatches(line, 'evora');
    expect(matches.map(([start, end]) => line.slice(start, end))).toEqual(['Évora', 'E\u0301VORA']);
    expect(stepMatch(1, matches.length, 1)).toBe(0);
    expect(stepMatch(0, matches.length, -1)).toBe(1);
  });

  it.each([['+ok', 'add'], ['-old', 'del'], ['@@ summary @@', 'hunk'], [' @ context', 'ctx']])(
    'classifies %s by its diff prefix', (line, type) => { expect(diffLineKind(line)).toBe(type); },
  );

  it('preserves a full tool argument without repeating a one-line command that is already visible', () => {
    expect(splitToolTitle('Check(project)')).toEqual({ name: 'Check', args: '(project)' });
    const title = 'Read output (report)';
    expect(splitToolTitle(title)).toEqual({ name: title, args: '' });
    expect(showToolInput({ title: '$ git status', input: 'git status', inputKind: 'command' })).toBe(false);
    expect(showToolInput({ title: '$ git status', input: 'git status\ngit log', inputKind: 'command' })).toBe(true);
  });
});

describe('visible quota and release state', () => {
  it.each([
    [25, 25, 'ok'], [-20, 0, 'ok'], [49, 49, 'ok'], [50, 50, 'warn'], [79, 79, 'warn'], [80, 80, 'crit'], [123, 100, 'crit'],
  ])('normalizes usage %s without shifting severity boundaries', (raw, percent, severity) => {
    expect(clampPercent(raw)).toBe(percent);
    expect(usageLevel(percent)).toBe(severity);
  });

  it('does not display stale quota percentages after a known or inferred renewal', () => {
    const read = 80_000;
    const quota = { utilization: 63, resetsAt: read + 500 };
    expect(usageWindowView(quota, read, read + 499, FIVE_HOURS_MS)?.pct).toBe(63);
    expect(usageWindowView(quota, read, read + 500, FIVE_HOURS_MS)).toMatchObject({
      pct: null,
      renewed: true,
      summary: expect.stringMatching(/^The limit reset at \d{2}:\d{2}\. Current usage is not available\.$/),
    });
    expect(usageWindowView({ utilization: 63 }, read, read + FIVE_HOURS_MS, FIVE_HOURS_MS)).toMatchObject({
      pct: null,
      renewed: true,
      summary: 'The limit reset after the last reading. Current usage is not available.',
    });
    expect(formatElapsed(3_599_000)).toBe('59:59');
    expect(formatElapsed(3_600_000)).toBe('1:00:00');
  });

  it('does not show a live release number for a mock or replay snapshot', () => {
    function snapshot(version: string): OfficeSnapshot {
      return { accounts: [], agents: [], rooms: [], rev: 1, serverTime: 0, meta: { demo: false, version, sources: [], startedAt: 0 } };
    }
    expect(versionInfo(snapshot('2.1.3'))?.version).toBe('2.1.3');
    expect(versionInfo(snapshot('demo'))).toBeNull();
    expect(versionInfo(snapshot('timelapse'))).toBeNull();
    const url = 'https://github.com/example/sample/releases/tag/v2.1.3';
    expect(safeGithubUrl(url)).toBe(url);
    expect(safeGithubUrl('https://example.test/download')).toBeUndefined();
    const notices = new ReleaseNotices();
    expect([notices.take('2.1.3', null), notices.take('2.1.3', null), notices.take('2.1.4', null)]).toEqual([true, false, true]);
  });
});
