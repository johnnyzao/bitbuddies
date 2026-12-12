import { h } from './dom';

const assets = import.meta.env.BASE_URL + 'assets/brand/bitbuddies';

export function brandMark(size: number): HTMLPictureElement {
  return h('picture', { class: 'ui-brand__mark' },
    h('source', { attrs: { media: '(prefers-reduced-motion: reduce)', srcset: `${assets}/icon-32.png` } }),
    h('img', { attrs: { src: `${assets}/animated.png`, alt: '', width: size, height: size, draggable: 'false' } }),
  );
}
