import { officeAvatarCanvas } from '../art/office-portraits';
import { PortraitAtlas, type AvatarSource } from './portrait-atlas';
import { h } from './dom';

const atlas = new PortraitAtlas(({ seed, ...options }) => {
  const portrait = officeAvatarCanvas(seed, options);
  return { url: portrait.toDataURL('image/png'), width: portrait.width, height: portrait.height };
});

type Frame = { token?: string; image?: HTMLImageElement };
const frames = new WeakMap<HTMLElement, Frame>();

export type AvatarSize = 'xs' | 'sm' | 'md' | 'lg';

/** Whole scale of the art module for each size (always sharp pixels). */
const SCALE: Record<AvatarSize, number> = { xs: 1, sm: 2, md: 2, lg: 4 };

/** Avatar frame (box with background) + image in natural size, aligned by shoulders. */
export function createAvatar(agent: AvatarSource, size: AvatarSize): HTMLElement {
  const box = createAvatarPlaceholder(size);
  updateAvatar(box, agent, size);
  return box;
}

/** Empty frame (unknown agent); `updateAvatar` fills in later. */
export function createAvatarPlaceholder(size: AvatarSize): HTMLElement {
  return h('span', { class: `ui-avatar ui-avatar--${size}`, attrs: { 'aria-hidden': 'true' } });
}

/** Update avatar only if appearance (seed, look, pieces) has changed. */
export function updateAvatar(box: HTMLElement, agent: AvatarSource, size: AvatarSize): void {
  const next = atlas.reference(agent, SCALE[size]);
  const frame = frames.get(box) ?? {};
  if (frame.token === next.token) return;
  frames.set(box, frame);
  frame.token = next.token;
  if (!frame.image) {
    frame.image = h('img', { attrs: { alt: '', draggable: 'false', decoding: 'async' } });
    box.append(frame.image);
  }
  try {
    const data = next.read();
    const image = frame.image;
    image.width = data.width;
    image.height = data.height;
    image.src = data.url;
  } catch (err) {
    // Art may still be under construction; the empty frame remains legible.
    console.warn('[ui] fails to generate avatar', err);
  }
}
