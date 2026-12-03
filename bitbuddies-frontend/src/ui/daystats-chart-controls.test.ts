import { describe, expect, it } from 'vitest';
import { TIMED_STATUSES } from '../../../shared/daystats';
import { ChartDisplay, nextChartIndex, tipPosition } from './daystats-chart-controls';

describe('day chart controls', () => {
  it('keeps at least one series visible and remembers each card independently', () => {
    const show = new ChartDisplay();
    const [remaining, ...others] = TIMED_STATUSES;
    for (const status of others) expect(show.toggle(status)).toBe(true);
    expect(show.toggle(remaining)).toBe(false);
    expect(Array.from(show.visible)).toEqual([remaining]);
    show.switchTable('rooms');
    expect(show.showsTable('rooms')).toBe(true);
    expect(show.showsTable('hours')).toBe(false);
    show.switchTable('rooms');
    show.switchTable('hours');
    expect(show.showsTable('rooms')).toBe(false);
    expect(show.showsTable('hours')).toBe(true);
    expect(show.showsTable()).toBe(false);
  });

  it('bounds arrows at the ends and never takes focus from a different control', () => {
    expect(nextChartIndex('ArrowLeft', 0, 24)).toBe(0);
    expect(nextChartIndex('ArrowRight', 23, 24)).toBe(23);
    expect(nextChartIndex('ArrowRight', 7, 24)).toBe(8);
    expect(nextChartIndex('Home', 7, 24)).toBe(0);
    expect(nextChartIndex('End', 7, 24)).toBe(23);
    expect(nextChartIndex('Home', -1, 24)).toBeUndefined();
    expect(nextChartIndex('Tab', 7, 24)).toBeUndefined();
  });

  it('anchors a tooltip to the bar and flips it below when it cannot fit above', () => {
    const bounds = { top: 100, bottom: 500, left: 50, width: 200, height: 400 };
    const tip = { width: 90, height: 44 };
    expect(tipPosition(bounds, { top: 240, bottom: 260, left: 160, width: 10, height: 20 }, tip)).toEqual({ left: 70, top: 88 });
    expect(tipPosition(bounds, { top: 120, bottom: 140, left: 55, width: 10, height: 20 }, tip)).toEqual({ left: 8, top: 48 });
    expect(tipPosition(bounds, { top: 240, bottom: 260, left: 245, width: 10, height: 20 }, tip)).toEqual({ left: 102, top: 88 });
  });
});
