import { BITBUDDIES_SUBAGENT_LANYARD } from '../api';
import { shade } from '../core/color';
import type { PixelBuf } from '../core/pixbuf';

type View = 'down' | 'up' | 'side';

// One clasp and two marks on the face. The edge-on pass is clipped into its side silhouette.
const pass: Record<View, { x: number; rows: readonly string[] }> = {
  down: { x: 9, rows: ['.C..C.', '..CC..', '...C..', '..S...', '.IPPI.', '.PPIP.', '..PP..'] },
  side: { x: 8, rows: ['...C', '..C.', '..S.', '.PI.', '.PP.', '..P.'] },
  up: { x: 9, rows: ['.CCCC.', 'S....S'] },
};

export function paintOfficePass(
  buffer: PixelBuf,
  view: View,
  offset: { lean: number; lift: number },
  color: string | null,
  contrastingCord: string,
): void {
  if (!color) return;
  const cord = color === BITBUDDIES_SUBAGENT_LANYARD ? contrastingCord : color;
  const { x, rows } = pass[view];
  buffer.stamp(rows, x + (view === 'side' ? offset.lean : 0), 18 + offset.lift, {
    C: cord,
    S: shade(cord, -0.10),
    P: '#f6f4ee',
    I: '#5d788d',
  });
}
