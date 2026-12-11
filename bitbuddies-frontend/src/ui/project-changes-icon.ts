import art from '../../../identity/icones/project-diff.json';
import { h } from './dom';
import { pixelIcon } from './icons';

const icon = pixelIcon(art, { '#': 'currentColor' }, 'ui-git__glyph-svg', 1);

export function projectChangesIcon(): HTMLElement {
  const mark = h('span', { class: 'ui-git__glyph', attrs: { 'aria-hidden': 'true' } });
  mark.innerHTML = icon; // Fixed 16 × 16 artwork from the identity catalogue.
  return mark;
}
