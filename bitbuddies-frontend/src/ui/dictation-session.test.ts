import { describe, expect, it, vi } from 'vitest';
import { DictationCapture, MAX_RECORD_MS } from './dictation-session';

function microphone() {
  const stop = vi.fn();
  return { stream: { getTracks: () => [{ stop }] } as unknown as MediaStream, stop };
}

class Recorder extends EventTarget {
  state = 'inactive';
  mimeType = 'audio/webm';
  start() { this.state = 'recording'; }
  stop() { this.state = 'inactive'; }
  data(value: string) {
    this.dispatchEvent(Object.assign(new Event('dataavailable'), { data: new Blob([value]) }));
  }
  done() { this.dispatchEvent(new Event('stop')); }
}

function fixture(request: () => Promise<MediaStream>, createRecorder = () => new Recorder()) {
  const state = vi.fn(), started = vi.fn(), audio = vi.fn(), fault = vi.fn(), tick = vi.fn();
  const recorder = vi.fn(() => createRecorder() as unknown as MediaRecorder);
  const device = new DictationCapture({ request, recorder, now: () => Date.now(), state, started, tick, audio, fault });
  return { device, state, started, tick, audio, fault, recorder };
}

describe('dictation capture ownership', () => {
  it('uses a single microphone request and releases a stale grant without a recorder or upload', async () => {
    const mic = microphone();
    let grant!: (stream: MediaStream) => void;
    const request = vi.fn(() => new Promise<MediaStream>(resolve => { grant = resolve; }));
    const f = fixture(request);
    const opening = f.device.click();
    await f.device.click();
    expect(request).toHaveBeenCalledTimes(1);
    f.device.cancel();
    grant(mic.stream);
    await opening;
    expect(mic.stop).toHaveBeenCalledOnce();
    expect(f.state.mock.calls).toEqual([['opening'], ['idle']]);
    expect(f.recorder).not.toHaveBeenCalled();
    expect(f.audio).not.toHaveBeenCalled();
  });

  it('hands off only one completed blob and discards buffered data if the capture is cancelled', async () => {
    const mic = microphone(), previous = new Recorder(), current = new Recorder();
    const sessions = [previous, current];
    const f = fixture(async () => mic.stream, () => sessions.shift()!);
    await f.device.click();
    previous.data('discard this');
    f.device.cancel();
    previous.data('and this');
    previous.done();
    expect(f.audio).not.toHaveBeenCalled();
    await f.device.click();
    current.data('keep this');
    await f.device.click();
    expect(current.state).toBe('inactive');
    previous.done();
    current.data(' and this');
    current.done();
    current.done();
    expect(f.audio).toHaveBeenCalledOnce();
    const blob = f.audio.mock.calls[0][0] as Blob;
    expect(blob.type).toBe('audio/webm');
    expect(await blob.text()).toBe('keep this and this');
    expect(mic.stop).toHaveBeenCalledTimes(2);
  });

  it('releases the microphone after recorder failure or the duration limit', async () => {
    vi.useFakeTimers();
    try {
      const mic = microphone(), recorder = new Recorder();
      const f = fixture(async () => mic.stream, () => recorder);
      await f.device.click();
      await vi.advanceTimersByTimeAsync(MAX_RECORD_MS);
      expect(recorder.state).toBe('inactive');
      recorder.done();
      expect(mic.stop).toHaveBeenCalledOnce();
      const failed = fixture(async () => mic.stream, () => { throw new Error('test recorder failure'); });
      await failed.device.click();
      expect(failed.fault).toHaveBeenCalledWith('recorder');
      expect(failed.state).toHaveBeenLastCalledWith('idle');
      expect(mic.stop).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
