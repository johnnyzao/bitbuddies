import { tr } from '../../../shared/i18n';
import type { Rect } from '../art/api';
import type { OfficeSurfaceWorld } from '../world';
import { h, setHidden } from './dom';
import { mountOfficeSurface } from './office-surface-launch';
import './planning-chat.css';

const ignitionDuration = 420;

export function mountPlanningChat(root: HTMLElement, computer: OfficeSurfaceWorld, openChat: () => boolean, enabled: () => boolean,
  signal?: AbortSignal): () => void {
  const label = tr('Chat center');
  const retryLabel = tr('Open in a window');
  const screen = h('span', { class: 'ui-planning-chat-screen', attrs: { 'aria-hidden': 'true' } });
  const retryHint = h('span', { class: 'ui-planning-chat-retry', text: retryLabel, hidden: true, attrs: { 'aria-hidden': 'true' } });
  const button = h('button', { type: 'button', class: 'ui-meeting-launch ui-planning-chat-launch', title: label, hidden: true,
    attrs: { 'aria-label': label } }, screen, retryHint);
  mountOfficeSurface(root, button);
  let position: Rect | null = null;
  let pending: ReturnType<typeof setTimeout> | undefined;
  let retry = false;
  const render = () => setHidden(button, !position || !enabled());
  computer.onPosition(rect => {
    const last = position;
    position = rect;
    if (rect && (last?.x !== rect.x || last.y !== rect.y || last.w !== rect.w || last.h !== rect.h)) {
      button.style.left = `${rect.x + rect.w / 2}px`;
      button.style.top = `${rect.y + rect.h / 2}px`;
      button.style.width = `${rect.w}px`;
      button.style.height = `${rect.h}px`;
      button.style.setProperty('--meeting-asset-w', `${rect.w}px`);
      button.style.setProperty('--meeting-asset-h', `${rect.h}px`);
    }
    render();
  });
  button.addEventListener('click', () => {
    if (!position || !enabled() || pending !== undefined) return;
    const open = () => {
      retry = !openChat();
      setHidden(retryHint, !retry);
      button.setAttribute('aria-label', retry ? retryLabel : label);
      button.title = retry ? retryLabel : label;
    };
    // If a browser does not carry activation across the short delay, retry synchronously.
    if (retry) { open(); return; }
    button.setAttribute('aria-busy', 'true');
    screen.getAnimations().forEach(animation => animation.cancel());
    screen.animate([
      { opacity: .32, transform: 'scaleY(.12)' },
      { opacity: .96, transform: 'scaleY(.24)', offset: .22 },
      { opacity: .78, transform: 'scaleY(1)', offset: .53 },
      { opacity: .4, transform: 'scaleY(1)', offset: .87 },
      { opacity: 0, transform: 'scaleY(1)' },
    ], { duration: ignitionDuration });
    pending = setTimeout(() => {
      pending = undefined;
      button.removeAttribute('aria-busy');
      if (button.isConnected && enabled()) open();
    }, ignitionDuration);
  });
  signal?.addEventListener('abort', () => {
    clearTimeout(pending);
    screen.getAnimations().forEach(animation => animation.cancel());
    button.remove();
  }, { once: true });
  return render;
}
