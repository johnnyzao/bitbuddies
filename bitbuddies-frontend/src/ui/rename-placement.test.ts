import { describe, expect, it } from 'vitest';
import { renamePlacement } from './rename-placement';

describe('rename field placement', () => {
  const view = { width: 390, height: 800 };
  const panel = { width: 260, height: 80 };

  it('starts at the anchor when the field fits to the right and below it', () => {
    expect(renamePlacement({ x: 45, y: 120 }, panel, view)).toEqual({ x: 45, y: 120 });
  });

  it('keeps the click beside the field by flipping away from the bounds', () => {
    expect(renamePlacement({ x: 375, y: 785 }, panel, view)).toEqual({ x: 115, y: 705 });
  });

  it('uses the interior edge when the anchor offers no fitting side', () => {
    expect(renamePlacement({ x: 180, y: 0 }, panel, view)).toEqual({ x: 122, y: 8 });
    expect(renamePlacement({ x: 375, y: 785 }, { width: 400, height: 900 }, view)).toEqual({ x: 8, y: 8 });
  });
});
