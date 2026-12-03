import { describe, expect, it } from 'vitest';
import type { Character } from '../sim/character';
import { OfficeBubbleDetail, officeBubble, rationBubbles, type BubbleTone } from './office-bubble-policy';

function actor(): Character {
  return {
    mode: 'work',
    leaving: false,
    info: { seed: 1, waitingFor: 'Needs you: approve', activity: { icon: 'A', text: 'Recent activity' } },
    activityChangedAt: 5300,
    bubbleIcon: 'D',
    bubbleText: 'Delivered',
    bubbleAt: 5000,
    bubbleUntil: 6000,
    sayText: 'Hello 🎉',
    sayAt: 5100,
    sayUntil: 6100,
    shellSince: 3500,
    shellEnteredAt: 4500,
    shellLabel: 'Build',
  } as unknown as Character;
}

describe('office bubble policy', () => {
  it('uses approval, delivery, speech, terminal and activity in display order', () => {
    const ch = actor();
    ch.mode = 'wait';
    const see = (time: number) => officeBubble(ch, 'all', time, false, false);
    expect(officeBubble(ch, 'none', 5800, true, true)).toBeUndefined();
    expect(see(5800)).toMatchObject({ tone: 'alert', text: 'Approve', prio: 100 });
    ch.mode = 'shell';
    expect(see(5800)).toMatchObject({ tone: 'deliver', alpha: 0.5 });
    expect(see(6000)).toMatchObject({ tone: 'say', icon: '🎉' });
    expect(see(6100)).toMatchObject({ tone: 'info', text: 'Recent activity' });
    expect(see(9300)).toMatchObject({ tone: 'shell', prio: 45, changedAt: 4500 });
  });

  it('keeps focus independent of pulse and activity age', () => {
    const ch = actor();
    ch.mode = 'shell';
    const focused = officeBubble(ch, 'important', 6200, true, true);
    expect(focused).toMatchObject({ tone: 'shell', prio: 80, alpha: 1 });
    expect(ch.shellText).toBe(focused?.text);
    expect(officeBubble(ch, 'important', 6200, false, true))
      .toMatchObject({ tone: 'shell', prio: 75 });
    ch.leaving = true;
    expect(officeBubble(ch, 'all', 6200, true, false)).toBeUndefined();
  });

  it('ranks shortlisted notices across rooms with a stable tie break', () => {
    const rows = [
      { room: 'north', prio: 2, changedAt: 1 }, { room: 'north', prio: 2, changedAt: 1 },
      { room: 'south', prio: 2, changedAt: 1 }, { room: 'north', prio: 2, changedAt: 2 },
      { room: 'south', prio: 4, changedAt: 0 },
    ];
    expect([...rationBubbles(rows, 1, 4)]).toEqual([4, 3]);
    expect([...rationBubbles(rows, 2, 4)]).toEqual([4, 3, 0, 2]);
    expect(rationBubbles(rows, 2, 0).size).toBe(0);
  });

  it('rations a cluster in the overview and preserves actionable notices at minimum zoom', () => {
    const detail = new OfficeBubbleDetail();
    const bubble = (tone: BubbleTone, prio: number, changedAt: number) =>
      ({ type: 'bubble' as const, tone, prio, changedAt, ch: { tx: 1, ty: 1 }, chip: false });
    const label = { type: 'label' as const };
    const activity = bubble('info', 50, 100);
    const recent = bubble('info', 50, 110);
    const focus = bubble('info', 80, 90);
    const request = bubble('alert', 100, 90);
    const items = [label, activity, recent, focus, request];
    detail.apply(items, 1.7);
    expect([activity.chip, recent.chip, focus.chip, request.chip]).toEqual([true, false, false, false]);
    detail.apply(items, .59);
    expect(items).toEqual([label, focus, request]);
    expect(focus.chip).toBe(true);
    expect(request.chip).toBe(false);
  });
});
