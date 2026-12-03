import { describe, expect, it, vi } from 'vitest';
import { withOfficeFixture } from './office-fixture-space';

describe('office fixture placement', () => {
  const anchor = { ax: 40.2, ay: 71.8 };
  const sprite = { ax: 6, ay: 9 };

  it('uses the rounded sprite origin for both the art and overlays', () => {
    const port = { save: vi.fn(), restore: vi.fn(), transform: vi.fn() };
    const paint = vi.fn();
    withOfficeFixture(port, anchor, sprite, 1, paint);
    expect(paint).toHaveBeenCalledWith(34, 63);
    expect(port.save).not.toHaveBeenCalled();
    withOfficeFixture(port, anchor, sprite, 0.75, paint);
    const [x, , , y, tx, ty] = port.transform.mock.calls[0];
    expect(anchor.ax * x + tx).toBeCloseTo(anchor.ax);
    expect(anchor.ay * y + ty).toBeCloseTo(anchor.ay);
    expect(paint).toHaveBeenLastCalledWith(34, 63);
    expect(port.restore).toHaveBeenCalledOnce();
  });

  it('returns to the previous canvas space even when a fixture cannot be drawn', () => {
    const port = { save: vi.fn(), restore: vi.fn(), transform: vi.fn() };
    expect(() => withOfficeFixture(port, anchor, sprite, 0.5, () => { throw new Error('test'); })).toThrow('test');
    expect(port.restore).toHaveBeenCalledOnce();
  });
});
