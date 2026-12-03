import { describe, expect, it, vi } from 'vitest';
import { DictationTransport } from './dictation-transport';

describe('dictation transport', () => {
  it('sends one binary recording, then follows only its own job', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(Response.json({ status: 'queued', id: 'my/test' }))
      .mockResolvedValueOnce(Response.json({ status: 'sent', id: 'my/test' }))
      .mockResolvedValueOnce(Response.json({ status: 'done', text: 'olá', lang: 'pt' }));
    const blob = new Blob([new Uint8Array([0, 128, 255])], { type: 'audio/webm;codecs=opus' });
    expect(await new DictationTransport(fetch).submit(blob)).toEqual({ text: 'olá', lang: 'pt' });
    expect(fetch.mock.calls.map(([url, opts]) => [url, opts?.method ?? 'GET'])).toEqual([
      ['/api/dictation', 'POST'], ['/api/dictation/my%2Ftest', 'GET'], ['/api/dictation/my%2Ftest', 'GET'],
    ]);
    expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))).toEqual({ type: 'audio/webm', data: 'AID/' });
  });

  it('shares the capability probe and refreshes it after expiration', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(Response.json({ available: true }))
      .mockResolvedValueOnce(Response.json({ available: false }));
    const voice = new DictationTransport(fetch);
    const first = voice.available(12);
    expect(voice.available(30_011)).toBe(first);
    expect(await first).toBe(true);
    expect(await voice.available(30_012)).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('expires a stalled result read without uploading again', async () => {
    vi.useFakeTimers();
    try {
      const fetch = vi.fn<typeof globalThis.fetch>()
        .mockResolvedValueOnce(Response.json({ status: 'queued', id: 'test' }))
        .mockImplementationOnce((_url, init) => new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true });
        }));
      const blob = new Blob(['synthetic'], { type: 'audio/ogg' });
      const outcome = expect(new DictationTransport(fetch).submit(blob)).rejects.toThrow();
      await vi.advanceTimersByTimeAsync(150_000);
      await outcome;
      expect(fetch).toHaveBeenCalledTimes(2);
      expect(fetch.mock.calls[1]?.[1]?.signal?.aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
