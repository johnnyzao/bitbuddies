// Link between the office tab and the chat window tab. Both run the same client against the
// same office stream; this only carries "open this chat" and "show this agent" between them.
export const CHAT_WINDOW_NAME = 'bitbuddies-chat';
export const OFFICE_WINDOW_NAME = 'bitbuddies-office';
const CHANNEL = 'bitbuddies-chat-window';

export type ChatWindowMessage =
  | { kind: 'open-chat'; agent?: string }
  | { kind: 'show-agent'; agent: string };

export const chatWindowUrl = (agent?: string | null, mock = false): string => {
  const params = new URLSearchParams({ view: 'chat' });
  if (agent) params.set('agent', agent);
  if (mock) params.set('mock', '1');
  return '/?' + params;
};

export function openIntelligenceChat(mock = false): boolean {
  const url = chatWindowUrl(undefined, mock) + '&intelligence=1';
  return openNamedTab(CHAT_WINDOW_NAME, url, tab => {
    let current: URL;
    try { current = new URL(tab.location.href); } catch { return; }
    if (current.origin !== location.origin) return;
    if (current.searchParams.get('view') === 'chat' && current.searchParams.has('mock') === mock) {
      tab.postMessage('bitbuddies:open-intelligence', location.origin);
    } else tab.location.replace(url);
  });
}

function isMessage(data: unknown): data is ChatWindowMessage {
  if (!data || typeof data !== 'object' || !('kind' in data)) return false;
  const { kind, agent } = data as { kind: unknown; agent?: unknown };
  if (agent !== undefined && typeof agent !== 'string') return false;
  return kind === 'open-chat' || (kind === 'show-agent' && typeof agent === 'string');
}

/** Listens for messages from the other tab; returns a sender for messages to it. */
export function connectChatWindowLink(receive: (message: ChatWindowMessage) => void, signal: AbortSignal): (message: ChatWindowMessage) => void {
  if (typeof BroadcastChannel !== 'function') return () => {};
  const channel = new BroadcastChannel(CHANNEL);
  channel.addEventListener('message', event => { if (isMessage(event.data)) receive(event.data); });
  signal.addEventListener('abort', () => channel.close(), { once: true });
  return message => channel.postMessage(message);
}

/**
 * Brings the named tab forward, or opens it at `url` when it does not exist yet. An existing tab is
 * reused without reloading it: the message tells it what to show.
 */
export function openNamedTab(name: string, url: string, send?: (tab: Window) => void): boolean {
  const tab = window.open('', name);
  if (!tab) return false;
  let blank = false;
  try { blank = tab.location.href === 'about:blank'; } catch { /* Another origin already owns the name. */ }
  if (blank) tab.location.replace(url);
  else send?.(tab);
  tab.focus();
  return true;
}
