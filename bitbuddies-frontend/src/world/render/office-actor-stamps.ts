import type { ArtModule, CharacterFrameRequest, IconName } from '../../art/api';
import { drawCoin } from '../../art/coin';
import { officeProcessCountSprite } from '../../art/office-icons';

const capacity = 256;
const enum Field { X, Y, Lift, Alpha, Count, At, Stride }

function iconImage(art: ArtModule, name: Exclude<IconName, 'coin'>, elapsed: number) {
  try {
    const sprite = art.iconSprite(name, elapsed);
    if (sprite.canvas.width > 0) return sprite;
  } catch {
    // Not all art providers supply every status icon.
  }
}

/** Reuse the marks from the previous frame, then paint their active prefix over the lit scene. */
export class OfficeHeadStamps {
  private readonly stamps = new Float64Array(capacity * Field.Stride);
  private readonly glyphs: IconName[] = [];
  private size = 0;

  begin(): void { this.size = 0; }

  add(x: number, y: number, name: IconName, lift: number, alpha: number, count: number, at: number): void {
    if (this.size === capacity) return;
    const slot = this.size++;
    const offset = slot * Field.Stride;
    const cells = this.stamps;
    this.glyphs[slot] = name;
    cells[offset + Field.X] = x;
    cells[offset + Field.Y] = y;
    cells[offset + Field.Lift] = lift;
    cells[offset + Field.Alpha] = alpha;
    cells[offset + Field.Count] = count;
    cells[offset + Field.At] = at;
  }

  paint(ctx: CanvasRenderingContext2D, art: ArtModule): void {
    for (let index = 0; index < this.size; index++) {
      const offset = index * Field.Stride, cells = this.stamps;
      const name = this.glyphs[index];
      const x = cells[offset + Field.X], y = cells[offset + Field.Y], lift = cells[offset + Field.Lift];
      ctx.globalAlpha = cells[offset + Field.Alpha];
      if (name === 'coin') {
        drawCoin(ctx, Math.round(x - 7), Math.round(y - 14 - lift), 14);
        continue;
      }

      const sprite = iconImage(art, name, cells[offset + Field.At]);
      if (!sprite) continue;
      const left = Math.round(x - sprite.ax);
      const top = Math.round(y - sprite.ay - lift);
      ctx.drawImage(sprite.canvas, left, top);
      const count = cells[offset + Field.Count];
      if (count > 1) {
        const label = officeProcessCountSprite(count);
        const edge = left + sprite.canvas.width - 1;
        const baseline = top + sprite.canvas.height - label.ay + 1;
        ctx.drawImage(label.canvas, edge, baseline);
      }
    }
    ctx.globalAlpha = 1;
  }
}

/** Choose the sprite frame without changing the pose, anchor or timing supplied by the approved art. */
export function sampleOfficePose(art: ArtModule, request: CharacterFrameRequest, elapsed: number) {
  const pose = request.pose;
  const frameCount = art.poseFrameCount(pose) || 1;
  const step = art.poseFrameDuration(pose) || 500;
  const cadence = step < 30 ? 30 : step;
  const tick = Math.floor(elapsed / cadence);
  request.frame = tick % (frameCount < 1 ? 1 : frameCount);
  return art.characterSprite(request);
}
