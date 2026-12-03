import { expect, it } from 'vitest';
import { overviewFrame } from '../camera';
import { rationBubbles, waitBubbleText } from './office-bubble-policy';

it('fits the roof captions and facade into the portion of the screen left by mounted panels', () => {
  const office = { x: 32, y: -16, w: 630, h: 465 };
  const bounds = { width: 1200, height: 760 };
  const noPanels = overviewFrame(office, bounds.width, bounds.height, { top: 0, bottom: 0, left: 0, right: 0 });
  const panels = { top: 73, bottom: 205, left: 194, right: 83 };
  const after = overviewFrame(office, bounds.width, bounds.height, panels);
  expect(after.zoom).toBeLessThan(noPanels.zoom);
  expect(after.cy).toBeGreaterThan(office.y + office.h / 2);
  expect(after.dy).toBeGreaterThan(0);
  const visibleHeight = bounds.height - panels.top - panels.bottom;
  expect((office.h + 56) * after.zoom).toBeLessThanOrEqual(visibleHeight - 34);
});

it('keeps only the strongest notice per room, and no more than four in the overview', () => {
  const notices = [
    { room: 'kitchen', prio: 30, changedAt: 900 }, { room: 'dispatch', prio: 80, changedAt: 100 },
    { room: 'print', prio: 80, changedAt: 110 }, { room: 'bindery', prio: 80, changedAt: 120 },
    { room: 'archive', prio: 80, changedAt: 130 }, { room: 'dispatch', prio: 80, changedAt: 150 },
    { room: 'dispatch', prio: 80, changedAt: 90 },
  ];
  expect([...rationBubbles(notices, 1, 4)]).toEqual([5, 4, 3, 2]);
  expect(waitBubbleText('Needs you: check the draft')).toBe('Check the draft');
  expect(waitBubbleText('inspect the proof')).toBe('Inspect the proof');
  for (const blank of [undefined, '\t ']) expect(waitBubbleText(blank)).toBe('Answer in terminal');
});
