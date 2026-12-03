import { describe, expect, it, vi } from 'vitest';
import { ReleaseProbe } from './about-release-view';

describe('About release panel', () => {
  it('allows one live check at a time and presents an offline failure without changing the last known release', async () => {
    let complete!: (ok: boolean) => void;
    const request = vi.fn(() => new Promise<boolean>(resolve => { complete = resolve; }));
    const repaint = vi.fn();
    const check = new ReleaseProbe(request, repaint);
    const reading = {
      version: '1.0.0', updates: { state: 'ok' as const, available: true, latest: '1.0.1',
        url: 'https://github.com/owner/repo/releases/tag/v1.0.1', repo: 'owner/repo' },
    };
    expect(await check.check(reading, false)).toBe(false);
    const now = check.check(reading, true);
    expect(check.read(reading, true, 0).status.tone).toBe('pending');
    expect(await check.check(reading, true)).toBe(false);
    complete(false);
    await now;
    expect(check.read(reading, true, 0)).toMatchObject({
      installed: 'v1.0.0', latest: '1.0.1', status: { tone: 'warn' },
      notes: reading.updates.url, repo: 'https://github.com/owner/repo',
    });
    expect(request).toHaveBeenCalledOnce();
    expect(repaint).toHaveBeenCalledTimes(2);
  });
});
