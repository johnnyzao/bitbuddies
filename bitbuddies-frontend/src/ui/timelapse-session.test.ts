import { describe, expect, it, vi } from 'vitest';
import type { TimelineRecord } from '../../../shared/timeline';
import { TimelineCursor, TimelapseSession } from './timelapse-session';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const task = new Promise<T>(res => { resolve = res; });
  return { task, resolve };
}
const first = '2026-12-01';
const second = '2026-12-02';
const dates = vi.fn(async () => ({ days: [], recording: true }));

describe('recorded day selection', () => {
  it('only publishes the last selection and reuses a day already read this session', async () => {
    const old = deferred<TimelineRecord[]>();
    const newer = deferred<TimelineRecord[]>();
    const readDay = vi.fn((day: string) => day === first ? old.task : newer.task);
    const session = new TimelapseSession({ dates, openDay: readDay });
    await session.open();
    const loading = vi.fn();
    const a = session.select(first, loading);
    const b = session.select(second, loading);
    newer.resolve([]);
    expect(await b).toMatchObject({ kind: 'ready', replay: { day: second } });
    old.resolve([]);
    expect(await a).toBeUndefined();
    expect(await session.select(first, loading)).toMatchObject({ kind: 'ready', replay: { day: first } });
    expect(readDay).toHaveBeenCalledTimes(2);
    expect(loading).toHaveBeenCalledTimes(2);
  });

  it('closing aborts the previous request and isolates it from a reopened player', async () => {
    const old = deferred<TimelineRecord[]>();
    const openDay = vi.fn<(day: string, signal?: AbortSignal) => Promise<TimelineRecord[]>>()
      .mockReturnValueOnce(old.task).mockResolvedValueOnce([]);
    const session = new TimelapseSession({ dates, openDay });
    const edition = await session.open();
    const outstanding = session.select(first, vi.fn());
    session.close();
    expect(openDay.mock.calls[0][1]?.aborted).toBe(true);
    expect(edition.applies()).toBe(false);
    await session.open();
    const latest = await session.select(first, vi.fn());
    expect(latest?.applies()).toBe(true);
    old.resolve([]);
    expect(await outstanding).toBeUndefined();
    expect(openDay).toHaveBeenCalledTimes(2);
  });
});

describe('timelapse cursor', () => {
  it('caps the frames after a background tab and always emits the last frame', () => {
    const cursor = new TimelineCursor();
    cursor.move(100, 1_000, 30_000, 1_000);
    cursor.start(1_000);
    expect(cursor.time).toBe(1_000);
    expect(cursor.frame(1_100, 60, 30_000)).toEqual({ publish: false, ended: false });
    expect(cursor.time).toBe(7_000);
    expect(cursor.frame(10_000, 60, 30_000)).toEqual({ publish: true, ended: false });
    expect(cursor.time).toBe(22_000);
    expect(cursor.frame(10_100, 180, 30_000)).toEqual({ publish: true, ended: true });
    expect(cursor.time).toBe(30_000);
  });
});
