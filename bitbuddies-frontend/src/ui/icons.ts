import controls from '../../../identity/icones/controlos.json';

// Icons of the interface in pixel art (pixel maps -> SVG with sharp edges), consistent with the office.
// Each '#' is a pixel painted with currentColor, scaled 2× by default.

function pixelPaths(rows: readonly string[], palette: Readonly<Record<string, string>>): string {
  const layers = new Map(Object.entries(palette).map(([key, color]) => [key, { color, segments: [] as string[] }]));
  for (const [y, row] of rows.entries()) {
    if (row === undefined) continue;
    let from = 0;
    for (let boundary = 1; boundary <= row.length; boundary++) {
      if (row[boundary] === row[from]) continue;
      const layer = layers.get(row[from]);
      if (layer) {
        const width = boundary - from;
        layer.segments.push(`M${from} ${y}h${width}v1h-${width}z`);
      }
      from = boundary;
    }
  }
  return [...layers.values()].filter(layer => layer.segments.length)
    .map(({ color, segments }) => `<path fill="${color}" d="${segments.join('')}"/>`).join('');
}

export function pixelIcon(rows: readonly string[], palette: Readonly<Record<string, string>> = { '#': 'currentColor' }, cls = 'ui-px-icon', scale = 2): string {
  const h = rows.length;
  const w = Math.max(...rows.map((r) => r.length));
  return `<svg class="${cls}" width="${w * scale}" height="${h * scale}" viewBox="0 0 ${w} ${h}" shape-rendering="crispEdges" aria-hidden="true" focusable="false">${pixelPaths(rows, palette)}</svg>`;
}

type IconKey = keyof typeof controls;

const controlColors = {
  '#': 'var(--bitbuddies-control-ink, var(--bitbuddies-color-text, currentColor))',
  '+': 'var(--bitbuddies-color-text-muted, currentColor)',
  '*': 'var(--bitbuddies-control-lantern)',
  '!': 'var(--bitbuddies-control-warning)',
};

const art = Object.fromEntries(
  Object.entries(controls).map(([key, { frames }]) => [key, frames.map((rows) => pixelPaths(rows, controlColors))]),
) as Record<IconKey, string[]>;

function controlIcon(key: IconKey): string {
  const frames = art[key];
  const content = key === 'hourglass'
    ? frames.map((paths, phase) => `<g class="bitbuddies-hourglass-phase" data-phase="${phase}">${paths}</g>`).join('')
    : frames[0];
  return `<svg class="ui-px-icon bitbuddies-control-icon" width="16" height="16" viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true" focusable="false" data-bitbuddies-control="${key}">${content}</svg>`;
}

export const ICONS = Object.fromEntries(
  (Object.keys(controls) as IconKey[]).map((key) => [key, controlIcon(key)]),
) as Record<IconKey, string>;

export type { IconKey };

const activeFeedback = new WeakMap<SVGSVGElement, ReturnType<typeof setTimeout>>();
const controlSelector = 'svg[data-bitbuddies-control]';

function iconKey(icon: SVGSVGElement | null): IconKey | undefined {
  const key = icon?.dataset.bitbuddiesControl;
  return key && Object.hasOwn(controls, key) ? key as IconKey : undefined;
}

/** Keeps the action triggered if the button itself changes glyph (e.g. Maximize → Restore). */
export function installControlFeedback(root: HTMLElement): void {
  root.addEventListener('click', (event) => {
    const button = event.target instanceof Element ? event.target.closest('button') : null;
    const key = iconKey(button?.querySelector<SVGSVGElement>(controlSelector) ?? null);
    if (!button || button.disabled || button.hasAttribute('data-manual-control-feedback') || !key || !controls[key].durations.length) return;

    // The Diary reconciles the button in the following table after treating the click.
    requestAnimationFrame(() => {
      requestAnimationFrame(() => playControlFeedback(button, key));
    });
  }, { capture: true });
}

export function playControlFeedback(button: HTMLElement, key: IconKey, complete?: () => void): void {
  const icon = button.querySelector<SVGSVGElement>(controlSelector);
  const rest = iconKey(icon);
  if (!icon || !rest || !icon.isConnected) {
    complete?.();
    return;
  }
  clearTimeout(activeFeedback.get(icon));

  const paint = (phase: number) => {
    const duration = controls[key].durations[phase];
    if (duration === undefined || !icon.isConnected) {
      icon.innerHTML = art[rest][0];
      delete icon.dataset.bitbuddiesFrame;
      activeFeedback.delete(icon);
      if (icon.isConnected) complete?.();
      return;
    }
    icon.innerHTML = art[key][phase];
    icon.dataset.bitbuddiesFrame = String(phase);
    activeFeedback.set(icon, setTimeout(() => paint(phase + 1), duration));
  };
  paint(0);
}
