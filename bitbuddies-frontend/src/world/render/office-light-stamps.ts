import { rgbCss, type Rgb } from './daylight';

type Preset = 'furniture' | 'street' | 'machine' | 'arcade' | 'ceiling';
type Stop = readonly [offset: number, color: string];
const alpha = (rgb: Rgb, opacity: number) => `rgba(${rgb.join(',')},${opacity})`;
const specifications: Record<Exclude<Preset, 'ceiling'>, readonly [Rgb, number]> = {
  furniture: [[255, 236, 196], 64],
  street: [[255, 214, 150], 64],
  machine: [[196, 222, 255], 48],
  arcade: [[236, 190, 255], 48],
};

function stamp(width: number, height: number, gradient: (painter: CanvasRenderingContext2D) => CanvasGradient, stops: readonly Stop[]) {
  const image = document.createElement('canvas');
  image.width = width;
  image.height = height;
  const painter = image.getContext('2d')!;
  const pigment = gradient(painter);
  for (const [offset, color] of stops) pigment.addColorStop(offset, color);
  painter.fillStyle = pigment;
  painter.fillRect(0, 0, width, height);
  return { image, painter };
}

function radial(preset: Preset): HTMLCanvasElement {
  if (preset === 'ceiling') {
    return stamp(64, 64, ctx => ctx.createRadialGradient(32, 28.8, 0, 32, 28.8, 39.68),
      [[0, '#fff'], [0.5, rgbCss([252, 248, 242])], [1, rgbCss([212, 196, 176])]]).image;
  }
  const [ink, size] = specifications[preset];
  const r = size / 2;
  const ramp: readonly (readonly [number, number])[] = [[0, 1], [0.35, 0.8], [0.7, 0.3], [1, 0]];
  return stamp(size, size, ctx => ctx.createRadialGradient(r, r, 0, r, r, r),
    ramp.map(([stop, opacity]) => [stop, alpha(ink, opacity)])).image;
}

const radialCache = new Map<Preset, HTMLCanvasElement>();
export function lightStamp(preset: Preset): HTMLCanvasElement {
  const cached = radialCache.get(preset);
  if (cached) return cached;
  const image = radial(preset);
  radialCache.set(preset, image);
  return image;
}

const decorationStamps = new Map<string, HTMLCanvasElement>();
/** The ornamental bulbs use their own shorter falloff, not the room light curve. */
export function seasonalGlowStamp(ink: string): HTMLCanvasElement {
  const previous = decorationStamps.get(ink);
  if (previous) return previous;
  const radius = 17;
  const { image } = stamp(radius * 2, radius * 2, ctx => ctx.createRadialGradient(radius, radius, 1, radius, radius, radius),
    [[0, ink], [1, 'rgba(255,220,180,0)']]);
  decorationStamps.set(ink, image);
  return image;
}

const beamCache = new Map<string, HTMLCanvasElement>();
export function sunlightStamp(ink: Rgb): HTMLCanvasElement {
  const key = ink.join(',');
  const cached = beamCache.get(key);
  if (cached) return cached;
  const { image, painter } = stamp(8, 64, ctx => ctx.createLinearGradient(0, 0, 0, 64),
    [[0, alpha(ink, 0.9)], [0.55, alpha(ink, 0.55)], [1, alpha(ink, 0)]]);
  painter.globalCompositeOperation = 'destination-out';
  painter.fillStyle = 'rgba(0,0,0,0.45)';
  for (const edge of [0, image.width - 1]) painter.fillRect(edge, 0, 1, image.height);
  beamCache.set(key, image);
  return image;
}
