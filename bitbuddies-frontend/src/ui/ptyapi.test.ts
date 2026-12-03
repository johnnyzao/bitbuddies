import { afterEach, describe, expect, it, vi } from 'vitest';
import { takeoverAgent } from './ptyapi';

afterEach(() => vi.unstubAllGlobals());

describe('PTY handoff receipt', () => {
  it('uses the original agent ID and returns the integrated terminal from the server', async () => {
    const info = {
      id: 'terminal', pid: 432, cwd: '/fixture', account: '.claude-fixture',
      agentId: '.claude-fixture:432', fromAgent: '.claude-fixture:12', resumed: 'synthetic', startedAt: 12,
    };
    const fetch = vi.fn().mockResolvedValue(Response.json(info, { status: 201 }));
    vi.stubGlobal('fetch', fetch);
    expect(await takeoverAgent(info.fromAgent)).toEqual(info);
    expect(fetch).toHaveBeenCalledWith('/api/agents/.claude-fixture%3A12/takeover', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ cols: 120, rows: 32 }),
    }));
  });

  it('does not open a stream from a broken success or hide the server refusal', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(Response.json({ id: 'partial' }, { status: 201 }))
      .mockResolvedValueOnce(Response.json({ error: 'session changed' }, { status: 409 })));
    await expect(takeoverAgent('source')).resolves.toBeUndefined();
    await expect(takeoverAgent('source')).rejects.toThrow('session changed');
  });
});
