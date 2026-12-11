import type { PixelBuf } from '../core/pixbuf';
import { DOT_AVATAR_EDGE } from '../dot-avatar-pixels';
import type { Action } from './office-human-motion';

/** Use the imported face as a mask on the existing animated body. */
export function paintDotAvatar(target: PixelBuf, action: Action, pixels: Uint8ClampedArray): void {
  const edge = DOT_AVATAR_EDGE;
  const rear = action.view === 'up';
  const side = action.view === 'side';
  const width = side ? 12 : edge;
  const x = 4 + action.lean + action.headX + (side ? 2 : 0);
  const y = 2 + action.torsoY + action.nod;
  for (let dy = 0; dy < edge; dy++) for (let dx = 0; dx < width; dx++) {
    const sx = Math.floor(dx * edge / width);
    const off = (dy * edge + sx) * 4;
    if (!pixels[off + 3]) continue;
    // A facing-away silhouette carries colour without projecting the eyes backwards.
    if (rear) {
      const shade = dy < 2 || sx > 12 ? '#5d7283' : '#40525f';
      target.set(x + dx, y + dy, shade);
    } else {
      target.put(x + dx, y + dy, [pixels[off], pixels[off + 1], pixels[off + 2], 255]);
    }
  }
}
