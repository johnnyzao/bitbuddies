import { describe, expect, it, vi } from 'vitest';
import { DeliveryFeed } from './delivery-feed';

const delivery = (id: string, finishedAt: number) => ({ id, finishedAt, headline: id, text: id, attachments: [] });
const envelope = (...rows: ReturnType<typeof delivery>[]) => Response.json({ deliveries: rows });

describe('delivery inbox', () => {
  it('joins ongoing fetches and suppresses notifications for the first read', async () => {
    const settled = vi.fn();
    const persist = vi.fn();
    const fetcher = vi.fn<typeof fetch>()
      .mockImplementationOnce(async () => envelope(delivery('first', 10)))
      .mockImplementationOnce(async () => envelope(delivery('new', 20), delivery('first', 10)));
    const feed = new DeliveryFeed({ mayRead: () => true, whenSettled: settled,
      readSeen: () => 0, writeSeen: persist, request: fetcher });

    const first = feed.refresh();
    expect(feed.refresh()).toBe(first);
    await first;
    expect(fetcher).toHaveBeenCalledOnce();
    expect(settled).toHaveBeenLastCalledWith([]);
    expect(persist).toHaveBeenCalledWith(10);
    expect(feed.find('first')?.id).toBe('first');

    await feed.refresh();
    expect(settled).toHaveBeenLastCalledWith([delivery('new', 20)]);
    expect(feed.seenAt).toBe(10);
    feed.markSeen();
    expect(persist).toHaveBeenLastCalledWith(20);
  });

  it('does not disclose cached results or commit pending responses after access is revoked', async () => {
    let allowed = true;
    let respond!: (result: Response) => void;
    const request = vi.fn<typeof fetch>().mockImplementationOnce(async () => envelope(delivery('cached', 10)))
      .mockImplementationOnce(() => new Promise(resolve => { respond = resolve; }));
    const whenSettled = vi.fn();
    const feed = new DeliveryFeed({ mayRead: () => allowed, whenSettled,
      readSeen: () => 10, writeSeen: vi.fn(), request });

    await feed.refresh();
    const pending = feed.refresh();
    await Promise.resolve();
    const signal = request.mock.calls[1][1]?.signal;
    allowed = false;
    feed.revoke();
    expect(signal?.aborted).toBe(true);
    expect(feed.find('cached')).toBeUndefined();
    respond(envelope(delivery('late', 20)));
    await pending;
    await feed.refresh();
    expect(feed.entries).toEqual([]);
    expect(whenSettled).toHaveBeenCalledOnce();
    expect(request).toHaveBeenCalledTimes(2);
  });
});
