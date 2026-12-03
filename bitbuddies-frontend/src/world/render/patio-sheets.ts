import { PATIO_HEIGHT, PATIO_WIDTH, type PatioKind } from '../layout/patios';
import vineyard from './patio-assets/patio-0.png';
import koi from './patio-assets/patio-1.png';
import pottery from './patio-assets/patio-2.png';
import chess from './patio-assets/patio-3.png';
import playingChess from './patio-assets/patio-3-play.png';
import observatory from './patio-assets/patio-4.png';

const urls: Record<PatioKind, string> = { vineyard, koi, pottery, chess, observatory };
const sheets = new Map<string, HTMLImageElement>();
let motionPreference: MediaQueryList | undefined;

function loadSheet(url: string): HTMLImageElement | undefined {
  let sheet = sheets.get(url);
  if (!sheet) {
    sheet = new Image();
    sheet.src = url;
    sheets.set(url, sheet);
  }
  return sheet.complete && sheet.naturalWidth ? sheet : undefined;
}

/** Draw a patio on the native grid. Reduced motion skips the in-between chess frames. */
export function drawPatio(ctx: CanvasRenderingContext2D, kind: PatioKind, x: number, y: number, now: number, chessStart?: number): void {
  const game = kind === 'chess' && chessStart !== undefined ? loadSheet(playingChess) : undefined;
  const sheet = game ?? loadSheet(urls[kind]);
  if (!sheet) return;
  motionPreference ??= matchMedia('(prefers-reduced-motion: reduce)');
  const frame = game && chessStart !== undefined
    ? Math.min(5, Math.max(0, Math.floor((now - chessStart) / 1200)))
    : Math.floor(now / 185) % 6;
  const sx = (motionPreference.matches ? game ? frame - frame % 2 : 0 : frame) * PATIO_WIDTH;
  ctx.drawImage(sheet, sx, 0, PATIO_WIDTH, PATIO_HEIGHT, x, y, PATIO_WIDTH, PATIO_HEIGHT);
}
