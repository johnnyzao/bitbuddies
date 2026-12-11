import type { FurnitureSprites } from './api';
import { drawIntelligenceCube, INTELLIGENCE_CUBE_BOUNDS, INTELLIGENCE_CUBE_PHASES } from './intelligence-cube';
import { INTELLIGENCE_STATIONS, INTELLIGENCE_TABLE } from './intelligence-table-spec';

/** Astra's approved native round-table study, adapted to ten distinct stations. */
export type IntelligenceLaptopState = 'empty' | 'closed' | 'open' | 'typing';

type Point = readonly [number, number];
type Paint = (color: string, x: number, y: number, width?: number, height?: number) => void;

const day = {
  edge: '#54423d', shade: '#75513e', skirt: '#986646', bevel: '#dfb483',
  pine: '#c99765', pineLight: '#d3a372', fibre: '#b88155', grain: '#dab07f', glint: '#efd09b',
};
const night: typeof day = {
  edge: '#3e393b', shade: '#5c4840', skirt: '#80604c', bevel: '#b59474',
  pine: '#ac8667', pineLight: '#b59070', fibre: '#98765c', grain: '#bc997a', glint: '#cba98a',
};

function ellipse(paint: Paint, color: string, cx: number, cy: number, rx: number, ry: number) {
  for (let dy = -ry; dy <= ry; dy++) {
    const span = Math.floor(rx * Math.sqrt(1 - (dy / (ry + 0.4)) ** 2));
    paint(color, cx - span, cy + dy, 2 * span + 1);
  }
}

function face(paint: Paint, color: string, corners: Point[]) {
  const rows = corners.map(([, y]) => y);
  for (let y = Math.floor(Math.min(...rows)); y < Math.max(...rows); y++) {
    const scan = y + 0.5;
    const hits: number[] = [];
    for (let i = 0; i < corners.length; i++) {
      const [x0, y0] = corners[i];
      const [x1, y1] = corners[(i + 1) % corners.length];
      if ((y0 > scan) !== (y1 > scan)) hits.push(x0 + (scan - y0) * (x1 - x0) / (y1 - y0));
    }
    if (hits.length !== 2) continue;
    const left = Math.ceil(Math.min(...hits) - 0.5);
    const right = Math.ceil(Math.max(...hits) - 0.5);
    if (right > left) paint(color, left, y, right - left);
  }
}

function drawTable(ink: Paint, wood: typeof day) {
  // Resample the original stepped scanlines on the native pixel grid.
  const scale = (value: number, ratio: number) => Math.round(value * ratio);
  const paint: Paint = (color, x, y, w=1, h=1) => {
    const x0=scale(x,1.23), y0=scale(y,1.17);
    ink(color,x0,y0,Math.max(1,scale(x+w,1.23)-x0),Math.max(1,scale(y+h,1.17)-y0));
  };
  ellipse(paint, '#27292c35', 61, 58, 46, 14);
  // The split trestles share the pine, oak and end-grain colours of the office desks.
  for (const x of [30, 85]) {
    face(paint, wood.edge, [[x-1,48],[x+5,48],[x+4,62],[x+8,69],[x+5,70],[x+1,65],[x-3,72],[x-8,72],[x-2,60]]);
    face(paint, wood.skirt, [[x,51],[x+3,51],[x+1,62],[x-4,70],[x-6,70],[x-1,60]]);
    paint(wood.bevel, x-6, 70, 3);
  }
  ellipse(paint, wood.edge, 60, 41, 54, 25);
  ellipse(paint, wood.shade, 60, 40, 54, 25);
  ellipse(paint, wood.skirt, 60, 39, 54, 25);
  ellipse(paint, wood.bevel, 60, 37, 54, 25);
  ellipse(paint, wood.edge, 60, 36, 54, 25);
  // Cast the boards against the curved outline, leaving the edge intact.
  for (let y = 12; y <= 60; y++) {
    const span = Math.floor(53 * Math.sqrt(1 - ((y-36) / 24.5) ** 2));
    const seam = (y - 14) % 9;
    const color = seam === 0 ? wood.fibre : seam === 1 ? wood.grain
      : Math.floor((y-14) / 9) % 2 === 0 ? wood.pineLight : wood.pine;
    paint(color, 60-span, y, 2*span+1);
  }
  // Sparse growth rings follow the boards. The knot stays visible between seats.
  paint(wood.grain, 44, 15, 16);
  paint(wood.fibre, 19, 30, 10);
  paint(wood.fibre, 28, 29, 6);
  paint(wood.grain, 88, 35, 12);
  paint(wood.fibre, 37, 45, 7);
  paint(wood.fibre, 43, 44, 5);
  paint(wood.fibre, 43, 46, 4);
  paint(wood.fibre, 48, 45, 9);
  paint(wood.grain, 44, 45, 3);
  paint(wood.grain, 52, 57, 14);
  paint(wood.glint, 48, 61, 25);
  // Two brass pins fix a small enamel maker's plate into the front apron.
  paint(wood.shade, 55, 62, 11, 3);
  paint('#486664', 56, 62, 9, 2);
  paint('#a9e9e9', 59, 62, 3);
  paint('#b29254', 55, 63);
  paint('#b29254', 65, 63);
}

