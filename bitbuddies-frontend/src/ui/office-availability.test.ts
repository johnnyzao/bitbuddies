import { describe, expect, it, vi } from 'vitest';
import type { OfficeSnapshot } from '../../../shared/types';
import { compactOfficePanels, emptyOffice, OfficeAvailability, OfficeWakeup, startupPhase } from './office-availability';
import { officeNoticeEffect, officeTabTitle } from './notify';

describe('office status and attention', () => {
  it('distinguishes browser startup, retry, and a cached office disconnected for several seconds', () => {
    expect(startupPhase(false, 'connecting', 7_999)).toBe('connecting');
    expect(startupPhase(false, 'closed', 7_999)).toBe('retrying');
    expect(startupPhase(false, 'closed', 8_000)).toBe('unreachable');
    expect(startupPhase(true, 'closed', 8_001)).toBe('ready');
    const office = new OfficeAvailability();
    expect(office.notice('closed', true, null, 3_000)).toEqual({ kind: 'pending', wakeIn: 8_050 });
    expect(office.notice('connecting', true, 12_050, 11_000)).toEqual({ kind: 'warning', wakeIn: 1_000, cachedOffice: true, retryIn: 2 });
    expect(office.notice('open', true, null, 11_100)).toEqual({ kind: 'quiet' });
    expect(office.notice('closed', false, null, 11_100)).toEqual({ kind: 'pending', wakeIn: 8_050 });
  });

  it('does not present a disconnected or replay moment as an empty live office', () => {
    const snapshot = { agents: [], rooms: [] } as unknown as OfficeSnapshot;
    expect(emptyOffice({ snapshot, connection: 'open', replaying: false })).toBe(true);
    expect(emptyOffice({ snapshot, connection: 'closed', replaying: false })).toBe(false);
    expect(emptyOffice({ snapshot, connection: 'open', replaying: true })).toBe(false);
  });

  it('collapses panels only while waiting for an office or when the office has no contents', () => {
    const empty = { agents: [], rooms: [] } as unknown as OfficeSnapshot;
    const withRooms = { ...empty, rooms: [{}] } as OfficeSnapshot;
    const withAgents = { ...empty, agents: [{}] } as OfficeSnapshot;
    expect(compactOfficePanels({ snapshot: null, replaying: false })).toBe(true);
    expect(compactOfficePanels({ snapshot: empty, replaying: false })).toBe(true);
    expect(compactOfficePanels({ snapshot: empty, replaying: true })).toBe(false);
    expect(compactOfficePanels({ snapshot: withRooms, replaying: false })).toBe(false);
    expect(compactOfficePanels({ snapshot: withAgents, replaying: false })).toBe(false);
  });

  it('only wakes once per scheduled repaint and cancels pending repaint on connection', async () => {
    vi.useFakeTimers();
    try {
      const redraw = vi.fn();
      const wake = new OfficeWakeup(redraw);
      wake.schedule(500);
      wake.schedule(10);
      await vi.advanceTimersByTimeAsync(50);
      expect(redraw).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(450);
      expect(redraw).toHaveBeenCalledOnce();
      wake.schedule(100);
      wake.cancel();
      await vi.runAllTimersAsync();
      expect(redraw).toHaveBeenCalledOnce();
    } finally { vi.useRealTimers(); }
  });

  it('uses the live waiting count and only notifies a hidden opted-in browser with permission', () => {
    expect(officeTabTitle([{ status: 'waiting' }, { status: 'offline' }, { status: 'waiting' }])).toBe('(2) BitBuddies');
    expect(officeTabTitle([{ status: 'working' }])).toBe('BitBuddies');
    expect(officeNoticeEffect('alert', true, true, 'granted')).toEqual({ sound: 'chime', notification: true });
    expect(officeNoticeEffect('alert', true, false, 'granted').notification).toBe(false);
    expect(officeNoticeEffect('alert', false, true, 'granted').notification).toBe(false);
    expect(officeNoticeEffect('alert', true, true, 'denied').notification).toBe(false);
    expect(officeNoticeEffect('success', true, true, 'granted')).toEqual({ sound: 'pop', notification: false });
  });
});
