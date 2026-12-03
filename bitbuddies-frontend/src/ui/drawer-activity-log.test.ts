import { describe, expect, it, vi } from 'vitest';
import type { Activity } from '../../../shared/types';
import { DrawerActivityLog } from './drawer-activity-log';

const row = (id: string, at: number) => ({ id, at, kind: 'think', text: id, icon: '' }) as Activity;

describe('details activity log', () => {
  it('discards history for an agent who is no longer selected', async () => {
    let respond!: (rows: Activity[]) => void;
    const read = vi.fn<(id: string) => Promise<Activity[]>>()
      .mockImplementationOnce(() => new Promise(resolve => { respond = resolve; }))
      .mockResolvedValueOnce([row('chosen', 90)]);
    const changed = vi.fn();
    const log = new DrawerActivityLog({ frame: () => ({ replay: false, at: 100 }), read, changed });
    log.select('first');
    log.select('second');
    respond([row('discarded', 80)]);
    await Promise.resolve();
    expect(log.collect([row('live', 100)]).rows.map(entry => entry.id)).toEqual(['live', 'chosen']);
    expect(changed).toHaveBeenCalledOnce();
  });

  it('never exposes later observations while rewinding and refreshes the archive on return to live', async () => {
    let frame = { replay: false, at: 100 };
    const read = vi.fn(async () => [row('archive', 96)]);
    const log = new DrawerActivityLog({ frame: () => frame, read, changed: () => {} });
    log.select('active');
    await Promise.resolve();
    expect(log.collect([row('now', 100)]).total).toBe(2);
    frame = { replay: true, at: 90 };
    expect(log.collect([row('later', 92), row('before', 85)]).rows.map(entry => entry.id)).toEqual(['before']);
    frame = { replay: true, at: 80 };
    expect(log.collect([row('start', 70)]).rows.map(entry => entry.id)).toEqual(['start']);
    frame = { replay: false, at: 101 };
    log.collect([]);
    await Promise.resolve();
    expect(log.collect([]).rows.map(entry => entry.id)).toEqual(['archive']);
    expect(read).toHaveBeenCalledTimes(2);
  });
});
