import { tr } from '../../../shared/i18n';
import type { PreviewInfo } from '../../../shared/types';
import { openPreviewTab, previewLink } from '../net/preview-client';
import { h } from './dom';

export const reviewPreviewKey = (id: string): string => `web:${id}`;

export function reviewPreviewLabel(preview: PreviewInfo): string {
  const state = preview.state === 'ready' ? tr('Available')
    : preview.state === 'starting' ? tr('Starting') : tr('Unavailable');
  return `${tr('Web preview')} · ${preview.label} · ${state}`;
}

export function reviewWebPreview(preview: PreviewInfo): [HTMLElement, HTMLElement] {
  const status = h('p', { role: 'status' });
  const stage = h('div', { class: 'ui-review-media' }, status);
  const viewport = h('div', { class: 'ui-review-viewport' }, stage);
  const retry = h('button', { type: 'button', text: tr('Try again'), hidden: true });
  const external = h('button', { type: 'button', text: tr('Open in new tab') });
  external.disabled = preview.state !== 'ready';
  let turn = 0;
  const fail = () => {
    status.textContent = tr('The office did not give access to the preview. Try again.');
    stage.replaceChildren(status);
    retry.hidden = false;
  };
  const address = async () => {
    const url = new URL(await previewLink(preview.id, '/'));
    if (url.origin === location.origin || url.hostname !== location.hostname ||
        Number(url.port) !== preview.port || !['https:', 'http:'].includes(url.protocol)) {
      throw new Error('Invalid review preview origin');
    }
    return url.href;
  };
  const load = async () => {
    const current = ++turn;
    retry.hidden = true;
    status.textContent = tr('Starting the page');
    stage.replaceChildren(status);
    try {
      const url = await address();
      if (current !== turn || !viewport.isConnected) return;
      stage.replaceChildren(h('iframe', { class: 'ui-review-frame', title: preview.label, attrs: {
        src: url, sandbox: 'allow-scripts allow-same-origin allow-forms allow-pointer-lock',
        allow: 'autoplay; fullscreen; gamepad', referrerpolicy: 'no-referrer',
      } }));
    } catch {
      if (current === turn && viewport.isConnected) fail();
    }
  };
  external.addEventListener('click', () => {
    void openPreviewTab(address).catch(() => {
      retry.hidden = false;
    });
  });
  retry.addEventListener('click', () => { void load(); });
  if (preview.state === 'ready') void load();
  else status.textContent = preview.state === 'starting' ? tr('Starting the page')
    : `${tr('The server stopped')} · ${tr('Ask the agent to start the server again.')}`;
  return [viewport, h('footer', {}, external, retry)];
}
