import { describe, expect, it } from 'vitest';
import { activityHourMs, activityMotion, activitySelection, chartPlot, decodeActivityHours, demoActivityHours, totalActivity } from './session-activity-model';

const hour = (at: number, ms: Record<string,number>) => ({at,day:'2026-12-03',from:'14:00',to:'15:00',ms});

describe('session time', () => {
  it('uses only measured hours and counts the selected hour without other hours', () => {
    const hours = decodeActivityHours({hours:[hour(2,{working:30_000, waiting:8_000, shell:0, idle:0}),
      hour(1,{working:10_000, waiting:0, shell:12_000, idle:5_000})]});
    expect(hours.map(row=>row.at)).toEqual([1,2]);
    expect(activitySelection(hours,null)).toEqual([40_000,8_000,12_000,5_000]);
    expect(activitySelection(hours,2)).toEqual([30_000,8_000,0,0]);
  });

  it('drops empty, malformed or impossible hours without turning them into recorded zeroes', () => {
    expect(decodeActivityHours({hours:[hour(1,{working:0,waiting:0,shell:0,idle:0}),
      hour(2,{working:activityHourMs, waiting:1,shell:0,idle:0}), hour(3,{working:12})]})).toEqual([]);
  });

  it('keeps demo measurements inside their explicit interval and each hour under an hour', () => {
    const start = activityHourMs / 2, end = 2 * activityHourMs + 900;
    const sample = demoActivityHours(start,end);
    expect(totalActivity(activitySelection(sample,null))).toBe(end-start);
    expect(sample.map(row => totalActivity(row.ms))).toEqual([activityHourMs/2,activityHourMs,900]);
  });
});

describe('session chart motion', () => {
  it('starts a new filter from the partially revealed ring and columns', () => {
    const full = chartPlot([45,25,10,20],-1,3);
    const visible = activityMotion('open',215,full,full);
    const selected = chartPlot([30,10,0,0],-1,3);
    expect(visible.growth.every(n=>n < 1)).toBe(true);
    expect(activityMotion('hour',0,visible,selected)).toEqual(visible);
    expect(activityMotion('hour',400,visible,selected)).toEqual(selected);
    expect(activityMotion('state',220,selected,chartPlot([30,10,0,0],1,3)).offsets).toEqual([0,2,0,0]);
  });
});
