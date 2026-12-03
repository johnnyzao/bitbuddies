import { describe, expect, it, vi } from 'vitest';
import { OfficeTraffic, officeRally, publishOfficeEffects, type OfficeCar } from './office-frame-events';

describe('office frame events', () => {
  it('places initial vehicles even on a paused frame and clamps large steps', () => {
    const cars: OfficeCar[] = [];
    const lanes = [{ y:12,dir:1 },{ y:24,dir:-1 }] as const;
    const clock = new OfficeTraffic(cars, () => .5);
    clock.advance(0,-40,400,320,lanes,2);
    expect(cars.map(car=>[car.startX,car.y,car.dir])).toEqual([[80,12,1],[240,24,-1]]);
    clock.advance(5,-40,400,320,lanes,2);
    expect(cars.map(car=>car.x)).toEqual([84,235.5]);
  });

  it('uses the lane direction for departures and removes vehicles without replacing the public list', () => {
    const cars: OfficeCar[] = [];
    const lanes = [{ y:12,dir:1 },{ y:24,dir:-1 }] as const;
    const roll = vi.fn().mockReturnValueOnce(0).mockReturnValueOnce(.75).mockReturnValueOnce(.5).mockReturnValueOnce(.25);
    const clock = new OfficeTraffic(cars,roll);
    for (let frame=0; frame<40; frame++) clock.advance(.1,-40,100,100,lanes,2);
    expect(roll).toHaveBeenCalledTimes(4);
    expect(cars).toEqual([{ x:94.7,startX:100,y:24,dir:-1,variant:0,speed:53 }]);
  });

  it('drains only visible, unexpired events and leaves callbacks queued for the next frame', () => {
    const events: Parameters<typeof publishOfficeEffects>[0] = [
      { kind:'confetti',charId:'a',at:500 }, { kind:'sparkle',charId:'hidden',at:2000 },
      { kind:'confetti',charId:'a',at:499 }, { kind:'coins',charId:'a',toId:'b',at:1550 },
      { kind:'coins',charId:'a',toId:'hidden',at:1550 },
    ];
    const pixel = new Map([['a',{x:4,y:8,visible:true}],['b',{x:7,y:11,visible:true}],['hidden',{x:5,y:5,visible:false}]]);
    const next = {kind:'sparkle',charId:'b',at:2000} as const;
    const painter = { confetti:vi.fn(() => events.push(next)), coins:vi.fn(), sparkle:vi.fn() };
    publishOfficeEffects(events,pixel,painter,2000);
    expect(painter.confetti.mock.calls).toEqual([[4,4]]);
    expect(painter.coins.mock.calls).toEqual([[4,10,7,13]]);
    expect(painter.sparkle).not.toHaveBeenCalled();
    expect(events).toEqual([next]);
  });

  it('projects both ends and the returning ball from the same clock', () => {
    const left={ x:20,y:90 }, right={ x:60,y:90 };
    expect(officeRally(left,right,0)).toEqual({ x:28,ball:80,shadow:82 });
    expect(officeRally(right,left,1100)).toEqual({ x:50,ball:80,shadow:82 });
    expect(officeRally(left,right,550)).toEqual(officeRally(right,left,1650));
    expect(officeRally(left,right,275).ball).toBeLessThan(80);
  });
});
