import type { FeedItem, Notice, OfficeSnapshot } from '../../../shared/types';

type OnlineState = 'connecting' | 'open' | 'closed';
export type StreamMessages = { snapshot: OfficeSnapshot; feed: FeedItem[]; notice: Notice };

export interface EventSourceLike {
  readonly readyState: number;
  addEventListener(type: string, listener: (event: Event) => void): void;
  close(): void;
}

export const RECONNECT_BASE_MS = 2000;
export const RECONNECT_MAX_MS = 30_000;

export function reconnectDelay(attempt: number): number {
  const exponential = RECONNECT_BASE_MS * Math.pow(2, Math.max(attempt, 0));
  return Math.min(exponential, RECONNECT_MAX_MS);
}

interface StreamCallbacks {
  state(value: OnlineState): void;
  message<K extends keyof StreamMessages>(key: K, value: StreamMessages[K]): void;
}

export class OfficeStream {
  private active = false;
  private failed = false;
  private source?: EventSourceLike;
  private retry?: { timer: ReturnType<typeof setTimeout>; due: number };
  private failures = 0;
  private readonly online = () => {
    if (this.active && this.failed) this.reconnect();
  };

  constructor(
    private readonly open: (path: string) => EventSourceLike,
    private readonly callbacks: StreamCallbacks,
  ) {}

  get retryAt(): number | null {
    return this.retry?.due ?? null;
  }

  start(): void {
    if (this.active) return;
    this.reconnect();
  }

  reconnect(): void {
    if (!this.active) {
      this.active = true;
      globalThis.addEventListener?.('online', this.online);
    }
    this.cancelRetry();
    this.detach();
    this.failed = false;
    this.callbacks.state('connecting');
    if (!this.active) return;
    try {
      this.attach(this.open('/api/stream'));
    } catch (error) {
      console.error('[office stream] Failed to open the stream', error);
      this.scheduleRetry();
    }
  }

  stop(): void {
    if (!this.active) return;
    this.active = false;
    globalThis.removeEventListener?.('online', this.online);
    this.cancelRetry();
    this.detach();
  }

  private detach(): void {
    const previous = this.source;
    this.source = undefined;
    previous?.close();
  }

  private attach(source: EventSourceLike): void {
    this.source = source;
    const listen = (event: string, callback: (event: Event) => void) => {
      source.addEventListener(event, (message) => {
        if (source === this.source) callback(message);
      });
    };
    listen('open', () => {
      this.failed = false;
      this.failures = 0;
      this.cancelRetry();
      this.callbacks.state('open');
    });
    listen('error', () => {
      if (source.readyState === 2) this.scheduleRetry();
      else {
        this.failed = false;
        this.callbacks.state('connecting');
      }
    });
    for (const key of ['snapshot', 'feed', 'notice'] as const) {
      listen(key, (event) => {
        let value: StreamMessages[typeof key];
        try {
          value = JSON.parse((event as MessageEvent).data) as StreamMessages[typeof key];
        } catch (error) {
          console.warn('[office stream] Discarded malformed ' + key, error);
          return;
        }
        if (value) this.callbacks.message(key, value);
      });
    }
  }

  private scheduleRetry(): void {
    this.failed = true;
    this.callbacks.state('closed');
    if (!this.active || this.retry) return;
    const delay = reconnectDelay(this.failures++);
    this.retry = {
      due: Date.now() + delay,
      timer: setTimeout(() => {
        this.retry = undefined;
        if (this.active && this.failed) this.reconnect();
      }, delay),
    };
  }

  private cancelRetry(): void {
    if (this.retry) clearTimeout(this.retry.timer);
    this.retry = undefined;
  }
}
