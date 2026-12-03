import design from '../../../../identity/assets/brand/bitbuddies/design.json';

export type AgentLabelFocus = 'idle' | 'hover' | 'selected';

const GRID = 16;
export const AGENT_BIT_SLOT = GRID + 4;
export const LABEL_INK = design.palette.Y;
export const LABEL_ICE = design.palette.M;
export const LABEL_PALE = design.palette.W;

export function agentLabelFocus(id: string, selection: string | null, hover: string | null): AgentLabelFocus {
  return id === selection ? 'selected' : id === hover ? 'hover' : 'idle';
}

/** Keep the same anchor and room in collision detection before either bit appears. */
export function agentLabelRect(headX: number, baseWidth: number, viewportWidth: number) {
  const width = baseWidth + AGENT_BIT_SLOT;
  const anchor = Math.round(headX - baseWidth / 2);
  const x = headX < 0 || headX > viewportWidth ? anchor : Math.max(2, Math.min(anchor, viewportWidth - width - 2));
  return { x, width };
}

const palette: Readonly<Record<string, string>> = design.palette;
const bits = [0, 1].map(half => design.frames[0].rows16.flatMap((row, y) =>
  [...row].flatMap((key, x) => (Math.floor(x / 8) === half && palette[key] ? [{ x, y, color: palette[key] }] : [])),
));

/** The actual 16 px mark, split on the transparent column between the two figures. */
export function drawAgentLabelBits(
  ctx: Pick<CanvasRenderingContext2D, 'fillStyle' | 'fillRect'>,
  x: number,
  y: number,
  height: number,
  focus: AgentLabelFocus,
  selectedAge: number,
): void {
  if (focus === 'idle') return;
  const top = Math.round(y + (height - GRID) / 2);
  const lift = selectedAge < 60 ? 2 : selectedAge < 120 ? 1 : 0;
  for (let half = 0; half < (focus === 'selected' ? 2 : 1); half++) {
    for (const pixel of bits[half]) {
      const py = top + pixel.y + (half === 1 ? lift : 0);
      if (py < y || py >= y + height) continue;
      ctx.fillStyle = pixel.color;
      ctx.fillRect(x + pixel.x, py, 1, 1);
    }
  }
}
