type Run = readonly [x: number, y: number, width: number];

const back: readonly Run[] = [
  [-12, 0, 1], [-11, -1, 2], [-9, -2, 2], [-7, -3, 3], [-4, -4, 9],
  [5, -3, 3], [8, -2, 2], [10, -1, 2], [12, 0, 1],
];
const front: readonly Run[] = [
  [-12, 1, 1], [-11, 2, 3], [-8, 3, 4], [-4, 4, 10], [6, 3, 2],
];
const backFoam: readonly Run[] = [[7, -3, 2], [9, -2, 2]];
const frontFoam: readonly Run[] = [[-11, 1, 3], [-8, 2, 2]];

export function drawHoverRing(
  ctx: CanvasRenderingContext2D, x: number, y: number, elapsed: number, night: boolean, foreground: boolean,
): void {
  const base = night ? '#28536f' : '#21506c';
  const foam = night ? '#a9defe' : '#d1e0e7';
  const stroke = (runs: readonly Run[], color: string) => {
    ctx.fillStyle = color;
    for (const [dx, dy, width] of runs) ctx.fillRect(x + dx, y + dy, width, 1);
  };

  if (!foreground) {
    stroke(back, base);
    stroke(backFoam, foam);
    return;
  }
  stroke(front, base);
  stroke(frontFoam, foam);
  // The steps of the crest complete the right side of the front arch.
  if (elapsed >= 60) {
    ctx.fillStyle = base;
    ctx.fillRect(x + 8, y + 2, 3, 1);
    ctx.fillStyle = foam;
    ctx.fillRect(x + 8, y + 1, 3, 1);
  }
  if (elapsed >= 120) {
    ctx.fillStyle = base;
    ctx.fillRect(x + 11, y + 1, 2, 1);
    ctx.fillStyle = foam;
    ctx.fillRect(x + 11, y, 2, 1);
  }
}
