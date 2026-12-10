import { afterEach, describe, expect, it, vi } from 'vitest';
import { openPreviewTab, registeredPreviewLink } from './preview-client';

const address = 'https://office.local:4800/_bitbuddies/enter?t=one-use';
const registry = () => vi.fn<typeof fetch>()
  .mockResolvedValueOnce(Response.json({ previews: [{ id: 'my-page', target: 5173, port: 4800 }] }))
  .mockResolvedValueOnce(Response.json({ url: address }));

afterEach(() => vi.unstubAllGlobals());

describe('office preview links', () => {
  it.each(['localhost', '127.0.0.2', '[::1]'])('uses a fresh grant for the dev port on %s and keeps the route', async host => {
    const request = registry();
    const url = new URL(`http://${host}:5173/work?view=demo#part`);
    await expect(registeredPreviewLink(url, request)).resolves.toBe(address + '#part');
    expect(request.mock.calls.map(([path]) => path)).toEqual(['/api/previews', '/api/previews/my-page/link']);
    expect(request.mock.calls[1][1]).toMatchObject({
      method: 'POST', credentials: 'same-origin', body: JSON.stringify({ path: '/work?view=demo' }),
    });
  });

  it.each([5174, 4800])('never asks for a grant for unregistered port %s', async port => {
    const request = registry();
    await expect(registeredPreviewLink(new URL(`http://localhost:${port}/`), request)).resolves.toBeUndefined();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it.each([
    'https://example.test:5173/',
    'http://localhost.example.test:5173/',
    'http://localhost/',
    'http://someone@localhost:5173/',
    'http://localhost:5173//outside.test/',
  ])('does not request a preview for %s', async url => {
    const request = registry();
    await expect(registeredPreviewLink(new URL(url), request)).resolves.toBeUndefined();
    expect(request).not.toHaveBeenCalled();
  });

  it('detaches the new tab before navigation and closes it on missing or revoked access', async () => {
    const tab = { opener: {}, close: vi.fn(), location: { replace: vi.fn() } };
    vi.stubGlobal('open', vi.fn(() => tab));
    await expect(openPreviewTab(async () => {
      expect(tab.opener).toBeNull();
      return address;
    })).resolves.toBe(true);
    expect(tab.location.replace).toHaveBeenCalledExactlyOnceWith(address);
    await expect(openPreviewTab(async () => undefined)).resolves.toBe(false);
    await expect(openPreviewTab(async () => { throw new Error('forbidden'); })).rejects.toThrow('forbidden');
    expect(tab.close).toHaveBeenCalledTimes(2);
    expect(tab.location.replace).toHaveBeenCalledTimes(1);
  });
});
