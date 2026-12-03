import type { RoomFx } from '../sim/github';
import { SHORT_LABEL_FONT } from '../typography';
import { fxFade } from './office-room-effects';

const font = `13px ${SHORT_LABEL_FONT}`;
const height = 22;
const inset = 6;
const gutter = 36;
const swatches = ['#ff4d6d', '#3fa7ff', '#3ddc84', '#b06bff'];
type Point = readonly [x: number, y: number];

export interface BannerRect { x: number; y: number; w: number; h: number }

function polygon(vertices: readonly Point[]): Path2D {
  const shape = new Path2D();
  shape.moveTo(...vertices[0]);
  for (const point of vertices.slice(1)) shape.lineTo(...point);
  shape.closePath();
  return shape;
}

export function officeRibbon(fx: RoomFx, cx: number, top: number, maxWidth: number, now: number,
  fit: (font: string, text: string, maxWidth: number) => string, measure: (font: string, text: string) => number) {
  const opacity = fxFade(fx, now);
  if (!(opacity > 0)) return null;
  const age = now - fx.start;
  const celebrating = fx.kind === 'party';
  const fallback = celebrating ? '🎉' : '🚨';
  const label = maxWidth >= 70 && fit(font, fallback + ' ' + fx.text, maxWidth - gutter);
  const expanded = !!label && label !== '…';
  const width = expanded ? Math.round(measure(font, label) + gutter) : height;
  const reserve: BannerRect = {
    x: expanded ? Math.round(cx - width / 2) : cx - width / 2,
    y: Math.round(top - 10 * Math.max(0, 1 - age / 260) + (celebrating ? 1.5 * Math.sin(age / 320) : 0)),
    w: width, h: height,
  };
  return {
    reserve, expanded, celebrating, opacity, text: expanded ? label : fallback,
    body: celebrating ? '#ffcf3a' : Math.sin(age / 700 * 2 * Math.PI) > 0 ? '#ef3340' : '#c8202e',
    edge: celebrating ? '#c98a12' : '#7a0d16',
    ink: celebrating ? '#3a2606' : '#ffffff',
  };
}

export function drawFxBanner(
  ctx: CanvasRenderingContext2D, fx: RoomFx, cx: number, top: number, maxWidth: number, now: number,
  fit: (font: string, text: string, maxWidth: number) => string, measure: (font: string, text: string) => number,
): BannerRect | null {
  const ribbon = officeRibbon(fx, cx, top, maxWidth, now, fit, measure);
  if (!ribbon) return null;
  const { reserve: {x,y,w,h} } = ribbon;
  const silhouette = ribbon.expanded
    ? polygon([[x,y],[x+w,y],[x+w-inset,y+h/2],[x+w,y+h],[x,y+h],[x+inset,y+h/2]])
    : new Path2D();
  if (!ribbon.expanded) silhouette.arc(cx, y + h / 2, h / 2, 0, Math.PI * 2);
  const offset = ribbon.expanded ? 2 : 1.5;
  ctx.save();
  ctx.globalAlpha = ribbon.opacity;
  const layer = (ink: string, dy: number) => {
    ctx.translate(0, dy);
    ctx.fillStyle = ink;
    ctx.fill(silhouette);
    ctx.translate(0, -dy);
  };
  layer(ribbon.expanded ? 'rgba(16,20,32,0.28)' : 'rgba(16,20,32,0.25)', offset);
  if (ribbon.expanded) layer(ribbon.edge, 1);
  layer(ribbon.body, 0);
  if (ribbon.expanded && ribbon.celebrating) {
    for (let flag = 0, center = x + 12; center < x + w - 12; flag++, center += 9) {
      ctx.fillStyle = swatches[flag % swatches.length];
      ctx.fill(polygon([[center-3,y],[center+3,y],[center,y+4]]));
    }
  }
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = ribbon.expanded ? ribbon.ink : ribbon.body;
  if (!ribbon.expanded) ctx.fillStyle = '#000000';
  ctx.fillText(ribbon.text, ribbon.expanded ? Math.round(cx) : cx, y + h / 2 + 1);
  ctx.restore();
  return ribbon.reserve;
}
