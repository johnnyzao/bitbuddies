// Color conversion and material tones for Canvas-free pixel art.
export type RGBA = readonly [number, number, number, number];
type Triple = [number, number, number];

class Atlas<K, V> {
  private readonly rows = new Map<K, V>();
  use(key: K, create: (key: K) => V): V {
    const saved = this.rows.get(key);
    if (saved !== undefined) return saved;
    if (this.rows.size >= 8_192) this.rows.delete(this.rows.keys().next().value!);
    const color = create(key);
    this.rows.set(key, color);
    return color;
  }
}

const parsed = new Atlas<string, RGBA>();
const UNKNOWN: RGBA = [255, 0, 255, 255];
export const clamp01 = (value: number): number => Math.max(0, Math.min(1, value));

function fromHex(paint: string): RGBA {
  const size = paint.length;
  if (size !== 3 && size !== 4 && size !== 6 && size !== 8) return UNKNOWN;
  const stride = size <= 4 ? 1 : 2;
  const channel = (i: number) => {
    const word = paint.slice(i * stride, (i + 1) * stride);
    return parseInt(stride === 1 ? word.repeat(2) : word, 16);
  };
  return [channel(0), channel(1), channel(2), size === stride * 4 ? channel(3) : 255];
}

function channelValue(component: string | undefined, maximum: number): number {
  if (component === undefined) return 1;
  const magnitude = parseFloat(component);
  return component.endsWith('%') ? magnitude / 100 * maximum : magnitude;
}

function readColor(value: string): RGBA {
  const paint = value.trim().toLowerCase();
  if (paint === 'transparent') return [0, 0, 0, 0];
  if (paint.startsWith('#')) return fromHex(paint.slice(1));

  const open = paint.indexOf('(');
  if (open < 1 || !paint.endsWith(')')) return UNKNOWN;
  const syntax = paint.slice(0, open);
  if (!['rgb', 'rgba', 'hsl', 'hsla'].includes(syntax)) return UNKNOWN;
  const body = paint.slice(open + 1, -1);
  if (body.includes(')')) return UNKNOWN;
  const [first, second, third, alpha] = body.match(/[^\s,/]+/g) ?? [];
  const opacity = Math.round(255 * clamp01(channelValue(alpha, 1)));
  const channels = syntax.startsWith('hsl')
    ? hslToRgb(parseFloat(first ?? '0'), channelValue(second, 1), channelValue(third, 1))
    : [first, second, third].map(token => Math.round(channelValue(token, 255))) as Triple;
  return [...channels, opacity];
}

export const parseColor = (color: string): RGBA => parsed.use(color, readColor);

function hexByte(number: number): string {
  const byte = Math.round(Math.max(0, Math.min(255, number)));
  return byte.toString(16).padStart(2, '0');
}

export function toHex(r: number, g: number, b: number, a = 255): string {
  const bytes = a >= 255 ? [r, g, b] : [r, g, b, a];
  return '#' + bytes.map(hexByte).join('');
}

function hue360(angle: number): number {
  return ((angle % 360) + 360) % 360;
}

export function rgbToHsl(red: number, green: number, blue: number): Triple {
  const samples = [red / 255, green / 255, blue / 255];
  const high = Math.max(...samples);
  const low = Math.min(...samples);
  const centre = .5 * (high + low);
  const width = high - low;
  if (width === 0) return [0, 0, centre];

  const lane = samples.indexOf(high);
  const rising = samples[(lane + 1) % 3];
  const falling = samples[(lane + 2) % 3];
  const signed = (rising - falling) / width;
  const sector = lane === 0 && rising < falling ? signed + 6 : signed + lane * 2;
  const available = centre > .5 ? 2 - high - low : high + low;
  return [sector * 60, width / available, centre];
}

