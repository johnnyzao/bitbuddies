import { describe, expect, it } from 'vitest';
import { ambientAt } from './daylight';
import { exteriorBands, OfficeLightSensors, readFloorLight } from './office-light-field';
import type { AreaVis } from './scene';

const cafe = { id: 'coffee', layout: { kind: 'cafe', rect: { x: 2, y: 1, w: 4, h: 5 } } } as AreaVis;
const hall = { id: 'hall', layout: { kind: 'corridor', rect: { x: 8, y: 1, w: 4, h: 5 } } } as AreaVis;
const ambient = ambientAt(22);

describe('office light field', () => {
  it('uses the sampled tile and ignores hidden or departed actors', () => {
    const sensor = new OfficeLightSensors();
    const actor = { tx: 2, ty: 1, gone: false, inside: false };
    const level = () => readFloorLight(cafe, sensor, ambient, 0).level;
    for (const [time, expected] of [[249, 0], [250, 1]]) {
      sensor.update([cafe, hall], [actor], time, 0.1);
      expect(level()).toBe(expected);
    }
    actor.tx = 6;
    sensor.update([cafe], [actor], 499, 0.1);
    expect(level()).toBe(1);
    sensor.update([cafe], [actor], 500, 0.1);
    expect(level()).toBeCloseTo(0.65);
    sensor.update([cafe], [{ ...actor, tx: 2, gone: true }, { ...actor, tx: 2, inside: true }], 750, 1);
    expect(level()).toBe(0);
    expect(readFloorLight(hall, sensor, ambient, 750)).toMatchObject({ level: 1, vignette: 0 });
  });

  it('partitions the exterior without tinting the covered middle a second time', () => {
    expect(exteriorBands({ x0: -4, y0: -8, x1: 30, y1: 40 }, { x0: 0, y0: 0, x1: 24, y1: 28 })).toEqual([
      { x0: -6, y0: -10, x1: 32, y1: 0 },
      { x0: -6, y0: 28, x1: 32, y1: 42 },
      { x0: -6, y0: 0, x1: 0, y1: 28 },
      { x0: 24, y0: 0, x1: 32, y1: 28 },
    ]);
  });
});
