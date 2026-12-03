import { describe, expect, it } from 'vitest';
import type { OfficeSnapshot, UpdateStatus } from '../../../shared/types';
import { releaseBadge, safeGithubUrl, updateStatusLine, versionChipTitle, versionInfo } from './release-state';

const now = Date.UTC(2026, 8, 24, 15, 30);
const install = '3.2.7';
const next = '4.0.1';
const releasePage = `https://github.com/fixture/office/releases/tag/v${next}`;
const receipt = (reading: Partial<UpdateStatus> = {}): UpdateStatus => ({
  state: 'ok', available: false, checkedAt: now - 7_200_000, ...reading,
});
const office = (version: string, updates?: UpdateStatus): OfficeSnapshot => ({
  rev: 18, serverTime: now, rooms: [], agents: [], accounts: [],
  meta: { demo: false, sources: [], startedAt: now - 600_000, version, updates },
});

describe('release readings presented to the office', () => {
  it('only carries version information from a real install, including development builds', () => {
    const report = receipt({ latest: next, available: true, url: releasePage });
    expect(versionInfo(office(install + '-dev.2', report))).toEqual({ version: install + '-dev.2', updates: report });
    for (const placeholder of ['demo', 'timelapse', '', '4.0', '4.x.1']) {
      expect(versionInfo(office(placeholder))).toBeNull();
    }
    expect(versionInfo(undefined)).toBeNull();
  });

  it('offers the reported release page only with the intended GitHub origin and protocol', () => {
    const rejected = [
      releasePage.replace('https:', 'http:'),
      releasePage.replace('.com/', '.com.example/'),
      releasePage.replace('github.com', 'github.com@fixture.invalid'),
      'https://github.com/',
      'https://github.com/a b',
      'javascript:1',
      undefined,
    ];
    expect(safeGithubUrl(releasePage)).toBe(releasePage);
    expect(rejected.map(safeGithubUrl)).toEqual(rejected.map(() => undefined));
  });

  it('distinguishes no release, a matching release and a local version ahead of the published one', () => {
    const interpretations = [
      [receipt(), /no published release/i],
      [receipt({ latest: install }), /on the latest version/i],
      [receipt({ latest: '2.9.8' }), /newer.*2\.9\.8/i],
    ] as const;
    for (const [report, meaning] of interpretations) {
      const state = updateStatusLine(install, report, now);
      expect(state.tone).toBe('ok');
      expect(state.text).toMatch(meaning);
      expect(state.text).toContain('2 h ago');
    }
    expect(versionChipTitle(install, receipt({ latest: install }), now)).toContain('2 h ago');
  });

  it('gives distinct feedback when disabled, misconfigured, in flight or unreachable', () => {
    const cases = [
      [undefined, 'off', /update checking is not enabled/i],
      [receipt({ state: 'off', repo: 'fixture/office' }), 'off', /BITBUDDIES_UPDATE_CHECK=0/],
      [receipt({ state: 'off' }), 'off', /package\.json/],
      [receipt({ state: 'pending' }), 'pending', /checking/i],
      [receipt({ state: 'error', error: 'network offline' }), 'warn', /network offline.*2 h ago/],
    ] as const;
    for (const [report, tone, explanation] of cases) {
      const state = updateStatusLine(install, report, now);
      expect(state.tone).toBe(tone);
      expect(state.text).toMatch(explanation);
    }
  });

  it('retains a known upgrade after a failed refresh without changing the displayed installed version', () => {
    const known = receipt({ latest: next, available: true, publishedAt: now - 3_600_000 });
    const update = updateStatusLine(install, known, now);
    expect(update.tone).toBe('new');
    expect(update.text).toMatch(/v4\.0\.1, released /);
    const failed = { ...known, state: 'error', error: 'connection expired' } as const;
    expect(updateStatusLine(install, failed, now)).toEqual({
      tone: 'new', text: expect.stringMatching(/4\.0\.1.*connection expired/),
    });
    expect(versionChipTitle(install, failed, now)).toMatch(/4\.0\.1.*v3\.2\.7/);
  });

  it('only marks the status and the settings affordance when an actionable upgrade is known', () => {
    expect(releaseBadge(office('demo'), now)).toEqual({ kind: 'absent' });
    expect(releaseBadge(office(install, receipt({ available: true })), now)).toMatchObject({
      kind: 'installed', caption: 'v' + install,
    });
    expect(releaseBadge(office(install, receipt({ available: true, latest: next })), now)).toMatchObject({
      kind: 'upgrade', description: expect.stringContaining(next),
    });
  });
});
