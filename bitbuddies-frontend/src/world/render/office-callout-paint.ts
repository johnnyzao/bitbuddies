import type { BubbleContent } from './office-bubble-policy';

type Tone = BubbleContent['tone'];
type Colors = readonly [surface: string, rule: string, content: string];
type Fonts = { caption: string; voice: string };
type Callout = Pick<BubbleContent, 'tone' | 'icon' | 'alpha'> & {
  x: number; y: number; w: number; h: number;
  chip: boolean; fitted: string; lifted: boolean;
};

const inks: Record<Tone, Colors> = {
  info: ['#fffdf8','rgba(40,48,66,0.22)','#232a36'],
  say: ['#ffffff','rgba(40,48,66,0.38)','#1d2330'],
  shell: ['#1d2433','#4b5d7e','#b9f6b4'],
  deliver: ['#e2f0ff','#7aa7d9','#17324f'],
  alert: ['#ffcf4a','#c58f10','#3b2a00'],
};

export function calloutAnchor(left: number, width: number, head: number): number {
  const first = left+8;
  if (width <= 16) return first;
  const last = left+width-8;
  const point = Math.round(head);
  return point < first ? first : point > last ? last : point;
}

function pointer(ctx: CanvasRenderingContext2D, anchor: number, floor: number, overhang: number): void {
  const ledge = floor - overhang;
  ctx.beginPath();
  ctx.moveTo(anchor - 4.5, ledge);
  ctx.lineTo(anchor, floor + 5);
  ctx.lineTo(anchor + 4.5, ledge);
}

function caption(ctx: CanvasRenderingContext2D, callout: Callout, fonts: Fonts, measure: (font: string, text: string) => number) {
  const voice = callout.tone === 'say' && !callout.chip;
  const baseline = callout.y + callout.h / 2 + 1;
  const onlyGlyph = callout.chip || !callout.fitted;
  ctx.font = voice ? fonts.voice : fonts.caption;
  if (onlyGlyph || voice) {
    ctx.textAlign = 'center';
    ctx.fillText(onlyGlyph ? callout.icon || '…' : callout.fitted, callout.x + callout.w / 2, baseline);
  } else {
    ctx.textAlign = 'left';
    const start = callout.x + 7;
    const advance = callout.icon ? measure(fonts.caption, callout.icon) + 4 : 0;
    if (advance) ctx.fillText(callout.icon, start, baseline);
    ctx.fillText(callout.fitted, start + advance, baseline);
  }
}

/** Paint a settled callout, leaving the collision layout and the caller's canvas state intact. */
export function paintOfficeCallout(ctx: CanvasRenderingContext2D, callout: Callout, head: number, now: number,
  fonts: Fonts, measure: (font: string, text: string) => number): void {
  const { x, y, w, h, tone } = callout;
  const [paper, border, letters] = inks[tone];
  const floor = y + h;
  const anchor = calloutAnchor(x,w,head);
  ctx.save();
  ctx.globalAlpha = callout.alpha;
  ctx.strokeStyle = border;
  if (callout.lifted) {
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(anchor + .5,floor);
    ctx.lineTo(anchor + .5,floor+h+11);
    ctx.stroke();
  }
  if (tone === 'alert') {
    const scale = 1 + .035 * Math.sin(now/160);
    ctx.translate(head,floor);
    ctx.scale(scale,scale);
    ctx.translate(-head,-floor);
  }

  const shell = (shift: number, inset: number, fill: string, outline: boolean) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.roundRect(x+inset,y+shift+inset,w-2*inset,h-2*inset,7);
    ctx.fill();
    if (outline) ctx.stroke();
  };
  ctx.lineWidth = 1;
  shell(2,0,'rgba(16,20,32,0.22)',false);
  shell(0,.5,paper,true);
  pointer(ctx,anchor,floor,1);
  ctx.closePath();
  ctx.fill();
  pointer(ctx,anchor,floor,.5);
  ctx.stroke();
  ctx.fillRect(anchor-4,floor-2,8,2);

  ctx.fillStyle = letters;
  caption(ctx,callout,fonts,measure);
  ctx.restore();
}