function band(position: number, low: number, high: number): number {
  if (position < 0) position += 1;
  else if (position > 1) position -= 1;
  const distance = high - low;
  if (position < 1 / 6) return low + distance * 6 * position;
  if (position < .5) return high;
  if (position < 2 / 3) return low + distance * (2 / 3 - position) * 6;
  return low;
}

export function hslToRgb(angle: number, chroma: number, centre: number): Triple {
  if (chroma === 0) {
    const light = Math.round(centre * 255);
    return [light, light, light];
  }

  const max = centre < .5 ? centre * (1 + chroma) : centre + chroma - centre * chroma;
  const min = 2 * centre - max;
  const sweep = hue360(angle) / 360;
  return [
    Math.round(255 * band(sweep + 1 / 3, min, max)),
    Math.round(255 * band(sweep, min, max)),
    Math.round(255 * band(sweep - 1 / 3, min, max)),
  ];
}

const shifted = new Atlas<string, string>();
type Toning = { toward: number; sweep: number; saturation: number };
const colorTraits: Readonly<Record<'shade' | 'light', Toning>> = {
  shade: { toward: 235, sweep: 55, saturation: .12 },
  light: { toward: 48, sweep: 35, saturation: -.05 },
};

function rotate(angle: number, target: number, amount: number): number {
  const remaining = ((target - angle + 540) % 360) - 180;
  if (Math.abs(remaining) < amount) return target;
  return (angle + Math.sign(remaining) * amount + 360) % 360;
}

function retone(color: string, convert: (angle: number, saturation: number, light: number) => Triple): string {
  const [r, g, b, opacity] = parseColor(color);
  const perceptual = rgbToHsl(r, g, b);
  return toHex(...hslToRgb(...convert(...perceptual)), opacity);
}

export function shade(color: string, offset: number): string {
  if (offset === 0) return color;
  return shifted.use(color + '|' + offset, () => retone(color, (hue, saturation, light) => {
    const strength = Math.abs(offset);
    const ink = colorTraits[offset < 0 ? 'shade' : 'light'];
    const movement = strength * ink.sweep * Math.min(1, saturation * 2 + .2);
    return [rotate(hue, ink.toward, movement), clamp01(saturation + strength * ink.saturation), clamp01(light + offset)];
  }));
}

export function mix(a: string, b: string, weight: number): string {
  const from = parseColor(a), to = parseColor(b);
  const position = clamp01(weight);
  const channel = (i: number) => from[i] + (to[i] - from[i]) * position;
  return toHex(channel(0), channel(1), channel(2), channel(3));
}

export function withAlpha(color: string, opacity: number): string {
  const [r, g, b] = parseColor(color);
  return toHex(r, g, b, Math.round(255 * clamp01(opacity)));
}

export function luminance(color: string): number {
  const samples = parseColor(color);
  const light = .2126 * samples[0] + .7152 * samples[1] + .0722 * samples[2];
  return light / 255;
}

export function tone(color: string, change: { s?: number; l?: number; h?: number }): string {
  return retone(color, (h, s, l) => [h + (change.h ?? 0), clamp01(s + (change.s ?? 0)), clamp01(l + (change.l ?? 0))]);
}

export interface Ramp { hi: string; lt: string; base: string; dk: string; dd: string }
const ramps = new Atlas<string, Ramp>();
const rampPositions = [['hi', 2], ['lt', 1], ['base', 0], ['dk', -1], ['dd', -2]] as const;

export function ramp(base: string, step = .08): Ramp {
  return ramps.use(base + '|' + step, () => Object.fromEntries(
    rampPositions.map(([role, distance]) => [role, shade(base, step * distance)]),
  ) as unknown as Ramp);
}

export const OUTLINE = '#272b3b';
const perimeter = new Atlas<number, string>();

export function outlineFor(r: number, g: number, b: number): string {
  return perimeter.use((r << 16) | (g << 8) | b, () => mix(shade(toHex(r, g, b), -.45), OUTLINE, .7));
}
