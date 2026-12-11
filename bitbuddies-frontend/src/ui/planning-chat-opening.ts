import { CHAT_WINDOW_NAME, chatWindowUrl, openNamedTab } from './chat-window-link';

const entryKey = 'chat-entry';
const entry = 'planning-computer';
const eventName = 'bitbuddies:planning-chat-open';
const duration = 620;

export function openPlanningChatWindow(mock: boolean): boolean {
  const url = new URL(chatWindowUrl(undefined, mock), location.href);
  url.searchParams.set(entryKey, entry);
  return openNamedTab(CHAT_WINDOW_NAME, url.pathname + url.search, tab => {
    try { tab.dispatchEvent(new Event(eventName)); }
    catch { /* The named tab is no longer on this office's origin. */ }
  });
}

export function mountPlanningChatOpening(signal?: AbortSignal): void {
  let pending = 0;
  let clean: (() => void) | undefined;
  const play = () => {
    if (pending) cancelAnimationFrame(pending);
    // Let the active chat paint first. A background tab starts when it comes forward.
    pending = requestAnimationFrame(() => {
      pending = 0;
      clean?.();
      const effect = document.createElement('div');
      effect.className = 'ui-chat-crt-opening';
      effect.setAttribute('aria-hidden', 'true');
      const top = document.createElement('i');
      const bottom = document.createElement('i');
      const line = document.createElement('i');
      effect.append(top, bottom, line);
      document.body.append(effect);
      const shutter = [
        { transform: 'scaleY(1)', offset: 0 },
        { transform: 'scaleY(1)', offset: .22 },
        { transform: 'scaleY(.5)', offset: .61 },
        { transform: 'scaleY(0)', offset: 1 },
      ];
      const options = { duration, easing: 'cubic-bezier(.32,.08,.28,1)', fill: 'both' } as const;
      const animations = [
        top.animate(shutter, options),
        bottom.animate(shutter, options),
        line.animate([
          { transform: 'translate(-50%, -50%) scaleX(.18)', opacity: 0, offset: 0 },
          { transform: 'translate(-50%, -50%) scaleX(.85)', opacity: .8, offset: .22 },
          { transform: 'translate(-50%, -50%) scaleX(1)', opacity: .26, offset: .6 },
          { transform: 'translate(-50%, -50%) scaleX(1)', opacity: 0, offset: 1 },
        ], { duration, fill: 'both' }),
      ];
      const release = () => {
        animations.forEach(animation => animation.cancel());
        effect.remove();
        if (clean === release) clean = undefined;
      };
      clean = release;
      void Promise.allSettled(animations.map(animation => animation.finished)).then(release);
    });
  };
  window.addEventListener(eventName, play, { signal });
  signal?.addEventListener('abort', () => {
    cancelAnimationFrame(pending);
    clean?.();
  }, { once: true });

  const url = new URL(location.href);
  if (url.searchParams.get(entryKey) === entry) {
    url.searchParams.delete(entryKey);
    history.replaceState(history.state, '', url);
    play();
  }
}
