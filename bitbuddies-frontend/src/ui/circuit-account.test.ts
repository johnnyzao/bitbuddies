import { describe, expect, it, vi } from 'vitest';
import { requestCircuitAccount, saveCircuitAccountAppearance } from './circuit-account';

describe('office Circuit account', () => {
  it('checks status and signs out through the existing account endpoint', async () => {
    const request = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ state: 'signed_in', profile: { name: 'Aurora', id: 'secret' } }))
      .mockResolvedValueOnce(Response.json({ state: 'signed_out' }));

    expect(await requestCircuitAccount('status', request)).toEqual({ state: 'signed_in', name: 'Aurora' });
    expect(await requestCircuitAccount('logout', request)).toEqual({ state: 'signed_out' });
    expect(request.mock.calls.map(([url, init]) => [url, init?.method, init?.body])).toEqual([
      ['/api/circuit/account', 'POST', '{"action":"status"}'],
      ['/api/circuit/account', 'POST', '{"action":"logout"}'],
    ]);
  });

  it('does not report a signed-out state on transport or server failure', async () => {
    const request = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ state: 'signed_out' }, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ state: 'unavailable' }))
      .mockRejectedValueOnce(new Error('unreachable'));

    for (let attempt = 0; attempt < 3; attempt++) {
      expect(await requestCircuitAccount('logout', request)).toBeUndefined();
    }
  });

  it('uses the account state without an invalid profile name', async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ state: 'signed_in', profile: { name: [] } }));
    expect(await requestCircuitAccount('status', request)).toEqual({ state: 'signed_in' });
  });

  it('returns appearance and wardrobe on status and persists updates via save_appearance', async () => {
    const appearance = { look: 'f', top: '#147377' };
    const wardrobe = [{ name: 'Office day', appearance }, null];
    const request = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({
        state: 'signed_in',
        profile: { name: 'Aurora', id: 'u-1', appearance, wardrobe },
      }))
      .mockResolvedValueOnce(Response.json({
        state: 'signed_in',
        profile: { name: 'Aurora', id: 'u-1', appearance, wardrobe },
      }))
      .mockResolvedValueOnce(Response.json({ state: 'test_credential' }));

    expect(await requestCircuitAccount('status', request)).toEqual({
      state: 'signed_in',
      name: 'Aurora',
      appearance,
      wardrobe,
    });
    expect(await saveCircuitAccountAppearance({ appearance, wardrobe }, request)).toEqual({
      state: 'signed_in',
      name: 'Aurora',
      appearance,
      wardrobe,
    });
    expect(await saveCircuitAccountAppearance({ appearance }, request)).toEqual({
      state: 'test_credential',
    });
    expect(request.mock.calls[1]?.[0]).toBe('/api/circuit/account');
    expect(request.mock.calls[1]?.[1]?.body).toBe(JSON.stringify({
      action: 'save_appearance',
      appearance,
      wardrobe,
    }));
  });
});
