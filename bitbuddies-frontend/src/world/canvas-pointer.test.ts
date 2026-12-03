import { expect, it } from 'vitest';
import { canvasPointer } from './canvas-pointer';

it('keeps canvas hit coordinates in CSS pixels, including captured drags outside the canvas', () => {
  const canvas = {
    width: 800,
    clientWidth: 400,
    getBoundingClientRect: () => ({ left: 80.5, top: 24.25 } as DOMRect),
  };
  expect(canvasPointer(canvas, { clientX: 120, clientY: 28 })).toEqual({ x: 39.5, y: 3.75 });
  expect(canvasPointer(canvas, { clientX: 15, clientY: 14.25 })).toEqual({ x: -65.5, y: -10 });
});