function drawLaptop(paint: Paint, index: number, state: IntelligenceLaptopState) {
  if (state === 'empty') return;
  const station = INTELLIGENCE_STATIONS[index];
  const [x,y] = station.laptop;
  const { mirror } = station;
  const rear = station.orientation === 'rear';
  const side = station.orientation === 'side';
  // u runs along the hinge, v towards the typist. Height lifts the lid towards
  // the centre of the table, so the two far seats show the back of their lids.
  const tangent: Point = side ? [2,4] : [7,rear ? -2 : 2];
  const towardsSeat: Point = side ? [-8,1] : [-3,rear ? -4 : 4];
  function point(u: number, v: number, height: number): Point {
    return [x + mirror * (u*tangent[0] + (v-1)*towardsSeat[0] + height*0.12),
      y + u*tangent[1] + (v-1)*towardsSeat[1] - height];
  }
  function panel(color: string, u0: number, u1: number, v0: number, v1: number, h0: number, h1: number) {
    face(paint, color, [point(u0,v0,h0), point(u1,v0,h0), point(u1,v1,h1), point(u0,v1,h1)]);
  }
  const active = state === 'typing';
  panel('#594b4280', -1.05,1.12,-0.05,1.12,-1,-1);
  panel('#24333a', -1,1,-0.06,1.08,-0.6,-0.6);
  panel('#87999d', -1,1,-0.06,1.04,0.5,0.5);
  if (state === 'closed') {
    panel('#41535b', -1,1,-0.06,1.03,1.2,1.2);
    panel('#71858b', -0.91,0.94,0.02,0.91,1.4,1.4);
    const [markX,markY] = point(0,0.5,1.5);
    paint('#a5b7b6', Math.floor(markX), Math.floor(markY), 2);
    return;
  }
  panel('#40545c', -0.8,0.8,0.08,0.63,0.6,0.6);
  panel('#a4b2b1', -0.25,0.25,0.69,0.95,0.65,0.65);
  panel('#263940', -1,1,0,0,0.45,8.5);
  panel(rear ? '#70868c' : '#829498', -0.90,0.91,0,0,1.1,7.8);
  if (rear) {
    const [markX,markY] = point(0,0,4.7);
    paint('#a7b8b8', Math.floor(markX), Math.floor(markY), 2);
    // At the far seats the active display is visible as light on the hands'
    // side of the upper rim. Keep the outside of its metal lid opaque.
    if (active) panel('#a9e9e9', -0.78,0.73,0,0,7.5,8.6);
  } else {
    panel(active ? '#72b6ba' : '#344e59', -0.8,0.8,0,0,1.8,7.25);
    if (active) {
      panel('#c3eeee', -0.63,0.32,0,0,5.25,6.35);
      panel('#467e89', -0.63,-0.06,0,0,3.55,4.55);
    }
  }
}


function redraw(sprites: FurnitureSprites, phase: number, laptops: readonly IntelligenceLaptopState[]) {
  const { canvas } = sprites.base;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const paint: Paint = (color, x, y, width = 1, height = 1) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, width, height);
  };
  drawTable(paint, phase >= INTELLIGENCE_CUBE_PHASES ? night : day);
  for (let i=0;i<3;i++) drawLaptop(paint,i,laptops[i]);
  drawIntelligenceCube(ctx, INTELLIGENCE_TABLE.cubeX, INTELLIGENCE_TABLE.cubeY, phase);
  for (let i=3;i<laptops.length;i++) drawLaptop(paint,i,laptops[i]);
}

/** A renderer owns its frames so one office or replay cannot change another's table. */
export class IntelligenceTableArt {
  private readonly phases = new Map<number, FurnitureSprites>();
  private readonly laptops = Array<IntelligenceLaptopState>(INTELLIGENCE_STATIONS.length).fill('empty');

  sync(next: readonly IntelligenceLaptopState[]): void {
    let changed = false;
    for (let i=0;i<this.laptops.length;i++) {
      const state=next[i]??'empty';
      if (state===this.laptops[i]) continue;
      this.laptops[i]=state;
      changed=true;
    }
    if (changed) this.phases.forEach((sprites,phase)=>redraw(sprites,phase,this.laptops));
  }

  frame(state = 0): FurnitureSprites {
    const phase = Number.isFinite(state) ? Math.min(2*INTELLIGENCE_CUBE_PHASES-1, Math.max(0, Math.floor(state))) : 0;
    const cached = this.phases.get(phase);
    if (cached) return cached;
    const { width,height,ax,ay,cubeX,cubeY }=INTELLIGENCE_TABLE;
    const canvas = document.createElement('canvas');
    canvas.width=width;
    canvas.height=height;
    const bounds = INTELLIGENCE_CUBE_BOUNDS;
    const terminal = { ...bounds, x: cubeX + bounds.x, y: cubeY + bounds.y };
    const sprites = { base: { canvas, ax, ay, rects: { terminal } } };
    redraw(sprites,phase,this.laptops);
    this.phases.set(phase,sprites);
    return sprites;
  }
}
