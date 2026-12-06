import { expect, it } from 'vitest';
import { measurePetContact, petFloorOrigin, PET_FRAME_H, PET_FRAME_W } from './office-pet-contact';

it('uses the real fractional bottom of the supporting paw, not a nominal ground row', () => {
  const stride = 2 * PET_FRAME_W;
  const pixels = new Uint8ClampedArray(stride * PET_FRAME_H * 2 * 4);
  const put = (x: number, y: number, alpha = 255) => {
    pixels[((PET_FRAME_H + y) * stride + PET_FRAME_W + x) * 4 + 3] = alpha;
  };
  for (let x = 25; x < 30; x++) put(x, 54);
  for (let x = 39; x < 45; x++) put(x, 56);
  put(15, 51); // A tail tip does not touch the floor.
  put(49, 62, 16); // A stray translucent pixel is not a support.
  const contact = measurePetContact(pixels, stride, PET_FRAME_W, PET_FRAME_H);
  expect(contact).toEqual({ bottom: 57, bands: [{ left: 25, right: 30 }, { left: 39, right: 45 }] });
  expect(petFloorOrigin(.5, contact!.bottom)).toBe(-28.5);
  expect(petFloorOrigin(.5, contact!.bottom) + contact!.bottom * .5).toBe(0);
  expect(measurePetContact(pixels, stride, 0, PET_FRAME_H)).toBeUndefined();
});
