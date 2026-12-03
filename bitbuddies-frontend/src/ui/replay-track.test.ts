import { describe, expect, it } from 'vitest';
import { hourTicks, trackFrame } from './replay-track';

const minute = 60_000;

describe('recorded day track', () => {
  it('projects each sample in recording order and uses the same scale for seek targets', () => {
    const frame = trackFrame({from:minute,to:5*minute},minute,[
      {at:minute,present:0,working:0,waiting:0},
      {at:2*minute,present:10,working:5,waiting:2},
      {at:3*minute,present:6,working:1,waiting:0},
    ],200,23);
    expect(frame.sampleWidth).toBe(50.5);
    expect(frame.ratio(3*minute)).toBe(.5);
    expect(frame.bars).toEqual([
      {layer:'present',x:50,top:3,height:20},
      {layer:'working',x:50,top:13,height:10},
      {layer:'waiting',x:50,top:1,height:2},
      {layer:'present',x:100,top:11,height:12},
      {layer:'working',x:100,top:21,height:2},
    ]);
  });

  it('does not draw a placeholder bar in a recording with no agents', () => {
    const frame = trackFrame({from:minute,to:minute},minute,[{at:minute,present:0,working:0,waiting:0}],160,20);
    expect(frame.ratio(minute)).toBe(0);
    expect(frame.bars).toEqual([]);
  });

  it('finds local ruler positions across midnight without marking the starting instant', () => {
    const ticks = hourTicks(new Date(2026,0,9,23).getTime(),new Date(2026,0,10,2).getTime());
    expect(ticks.map(time=>[new Date(time).getDate(),new Date(time).getHours()])).toEqual([[10,0],[10,1],[10,2]]);
    expect(hourTicks(50,49)).toEqual([]);
    expect(hourTicks(0,Number.NaN)).toEqual([]);
  });
});
