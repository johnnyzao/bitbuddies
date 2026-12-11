// Original 16 × 16 BitBuddies badge. The opening and central bit echo the R03 visor.
const rows = [
  '................', '................', '......dddd......', '....ddiiiidd....',
  '...diihhhhiid...', '..diih....hiid..', '..di........id..', '..di...ii...id..',
  '..di...ii...id..', '..di........id..', '..diih....hiid..', '...diiiiiiiid...',
  '....ddiiiidd....', '......dddd......', '................', '................',
] as const;
const colors: Record<string, string> = { d: '#151c1f', i: '#a9e9e9', h: '#f2fbff' };

export function paintDotMark(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.save();
  rows.forEach((row, dy) => [...row].forEach((value, dx) => {
    if (value === '.') return;
    ctx.fillStyle = colors[value];
    ctx.fillRect(Math.round(x) + dx, Math.round(y) + dy, 1, 1);
  }));
  ctx.restore();
}
