import type { Rect, SpriteRectName } from '../api';
import type { PixelBuf } from './pixbuf';

export type Rects = Partial<Record<SpriteRectName, Rect>>;

/** Pure Sprite Equivalent: buffer + anchor + dynamic regions. */
export interface BufSprite {
  buf: PixelBuf;
  ax: number;
  ay: number;
  rects?: Rects;
}
