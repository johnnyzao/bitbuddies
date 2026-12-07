import { DaylightCycle, mixRgb, parseHourParam, rgbCss, WHITE, type Rgb } from '../world/render/daylight';
import { loadPrefs, PREFS_KEY, safeLocalStorage } from './prefs';

const ROLES = [
  'background', 'surface', 'field', 'text', 'text-muted', 'structure', 'action', 'track',
  'focus', 'portrait', 'state-running', 'state-paused', 'state-blocked',
] as const;
type Role = typeof ROLES[number];
type Palette = Record<Role, Rgb>;
const BLACK: Rgb = [0, 0, 0];
const property = (role: Role) => `--bitbuddies-color-${role}`;

function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return r * 0.2126 + g * 0.7152 + b * 0.0722;
}

function minimumContrast(rgb: Rgb, surfaces: readonly number[]): number {
  const ink = luminance(rgb);
  return Math.min(...surfaces.map((surface) => (Math.max(ink, surface) + 0.05) / (Math.min(ink, surface) + 0.05)));
}

function readable(mixed: Rgb, day: Rgb, night: Rgb, surfaces: readonly number[], threshold: number): Rgb {
  let best = mixed;
  let bestContrast = 0;
  for (const candidate of [mixed, day, night, BLACK, WHITE]) {
    const contrast = minimumContrast(candidate, surfaces);
    if (contrast >= threshold) return candidate;
    if (contrast > bestContrast) {
      best = candidate;
      bestContrast = contrast;
    }
  }
  return best;
}

function readPalette(page: HTMLElement, theme: 'dia' | 'noite'): Palette {
  page.dataset.theme = theme;
  const style = getComputedStyle(page);
  const rgb = (role: Role): Rgb => {
    const hex = Number.parseInt(style.getPropertyValue(property(role)).trim().slice(1), 16);
    return [hex >> 16, (hex >> 8) & 255, hex & 255];
  };
  return Object.fromEntries(ROLES.map((role) => [role, rgb(role)])) as Palette;
}

/** The interface follows the night level of the photogram drawn. */
export function createDaylightPalette(): (level: number) => void {
  const page = document.documentElement;
  const themeColor = document.querySelector('meta[name="theme-color"]');
  const day = readPalette(page, 'dia');
  const night = readPalette(page, 'noite');
  let previous = -1;

  return (level) => {
    if (previous === level) return;
    previous = level;
    if (level === 0 || level === 1) {
      const theme = level === 0 ? 'dia' : 'noite';
      for (const role of ROLES) page.style.removeProperty(property(role));
      page.dataset.theme = theme;
      themeColor?.setAttribute('content', rgbCss((level === 0 ? day : night).background));
      return;
    }

    const colors = Object.fromEntries(ROLES.map((role) => [role, mixRgb(day[role], night[role], level)])) as Palette;
    const surfaces = [colors.field, colors.background, colors.surface].map(luminance);
    for (const role of ['text', 'text-muted', 'focus'] as const) {
      colors[role] = readable(colors[role], day[role], night[role], surfaces, role === 'focus' ? 3 : 4.5);
    }
    page.dataset.theme = luminance(colors.text) > 0.5 ? 'noite' : 'dia';
    for (const role of ROLES) page.style.setProperty(property(role), rgbCss(colors[role]));
    themeColor?.setAttribute('content', rgbCss(colors.background));
  };
}

/** Reuse the office clock and palette in the tab where the world renderer is suspended. */
export function followOfficeDaylight(paint: (level: number) => void): void {
  const cycle = new DaylightCycle();
  const storage = safeLocalStorage();
  const hour = parseHourParam(location.search);
  let mode = loadPrefs(storage).daylight;
  const update = () => paint(cycle.update(performance.now(), mode, hour, new Date()).night);
  const refresh = () => {
    mode = loadPrefs(storage).daylight;
    update();
  };
  addEventListener('storage', event => {
    if (event.storageArea === storage && (event.key === PREFS_KEY || event.key === null)) refresh();
  });
  addEventListener('pageshow', refresh);
  document.addEventListener('visibilitychange', refresh);
  setInterval(() => { if (!document.hidden) update(); }, 100);
  update();
}
