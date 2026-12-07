import { tr } from '../../../../shared/i18n';
import { iconFrames, iconPixels } from '../../ui/circuit-icons';
import type { RoomFx } from '../sim/github';
import { SHORT_LABEL_FONT } from '../typography';
import { fxFade } from './office-room-effects';

const font = `13px ${SHORT_LABEL_FONT}`;
const height = 22;
const inset = 6;
const gutter = 36;
const rocketSize = 16;
const rocketGap = 3;
const swatches = ['#ff4d6d', '#3fa7ff', '#3ddc84', '#b06bff'];
type Point = readonly [x: number, y: number];

export interface BannerRect { x: number; y: number; w: number; h: number }

let rocketFrames: HTMLCanvasElement[] | undefined;

function drawRibbonRocket(ctx: CanvasRenderingContext2D, x: number, y: number, age: number): void {
  rocketFrames ??= Array.from({ length: iconFrames('activity', 'push') }, (_, frame) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = rocketSize;
    const painter = canvas.getContext('2d')!;
    iconPixels('activity', 'push', frame).forEach((color, i) => {
      if (!color) return;
      painter.fillStyle = color;
      painter.fillRect(i % rocketSize, Math.floor(i / rocketSize), 1, 1);
    });
    return canvas;
  });
  const frame = Math.floor(age / 380) % rocketFrames.length;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(rocketFrames[frame], x, y);
}

function polygon(vertices: readonly Point[]): Path2D {
  const shape = new Path2D();
  shape.moveTo(...vertices[0]);
  for (const point of vertices.slice(1)) shape.lineTo(...point);
  shape.closePath();
  return shape;
}

export function officeRibbon(fx: RoomFx, cx: number, top: number, maxWidth: number, now: number,
  fit: (font: string, text: string, maxWidth: number) => string, measure: (font: string, text: string) => number,
  showRocket = true,
) {
  const opacity = fxFade(fx, now);
  if (!(opacity > 0)) return null;
  const age = now - fx.start;
  const celebrating = fx.kind === 'party';
  const running = fx.kind === 'ci_running';
  const rocket = running && showRocket;
  const iconSpace = rocket ? rocketSize + rocketGap : 0;
  const fallback = running ? 'CI' : celebrating ? '🎉' : '🚨';
  const text = fx.text === 'CI passed' ? tr("CI passed") : fx.text;
  const caption = running
    ? (fx.branch ? tr("CI running · {0}", [fx.branch]) : tr("CI running"))
    : fallback + ' ' + text;
  const label = maxWidth >= 70 + iconSpace && fit(font, caption, maxWidth - gutter - iconSpace);
  const expanded = !!label && label !== '…';
  const contentWidth = expanded ? measure(font, label) + iconSpace : rocketSize;
  const width = expanded ? Math.round(contentWidth + gutter) : height;
  const reserve: BannerRect = {
    x: expanded ? Math.round(cx - width / 2) : cx - width / 2,
    y: Math.round(top - 10 * Math.max(0, 1 - age / 260) + (celebrating ? 1.5 * Math.sin(age / 320) : 0)),
    w: width, h: height,
  };
  return {
    reserve, expanded, celebrating, running, age, opacity,
    rocketX: rocket ? Math.round(cx - contentWidth / 2) : undefined,
    textX: expanded ? Math.round(cx + iconSpace / 2) : cx,
    text: expanded ? label : rocket ? '' : fallback,
    body: running ? '#a9e9e9' : celebrating ? '#ffcf3a' : Math.sin(age / 700 * 2 * Math.PI) > 0 ? '#ef3340' : '#c8202e',
    edge: running ? '#34576a' : celebrating ? '#c98a12' : '#7a0d16',
    ink: running ? '#151c1f' : celebrating ? '#3a2606' : '#ffffff',
  };
}

export function drawFxBanner(
  ctx: CanvasRenderingContext2D, fx: RoomFx, cx: number, top: number, maxWidth: number, now: number,
  fit: (font: string, text: string, maxWidth: number) => string, measure: (font: string, text: string) => number,
  showRocket = true,
): BannerRect | null {
  const ribbon = officeRibbon(fx, cx, top, maxWidth, now, fit, measure, showRocket);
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
  if (ribbon.expanded && ribbon.running) {
    const travel = (ribbon.age / 1400) % 1;
    ctx.fillStyle = ribbon.edge;
    ctx.fillRect(Math.round(x + 12 + travel * (w - 26)), y + h - 4, 3, 2);
  }
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = ribbon.expanded ? ribbon.ink : ribbon.body;
  if (!ribbon.expanded) ctx.fillStyle = '#000000';
  if (ribbon.rocketX !== undefined) drawRibbonRocket(ctx, ribbon.rocketX, y + (h - rocketSize) / 2, ribbon.age);
  if (ribbon.text) ctx.fillText(ribbon.text, ribbon.textX, y + h / 2 + 1);
  ctx.restore();
  return ribbon.reserve;
}
