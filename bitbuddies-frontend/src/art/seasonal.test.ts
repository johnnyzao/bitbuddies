import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { bitbuddiesAppearance as appearanceFromSeed } from './character/cast';
import { POSE_FRAMES, renderOfficeHuman } from './character/office-human-render';
import type { Dir, Pose } from './api';
import manifest from './seasonal-assets/manifest.json';

describe('seasonal accessories', () => {
  it('keeps the original look and draws accessories in all poses and directions', () => {
    const directions: Dir[] = ['left', 'up', 'right', 'down'];
    const costumes = ['santa', 'witch', 'pumpkin', 'vampire'] as const;
    const appearance = Object.freeze(appearanceFromSeed(42));
    const poses = Object.entries(POSE_FRAMES) as [Pose, number][];
    const views = poses.flatMap(([pose, count]) => directions.flatMap(dir =>
      Array.from({ length: count }, (_, frame) => ({ appearance, pose, dir, frame }))));
    for (const view of views) {
      const bare = renderOfficeHuman(view);
      for (const costume of costumes) {
        const label = `${view.pose}/${view.dir}/${view.frame}/${costume}`;
        const result = renderOfficeHuman({ ...view, costume });
        expect(result.buf.data, label).not.toEqual(bare.buf.data);
        expect({ x: result.ax, y: result.ay }, label).toEqual({ x: bare.ax, y: bare.ay });
      }
    }
  });
  it('ships the day and night sheets referenced by the office renderer at the manifest size', () => {
    for (const piece of Object.values(manifest.pieces)) {
      for (const name of Object.values(piece.sheets)) {
        const png = readFileSync(new URL(`./seasonal-assets/${name}`, import.meta.url));
        expect(png.toString('ascii', 12, 16)).toBe('IHDR');
        expect(png.readUInt32BE(16)).toBe(manifest.frameWidth * manifest.frames);
        expect(png.readUInt32BE(20)).toBe(manifest.frameHeight);
      }
    }
  });
});
