import { describe, expect, it } from 'vitest';
import { usagePortraitArt } from '../art/engine-mark-art';

describe('quota portrait art', () => {
  it('keeps animated marks centered on the native grid and returns to rest', () => {
    for (const { frames, palette } of Object.values(usagePortraitArt)) {
      expect(frames).toHaveLength(6);
      expect(frames.at(-1)).toEqual(frames[0]);
      for (const frame of frames) {
        expect(frame).toHaveLength(24);
        expect(frame.every(row => row.length === 24 && [...row].every(pixel => pixel === '.' || pixel in palette))).toBe(true);
        expect([...frame[0], ...frame[23], ...frame.flatMap(row => [row[0], row[23]])].every(pixel => pixel === '.')).toBe(true);
      }
    }
  });

  it('changes only the cursor and the eyelids', () => {
    const changed = (frames: readonly (readonly string[])[]) => frames.slice(1).map(frame => frame.flatMap((row, y) =>
      [...row].flatMap((pixel, x) => pixel === frames[0][y][x] ? [] : [[x, y]]),
    ));

    const cursor = changed(usagePortraitArt.codex.frames);
    expect(cursor[2]).toHaveLength(10);
    expect(cursor.flat().every(([x, y]) => x >= 12 && x <= 16 && (y === 14 || y === 15))).toBe(true);

    const eyes = changed(usagePortraitArt.claude.frames);
    expect(eyes[2]).toHaveLength(6);
    expect(eyes.flat().every(([x, y]) => [7, 8, 15, 16].includes(x) && y >= 8 && y <= 10)).toBe(true);
  });
});
