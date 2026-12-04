import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ACCESSORIES, BOTTOM_STYLES, FACIAL_HAIR, HAIR_STYLES, TOP_STYLES } from '../../../../shared/appearance';
import type { Appearance, CharacterFrameRequest, Pose } from '../api';
import { bitbuddiesAppearance, comparisonSeeds } from './cast';
import { POSE_FRAMES, renderOfficeHuman } from './office-human-render';

const directions = ['down', 'left', 'up', 'right'] as const;
const reference: CharacterFrameRequest = {
  appearance: bitbuddiesAppearance(13), dir: 'down', pose: 'stand', frame: 0,
};
const signature = (req: CharacterFrameRequest) => createHash('sha256').update(renderOfficeHuman(req).buf.data).digest('hex');

describe('local human artwork', () => {
  it('keeps the contact shadow aligned to the approved feet in every direction', () => {
    for (const dir of directions) {
      const { buf, ay } = renderOfficeHuman({ ...reference, dir });
      const alpha = Array.from({ length: buf.w }, (_, x) => buf.alpha(x, ay));
      const print = dir === 'left' || dir === 'right'
        ? [46, 46, 255, 255, 255, 255, 255, 255, 46, 46]
        : [255, 255, 255, 255, 62, 62, 255, 255, 255, 255];
      expect(alpha).toEqual([...Array(7).fill(0), ...print, ...Array(7).fill(0)]);
    }
  });

  it('keeps the approved cast distinct and fits each standing view on the native grid', () => {
    for (const dir of directions) {
      const renders = comparisonSeeds.map(seed => {
        const req = { ...reference, dir, appearance: bitbuddiesAppearance(seed) };
        const { ax, ay, buf } = renderOfficeHuman(req);
        expect([buf.w, buf.h, ax, ay]).toEqual([24, 34, 12, 31]);
        const bounds = buf.bounds()!;
        expect(bounds.x).toBeGreaterThan(0);
        expect(bounds.x + bounds.w).toBeLessThan(buf.w);
        expect(bounds.y).toBeGreaterThan(0);
        expect(bounds.y + bounds.h).toBeLessThan(buf.h);
        return signature(req);
      });
      expect(new Set(renders).size).toBe(comparisonSeeds.length);
    }
  });

  it('draws every authored beat and wraps negative and fractional frame requests', () => {
    for (const dir of directions) {
      for (const [pose, count] of Object.entries(POSE_FRAMES) as [Pose, number][]) {
        const req = { ...reference, pose, dir };
        const beats = Array.from({ length: count }, (_, frame) => signature({ ...req, frame }));
        expect(new Set(beats).size, dir + ' ' + pose).toBe(count);
        expect(signature({ ...req, frame: -.2 })).toBe(beats[count - 1]);
        expect(signature({ ...req, frame: count + .5 })).toBe(beats[0]);
      }
    }
  });

  it('gives each editable cut, fitting and facial hair a distinct frontal drawing', () => {
    const appearance: Appearance = { ...reference.appearance, accessory: 'none', bottomStyle: 'pants', facialHair: 'none', look: 'm' };
    const options = { hairStyle: HAIR_STYLES, topStyle: TOP_STYLES, bottomStyle: BOTTOM_STYLES, accessory: ACCESSORIES, facialHair: FACIAL_HAIR };
    for (const [part, choices] of Object.entries(options)) {
      const images = choices.map(value => signature({ ...reference, appearance: { ...appearance, [part]: value } }));
      expect(new Set(images).size, part).toBe(choices.length);
    }
    expect(signature({ ...reference, appearance })).toBe(signature({
      ...reference, appearance: { ...appearance, bottomStyle: undefined, facialHair: undefined },
    }));
  });

  it('produces distinct frontal portrait frames for idle, glance, blink and smile expressions', () => {
    const frames = [
      signature({ ...reference, frame: 0 }),
      signature({ ...reference, frame: 1, expression: 'glance' }),
      signature({ ...reference, frame: 1, expression: 'blink' }),
      signature({ ...reference, frame: 0, expression: 'smile' }),
    ];
    expect(new Set(frames).size).toBe(4);
  });
});
