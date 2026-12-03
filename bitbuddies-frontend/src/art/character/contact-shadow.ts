import type { PixelBuf } from '../core/pixbuf';

export function paintContactShadow(buf: PixelBuf, x: number, y: number, airborne = false): void {
  buf.shadow(x, y, airborne ? 4 : 6, 1, '#34434b', .18);
}
