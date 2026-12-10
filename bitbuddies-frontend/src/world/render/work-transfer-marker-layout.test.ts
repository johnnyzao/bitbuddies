import { expect, test } from 'vitest';
import { workTransferFootprint, workTransferPosition } from './work-transfer-marker-layout';

const view = { x: 0, y: 0, w: 240, h: 220 };
const empty = () => false;

test('shares the short head-signal hop without moving its reserved slot', () => {
  const position = (age: number) => workTransferPosition('bit', 120, 110, 32, age, view, empty);
  const settled = position(150)!;
  expect(settled).toMatchObject({ x: 104, y: 71, lift: 0, tail: 0 });
  expect(position(75)).toEqual({ ...settled, lift: 8 });
  expect(position(3000)).toEqual(settled);
});

test('leaves the permission target centered and chooses either side without crossing it', () => {
  const request = { x: 100, y: 70, w: 28, h: 24 };
  const right = workTransferPosition('bit', 114, 110, 32, 75, view, empty, request)!;
  const left = workTransferPosition('bit', 114, 110, 32, 75, { ...view, w: 158 }, empty, request)!;
  expect(right.tail).toBe(-1);
  expect(workTransferFootprint(right.x, right.y, right.w).x).toBeGreaterThan(request.x + request.w);
  expect(left.tail).toBe(1);
  expect(left.x + left.w + 2).toBeLessThan(request.x);
});

test('stays out of occupied slots and outside any covered part of the office', () => {
  const avoidCenter = ({ x, w }: ReturnType<typeof workTransferFootprint>) => x < 128 && x + w > 104;
  expect(workTransferPosition('bit', 116, 100, 24, 0, view, avoidCenter)?.tail).toBe(-1);
  expect(workTransferPosition('bit', 116, 100, 24, 0, { ...view, x: 120 }, empty)).toBeUndefined();
  expect(workTransferPosition('bit', 116, 100, 24, 0, view, () => true)).toBeUndefined();
});
