import { pixelIcon } from './icons';
import { BRAIN_BODY, BRAIN_RAYS } from '../art/intelligence-mark';

// Approved resting pixel grids: the calendar from the menu preview and the
// folder with a downward arrow from identity/escritorio/central-projetos.
export const MY_DAY_ICON = pixelIcon([
  '................',
  '....##....##....',
  '....##....##....',
  '..############..',
  '.##..........##.',
  '.#............#.',
  '.##############.',
  '.#............#.',
  '.#........##..#.',
  '.#.....##.##..#.',
  '.#..##.##.##..#.',
  '.#..##.##.##..#.',
  '.#............#.',
  '.##..........##.',
  '..############..',
  '................',
], undefined, undefined, 1);

export const PROJECT_CENTER_ICON = pixelIcon([
  '................',
  '................',
  '..#####.........',
  '.##...##........',
  '.#.....#######..',
  '.#...........##.',
  '.##############.',
  '.##..........##.',
  '.##..##..##..##.',
  '.##...####...##.',
  '.##....##....##.',
  '.##..........##.',
  '.##############.',
  '..############..',
  '................',
  '................',
], undefined, undefined, 1);

function brainIcon(scale: number): string {
  const body = BRAIN_BODY.flatMap((row, y) => [...row].flatMap((c, x) => c === '#' ? [`M${x} ${y}h1v1h-1z`] : [])).join('');
  const rays = BRAIN_RAYS.map(({ cells, bit, dx, dy }, i) =>
    `<path class="ic-brain__ray" style="--ray-x:${dx}px;--ray-y:${dy}px;--ray-i:${i}" fill="var(--ic-bit-${bit})" d="${cells.map(([x, y]) => `M${x} ${y}h1v1h-1z`).join('')}"/>`).join('');
  return `<svg class="ui-px-icon ic-brain" width="${16 * scale}" height="${16 * scale}" viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true" focusable="false"><path fill="var(--ic-brain)" d="${body}"/>${rays}</svg>`;
}

/** 16 × 16 at 1× for the office menu; the bits leave the head once on hover or focus. */
export const INTELLIGENCE_CENTER_ICON = brainIcon(1);
/** The same grid at 2× for the Intelligence Center title, where the bits keep leaving while it is open. */
export const INTELLIGENCE_CENTER_TITLE_ICON = brainIcon(2);
