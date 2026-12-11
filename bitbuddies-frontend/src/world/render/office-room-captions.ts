import type { Rect } from '../../art/api';

type Ink = { width(font: string, value: string): number; span(font: string, value: string, available: number): string };
type Lamp = { color: string; provider?: string };
export type OfficeCaptionFonts = {
  room: string;
  core: string;
  smallCore: string;
  counter: string;
  sign(size: number): string;
};
type Placement = (x: number, y: number, width: number, height: number) => void;
type AccountLamp = (id: string) => Lamp | undefined;
type DrawLamp = (x: number, y: number, radius: number, lamp: Lamp) => void;

export function sizeRoomCaption(ink: Ink, fonts: Pick<OfficeCaptionFonts, 'room' | 'counter'>,
  name: string, limit: number, initialLights: readonly Lamp[], count: number) {
  const padding = 18;
  let lights = initialLights;
  let counter = count > 0 ? String(count) : '';
  let counterSpace = counter ? ink.width(fonts.counter, counter) + 14 : 0;
  const combinedWidth = () => padding + lights.length * 10 + counterSpace;
  let title = ink.span(fonts.room, name, Math.min(180, limit - combinedWidth()));
  // Give a readable room name the whole line when its markers take too much room.
  if (title.length < Math.min(7, name.length)) {
    const solo = ink.span(fonts.room, name, limit - padding);
    if (solo.length >= 4) {
      lights = [];
      counter = '';
      counterSpace = 0;
      title = solo;
    }
  }
  const abbreviated = title !== name && title.length < 4;
  const titleSpace = abbreviated ? 0 : ink.width(fonts.room, title);
  const width = Math.round(abbreviated ? Math.max(12, combinedWidth() - 8) : combinedWidth() + titleSpace);
  return { title, abbreviated, titleSpace, width, lights, counter, counterSpace };
}

/** Local screen-space captions. Geometry is resolved before painting so every label can reserve its footprint. */
export class OfficeRoomCaptions {
  constructor(private readonly canvas: CanvasRenderingContext2D, private readonly ink: Ink,
    private readonly fonts: OfficeCaptionFonts, private readonly account: AccountLamp,
    private readonly lamp: DrawLamp, private readonly reserve: Placement) {}

  private capsule(x: number, y: number, w: number, h: number, radius: number | [number, number, number, number], fill: string) {
    const brush = this.canvas;
    brush.fillStyle = fill;
    brush.beginPath();
    brush.roundRect(x, y, w, h, radius);
    brush.fill();
  }

  private label(value: string, font: string, color: string, x: number, y: number) {
    const brush = this.canvas;
    brush.font = font;
    brush.fillStyle = color;
    brush.fillText(value, x, y);
  }

  room(name: string, center: number, bottom: number, limit: number, ids: readonly string[], count: number, accent: string, lit: boolean, sticky = false): Rect {
    const lamps: Lamp[] = [];
    for (const id of ids) {
      const lamp = this.account(id);
      if (lamp) lamps.push(lamp);
    }
    const plate = sizeRoomCaption(this.ink, this.fonts, name, limit, lamps, count);
    const h = 22, x = Math.round(center - plate.width / 2), y = Math.round(bottom - 4 - h);
    const brush = this.canvas;
    brush.save();
    brush.globalAlpha = sticky ? (lit ? .96 : .86) : (lit ? 1 : .8);
    this.capsule(x, y + 2, plate.width, h, 7, 'rgba(16,20,32,.28)');
    this.capsule(x, y, plate.width, h, 7, 'rgba(21,28,31,.92)');
    if (sticky) {
      brush.lineWidth = 1;
      brush.strokeStyle = 'rgba(169,233,233,.55)';
      brush.stroke();
    }
    this.capsule(x, y, 4, h, [7, 0, 0, 7], accent);
    let cursor = x + 10;
    if (!plate.abbreviated) {
      this.label(plate.title, this.fonts.room, '#f3f5fa', cursor, y + 12);
      cursor += plate.titleSpace + 8;
    }
    for (const lamp of plate.lights) {
      this.lamp(cursor + 3, y + 11, 3.5, lamp);
      cursor += 10;
    }
    if (plate.counter) {
      this.capsule(cursor + 2, y + 4, plate.counterSpace - 4, h - 8, 5, 'rgba(255,255,255,.14)');
      this.label(plate.counter, this.fonts.counter, '#dfe5f2', cursor + 7, y + 11.5);
    }
    brush.restore();
    this.reserve(x, y, plate.width, h);
    return { x, y, w: plate.width, h };
  }

  core(name: string, center: number, bottom: number, limit: number): void {
    const available = limit - 14;
    const font = this.ink.width(this.fonts.core, name) <= available ? this.fonts.core : this.fonts.smallCore;
    const title = this.ink.span(font, name, available);
    if (title.length < 3) return;
    const width = Math.round(this.ink.width(font, title) + 14), height = 18;
    const x = Math.round(center - width / 2), y = Math.round(bottom - 4 - height);
    this.capsule(x, y, width, height, 6, 'rgba(22,27,40,.62)');
    this.label(title, font, '#e8ecf5', x + 7, y + 10);
    this.reserve(x, y, width, height);
  }

  sign(name: string, x: number, y: number, w: number, h: number, dimmed: boolean, ids: readonly string[]): void {
    const brush = this.canvas;
    const limit = w - 4;
    const end = Math.min(18, Math.max(7, Math.floor(h * .72)));
    let left = 7, right = end;
    while (left < right) {
      const candidate = Math.ceil((left + right) / 2);
      if (this.ink.width(this.fonts.sign(candidate), name) <= limit) left = candidate;
      else right = candidate - 1;
    }
    const font = this.fonts.sign(left);
    const title = this.ink.span(font, name, limit);
    const cx = Math.round(x + w * .5), cy = Math.round(y + h * .5) + .5;
    brush.textAlign = 'center';
    this.label(title, font, dimmed ? 'rgba(0,0,0,.35)' : 'rgba(255,255,255,.45)', cx, cy + 1);
    this.label(title, font, dimmed ? '#f5f1e6' : '#26303e', cx, cy);
    brush.textAlign = 'left';

    const radius = Math.max(2.5, Math.min(4, h * .22));
    let lampX = x + w + radius + 3;
    for (const id of ids) {
      const lamp = this.account(id);
      if (!lamp) continue;
      this.lamp(lampX, y + h * .5, radius, lamp);
      brush.beginPath();
      brush.arc(lampX, y + h * .5, radius, 0, 2 * Math.PI);
      brush.lineWidth = 1;
      brush.strokeStyle = 'rgba(20,24,36,.65)';
      brush.stroke();
      lampX += 2 * radius + 2;
    }
  }
}
