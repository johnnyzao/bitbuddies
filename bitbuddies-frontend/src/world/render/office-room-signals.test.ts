import { describe, expect, it } from 'vitest';
import type { RoomFx } from '../sim/github';
import { alarmLights } from './office-room-alarm';
import { officeRibbon } from './office-room-ribbon';

const alarm: RoomFx = { roomId:'desk', kind:'alarm', text:'CI failed', key:0, start:0, end:12_000, cheered:new Set() };
const bounds = { room: { x:16,y:48,w:160,h:128 }, floor: { x:24,y:80,w:144,h:80 } };
const shape = (_font: string, text: string) => text;
const width = (_font: string, text: string) => text.length * 5;

describe('office room signals', () => {
  it('rotates opposed lights around the floor with the same phase at their lenses', () => {
    const [one, two] = alarmLights(bounds, 0);
    expect([one.beacon, two.beacon]).toEqual([{x:20,y:51},{x:172,y:51}]);
    expect(one.beam.x + two.beam.x).toBeCloseTo(192);
    expect([one.frame, two.frame, one.brightness, two.brightness]).toEqual([0,2,1,0]);
    const quarter = alarmLights(bounds, 225);
    expect(quarter[0].beam.y).toBeCloseTo(144);
    expect(quarter[1].beam.y).toBeCloseTo(96);
    expect(quarter.map(light => light.frame)).toEqual([1,3]);
  });

  it('reduces to a compact badge when text does not fit, and reserves no space after expiry', () => {
    const compact = officeRibbon(alarm, 70, 50, 45, 600, shape, width);
    expect(compact).toMatchObject({ reserve: {x:59,y:50,w:22,h:22}, text:'🚨', expanded:false });
    expect(officeRibbon(alarm, 70, 50, 120, 600, shape, width)).toMatchObject({ text:'🚨 CI failed', expanded:true });
    expect(officeRibbon(alarm, 70, 50, 160, 12_000, shape, width)).toBeNull();
  });

  it('uses the ice ribbon and shows the branch while CI is running', () => {
    const running: RoomFx = { ...alarm, kind: 'ci_running', branch: 'main' };
    const expanded = officeRibbon(running, 70, 50, 180, 600, shape, width);
    expect(expanded).toMatchObject({
      text: 'CI running · main', body: '#a9e9e9', running: true, celebrating: false,
    });
    expect(expanded?.rocketX).toBe(18 + expanded!.reserve.x);
    expect(expanded!.rocketX! + 16).toBeLessThan(expanded!.textX - width('', expanded!.text) / 2);
    expect(officeRibbon(running, 70, 50, 45, 600, shape, width)).toMatchObject({ text: '', rocketX: 62, expanded: false });
    expect(officeRibbon(running, 70, 50, 45, 600, shape, width, false)).toMatchObject({ text: 'CI', rocketX: undefined, expanded: false });
  });
});
