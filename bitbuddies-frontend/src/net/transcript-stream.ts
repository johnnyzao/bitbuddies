import type { TerminalEntry, TerminalInit } from '../../../shared/types';
import { parseAppend, parseInit } from '../ui/terminal-model';

export type TranscriptConnection = 'connecting' | 'open' | 'reconnecting' | 'failed';
export type CompletedTurn = { id: string; reply: string };
interface TranscriptSource {
  readyState: number;
  addEventListener(type: string, listener: EventListener, options?: AddEventListenerOptions): void;
  close(): void;
}
interface TranscriptListener {
  state(state: TranscriptConnection): void;
  snapshot(frame: TerminalInit): void;
  append(entries: TerminalEntry[]): void;
  completedTurn?(turn: CompletedTurn | null): void;
}

export class TranscriptStream {
  private connection?: { source: TranscriptSource; events: AbortController };

  constructor(
    private readonly listener: TranscriptListener,
    private readonly createSource: (url: string) => TranscriptSource = url => new EventSource(url),
  ) {}

  open(url: string): void {
    this.close();
    this.listener.state('connecting');

    let source: TranscriptSource;
    try {
      source = this.createSource(url);
    } catch {
      this.listener.state('failed');
      return;
    }
    const events = new AbortController();
    this.connection = { source, events };
    const subscribe = (name: string, receive: (event: Event) => void) => {
      source.addEventListener(name, receive, { signal: events.signal });
    };
    subscribe('open', () => this.listener.state('open'));
    subscribe('init', event => {
      const frame = parseInit((event as MessageEvent).data);
      if (frame) this.listener.snapshot(frame);
    });
    subscribe('append', event => {
      const entries = parseAppend((event as MessageEvent).data);
      if (entries.length) this.listener.append(entries);
    });
    subscribe('completed-turn', event => {
      try {
        const value = JSON.parse((event as MessageEvent).data);
        if (value === null) this.listener.completedTurn?.(null);
        else if (typeof value?.id === 'string' && /^[a-z\d_-]{1,128}$/i.test(value.id) &&
          typeof value.reply === 'string' && value.reply.trim() && value.reply.length <= 10_000) {
          this.listener.completedTurn?.({ id: value.id, reply: value.reply });
        }
      } catch { /* Invalid optional hints cannot interrupt the transcript. */ }
    });
    subscribe('error', () => {
      // EventSource does its own retry. Only a terminal failure enables the explicit retry affordance.
      if (source.readyState !== 2) this.listener.state('reconnecting');
      else {
        this.close();
        this.listener.state('failed');
      }
    });
  }

  close(): void {
    if (!this.connection) return;
    const { source, events } = this.connection;
    this.connection = undefined;
    events.abort();
    source.close();
  }
}
