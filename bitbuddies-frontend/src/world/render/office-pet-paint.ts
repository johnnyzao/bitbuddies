import type { ArtModule } from '../../art/api';
import { officePetFrame, officePetWalkFrame, petIds, petRows, type PetId } from '../sim/office-pet-clips';
import type { OfficePet } from '../sim/office-pets';
import { measurePetContact, paintPetContact, petFloorOrigin, PET_FRAME_H, PET_FRAME_W, type PetContact } from './office-pet-contact';

const sources = {
  maya: new URL('../../art/pets/maya.png', import.meta.url).href,
  rybo: new URL('../../art/pets/rybo.png', import.meta.url).href,
};
const floor = { maya: 57, rybo: 58 } as const;
const nativeFacing = { maya: 'right', rybo: 'left' } as const;
const SCALE = 1 / 2;

/** Reuse the same two image requests across office and replay scene lifetimes. */
const atlases = new Map<PetId, HTMLImageElement>();
const footprints = new WeakMap<HTMLImageElement, readonly (PetContact | undefined)[]>();

function contact(sheet: HTMLImageElement, row: number, frame: number): PetContact | undefined {
  let cells = footprints.get(sheet);
  if (!cells) {
    const scratch = document.createElement('canvas');
    scratch.width = sheet.naturalWidth;
    scratch.height = sheet.naturalHeight;
    const ctx = scratch.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    ctx.drawImage(sheet, 0, 0);
    const { data } = ctx.getImageData(0, 0, scratch.width, scratch.height);
    cells = Array.from({ length: 7 * 8 }, (_, i) =>
      measurePetContact(data, scratch.width, (i % 8) * PET_FRAME_W, Math.floor(i / 8) * PET_FRAME_H));
    footprints.set(sheet, cells);
  }
  return cells[row * 8 + frame];
}

function atlas(id: PetId): HTMLImageElement | undefined {
  if (typeof Image === 'undefined') return;
  const cached = atlases.get(id);
  if (cached) return cached;
  const next = new Image();
  next.src = sources[id];
  atlases.set(id, next);
  return next;
}

export function prepareOfficePetArt(): void {
  for (const id of petIds) atlas(id);
}

export function paintOfficePet(ctx: CanvasRenderingContext2D, art: ArtModule, pet: OfficePet, now: number): void {
  const sheet = atlas(pet.id);
  if (!sheet?.complete || sheet.naturalWidth !== 640 || sheet.naturalHeight !== 448) return;
  const elapsed = now - pet.since;
  const frame = pet.action === 'walk' ? officePetWalkFrame(pet.walkDistance) : officePetFrame(pet.action, elapsed, pet.until - pet.since);
  const row = petRows[pet.action];
  const support = contact(sheet, row, frame);
  const x = Math.round(pet.x);
  const y = Math.round(pet.y);
  const originX = -Math.round(38 * SCALE);
  ctx.save();
  ctx.translate(x, y);
  if (nativeFacing[pet.id] !== pet.facing) ctx.scale(-1, 1);
  if (support) paintPetContact(ctx, support.bands, SCALE, originX);
  ctx.drawImage(sheet, frame * PET_FRAME_W, row * PET_FRAME_H, PET_FRAME_W, PET_FRAME_H,
    originX, petFloorOrigin(SCALE, support?.bottom ?? floor[pet.id]), PET_FRAME_W * SCALE, PET_FRAME_H * SCALE);
  ctx.restore();

  if (!pet.audience) return;
  if (pet.action === 'food' && elapsed >= 110 && elapsed < 455) {
    // The test-gallery's hand belonged to a placeholder person. In the
    // office the treat instead comes from the actual participant's gesture.
    const t = (elapsed - 110) / 345;
    const sign = pet.facing === 'left' ? -1 : 1;
    const fromX = pet.audience.x - 4 * sign;
    const fromY = pet.audience.y - 12;
    const toX = x + Math.round(11 * SCALE) * sign;
    const toY = y - Math.round(18 * SCALE);
    const px = Math.round(fromX + (toX - fromX) * t);
    const py = Math.round(fromY + (toY - fromY) * t - 12 * t * (1 - t));
    ctx.save();
    ctx.fillStyle = '#704632';
    ctx.fillRect(px - 1, py - 1, 3, 2);
    ctx.fillStyle = '#DEA66F';
    ctx.fillRect(px, py - 1, 2, 1);
    ctx.restore();
  } else if (pet.action === 'belly' && elapsed >= 450 && elapsed < 1050) {
    const heart = art.iconSprite('heart', elapsed - 450);
    const float = Math.floor((elapsed - 450) / 140);
    ctx.drawImage(heart.canvas, x - heart.ax, y - Math.round(37 * SCALE) - float - heart.ay);
  }
}
