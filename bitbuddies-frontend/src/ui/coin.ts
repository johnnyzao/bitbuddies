import { coinUrl } from '../art/coin';
import { h } from './dom';

export function coinIcon(size: number): HTMLImageElement {
  return h('img', { class: 'bitbuddies-coin', attrs: { src: coinUrl, alt: '', width: size, height: size } });
}
