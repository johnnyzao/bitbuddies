import { describe, expect, it, vi } from 'vitest';
import { TranscriptStream } from './transcript-stream';

class FixtureSource extends EventTarget {
  readyState = 0;
  close = vi.fn();

  send(type: string, value: unknown): void {
    this.dispatchEvent(new MessageEvent(type, { data: JSON.stringify(value) }));
  }
}

describe('transcript connection', () => {
  const prompt = { kind: 'user', id: 'prompt', at: 1, text: 'Start a task' };

  it('handles explicit completed turns separately from transcript history or text', () => {
    const source = new FixtureSource();
    const listener = { state: vi.fn(), snapshot: vi.fn(), append: vi.fn(), completedTurn: vi.fn() };
    const stream = new TranscriptStream(listener, () => source);
    stream.open('/api/agents/a/terminal');
    const reply = { id: 'turn-2', reply: 'Final text' };
    source.send('init', { agentId: 'a', entries: [prompt], turn: reply });
    source.send('append', [{ ...prompt, kind: 'assistant' }]);
    source.send('completed-turn', { id: 'turn-1', reply: '' });
    expect(listener.completedTurn).not.toHaveBeenCalled();
    source.send('completed-turn', reply);
    source.send('completed-turn', null);
    expect(listener.completedTurn.mock.calls).toEqual([[reply], [null]]);
  });

  it('switches sessions without applying events from the previous transcript', () => {
    const first = new FixtureSource();
    const second = new FixtureSource();
    const listener = { state: vi.fn(), snapshot: vi.fn(), append: vi.fn() };
    const withSource = vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second);
    const stream = new TranscriptStream(listener, withSource);
    stream.open('/api/agents/a/terminal');
    first.send('init', { agentId: 'a', entries: [prompt] });
    expect(listener.snapshot).toHaveBeenCalledWith({ agentId: 'a', entries: [prompt], truncated: false });
    stream.open('/api/sessions/b/c/terminal');
    expect(first.close).toHaveBeenCalledOnce();
    first.send('append', [prompt]);
    second.send('append', [{ kind: 'user' }]);
    expect(listener.append).not.toHaveBeenCalled();
    second.send('append', [prompt]);
    expect(listener.append).toHaveBeenCalledExactlyOnceWith([prompt]);
  });

  it('lets EventSource reconnect but closes the stream when the browser reports a permanent failure', () => {
    const source = new FixtureSource();
    const listener = { state: vi.fn(), snapshot: vi.fn(), append: vi.fn() };
    const stream = new TranscriptStream(listener, () => source);
    stream.open('/api/agents/a/terminal');
    source.dispatchEvent(new Event('open'));
    source.dispatchEvent(new Event('error'));
    expect(source.close).not.toHaveBeenCalled();
    source.readyState = 2;
    source.dispatchEvent(new Event('error'));
    expect(listener.state.mock.calls.flat()).toEqual(['connecting', 'open', 'reconnecting', 'failed']);
    expect(source.close).toHaveBeenCalledOnce();
  });
});
