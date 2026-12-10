import { BRAIN_BODY } from './intelligence-mark';

// Variant D from the approved Intelligence desk study. The origin is at the
// foot of the vitrine, on the same worktop line as the previous prop.
export const INTELLIGENCE_CUBE_BOUNDS = { x: -13, y: -26, w: 28, h: 26 } as const;
export const INTELLIGENCE_CUBE_PHASES = 3;
// Keep the contact point ten pixels down from the start of the tabletop sprite.
const tableContact = 10;
export const INTELLIGENCE_CUBE_HEADROOM = INTELLIGENCE_CUBE_BOUNDS.h - tableContact;

export interface CubeTransition { from: number; to: number; start: number; duration: number }

export function intelligenceCubeStrength({ from, to, start, duration }: CubeTransition, now: number): number {
  const t = duration ? Math.min(1, Math.max(0, (now - start) / duration)) : 1;
  return from + (to - from) * t * t * (3 - 2 * t);
}

export function intelligenceCubeState(transition: CubeTransition, now: number, night: boolean): number {
  return Math.round(intelligenceCubeStrength(transition, now) * (INTELLIGENCE_CUBE_PHASES - 1))
    + (night ? INTELLIGENCE_CUBE_PHASES : 0);
}

type CubeInk = Pick<CanvasRenderingContext2D, 'fillStyle' | 'fillRect'>;
type Point = readonly [number, number];

export function drawIntelligenceCubeOnTable(ctx: CubeInk, x: number, phase: number) {
  const y = INTELLIGENCE_CUBE_HEADROOM + tableContact;
  drawIntelligenceCube(ctx, x, y, phase);
  const bounds = INTELLIGENCE_CUBE_BOUNDS;
  return { ...bounds, x: x + bounds.x, y: y + bounds.y };
}

export function drawIntelligenceCube(ctx: CubeInk, x: number, y: number, phase: number): void {
  const night = phase >= INTELLIGENCE_CUBE_PHASES;
  const rise = phase % INTELLIGENCE_CUBE_PHASES;
  const ice = '#a9e9e9', white = '#f2fbff', outline = '#365766';
  const rect = (color: string, dx: number, dy: number, w = 1, h = 1) => {
    ctx.fillStyle = color;
    ctx.fillRect(x + dx, y + dy, w, h);
  };
  // Rasterize the stepped faces one row at a time to keep the 1 px edges crisp.
  const face = (color: string, points: readonly Point[]) => {
    const ys = points.map(p => p[1]);
    for (let dy = Math.min(...ys); dy < Math.max(...ys); dy++) {
      const crossings: number[] = [];
      for (let i = 0; i < points.length; i++) {
        const [ax, ay] = points[i];
        const [bx, by] = points[(i + 1) % points.length];
        if ((ay > dy + .5) !== (by > dy + .5)) {
          crossings.push(ax + (dy + .5 - ay) * (bx - ax) / (by - ay));
        }
      }
      crossings.sort((a, b) => a - b);
      for (let i = 0; i + 1 < crossings.length; i += 2) {
        const left = Math.ceil(crossings[i] - .5);
        const right = Math.ceil(crossings[i + 1] - .5);
        if (right > left) rect(color, left, dy, right - left);
      }
    }
  };
  const brain = (color: string, tx: number, ty: number) => {
    BRAIN_BODY.forEach((row, dy) => {
      for (let dx = 0; dx < row.length; dx++) if (row[dx] === '#') rect(color, tx + dx, ty + dy);
    });
  };

  face('#23333a', [[-13,-5],[-7,-9],[15,-9],[15,-4],[9,-1],[-12,-1],[-13,-2]]);
  face('#8b9b9d', [[-13,-5],[-7,-9],[15,-9],[9,-5],[7,-4],[-12,-4]]);
  rect('#4e6673', -12,-4,20,2);
  rect('#a5b3b0', -11,-4,15);
  rect(ice, 5,-3,2);
  rect('#28363b', -10,-1,3);
  rect('#28363b', 5,-1,3);

  face(night ? '#5277829c' : '#779aa48a', [[-12,-22],[-6,-26],[14,-26],[8,-22]]);
  face(night ? '#315364c7' : '#476878b5', [[8,-22],[14,-26],[14,-9],[8,-5]]);
  face(night ? '#40616d83' : '#88afb085', [[-12,-22],[8,-22],[8,-5],[-12,-5]]);
  rect('#75999d', -6,-25,1,16);
  rect('#89aba9', -6,-9,16);
  brain('#244650', -9,-22-rise);
  brain(ice, -9,-23-rise);
  rect(white, -6,-19-rise,2);
  rect(white, 0,-19-rise,2);

  rect(outline, -12,-22,1,17);
  rect('#8fb6bc', -11,-21,1,15);
  rect('#aac6c7', -11,-22,19);
  rect('#70939e', 7,-21,1,15);
  rect(outline, 8,-22,1,17);
  rect('#678997', 13,-26,1,17);
  rect('#cee1db', -6,-26,19);
  for (let i = 0; i < 3; i++) {
    rect('#abbfc0', -12+i*2,-23-i,2);
    rect('#bed4d3', 8+i*2,-23-i,2);
    rect('#65838c', 8+i*2,-6-i,2);
  }
  rect(white, -11,-22,4);
  rect('#d4e6df', -10,-20,1,3);
  rect('#a1c6c7', 11,-21,1,4);
  rect('#a1c6c7', 10,-17,1,2);
  rect(rise ? white : '#a9c5c6', 6,-22,2);
}
