import { afterEach, describe, expect, it, vi } from 'vitest';
import { SoundBoard } from './board';
import { DEFAULT_SOUND_SETTINGS } from './scheduler';
import { createEcho, makeNoise, playVoice } from './synth';

const echo = { shared: true };
vi.mock('./synth', () => ({ createEcho: vi.fn(() => echo), makeNoise: vi.fn(() => null), playVoice: vi.fn() }));

class BrowserAudio {
  static open: BrowserAudio[] = [];
  state: AudioContextState = 'suspended';
  currentTime = 4;
  destination = {};
  limiter = { threshold: { value: 0 }, knee: { value: 0 }, ratio: { value: 0 }, connect: vi.fn() };
  createDynamicsCompressor = vi.fn(() => this.limiter);
  resume = vi.fn((): Promise<void> => new Promise(resolve => {
    this.ready = () => { this.state = 'running'; resolve(); };
  }));
  close = vi.fn(async () => { this.state = 'closed'; });
  ready?: () => void;

  constructor() { BrowserAudio.open.push(this); }
}

afterEach(() => {
  BrowserAudio.open = [];
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe('office audio resource', () => {
  it('creates one graph on an enabled gesture and renders only after it becomes ready', async () => {
    vi.stubGlobal('window', { AudioContext: BrowserAudio });
    const sound = new SoundBoard();
    await sound.unlock();
    expect(BrowserAudio.open).toHaveLength(0);
    sound.configure(true, DEFAULT_SOUND_SETTINGS);
    expect(sound.play('chime')).toBe(false);
    const first = sound.unlock();
    const second = sound.unlock();
    expect(second).toBe(first);
    const [context] = BrowserAudio.open;
    expect(context.resume).toHaveBeenCalledTimes(1);
    expect(context.limiter.threshold.value).toBe(-18);
    expect(context.limiter.connect).toHaveBeenCalledWith(context.destination);
    expect(makeNoise).toHaveBeenCalledTimes(1);
    expect(createEcho).toHaveBeenCalledWith(context, context.limiter);
    expect(sound.play('chime')).toBe(false);
    context.ready?.();
    await first;
    expect(sound.play('chime', { pan: -0.5 })).toBe(true);
    expect(playVoice).toHaveBeenCalledWith(context, context.limiter, 'chime', 4.01, expect.objectContaining({ gain: 0.36, pan: -0.5, echo }));
    sound.configure(false, DEFAULT_SOUND_SETTINGS);
    expect(sound.play('elevator')).toBe(false);
  });

  it('can retry a rejected resume and replace a context the browser closed', async () => {
    vi.stubGlobal('window', { webkitAudioContext: BrowserAudio });
    const sound = new SoundBoard();
    sound.configure(true, DEFAULT_SOUND_SETTINGS);
    const first = sound.unlock();
    const [context] = BrowserAudio.open;
    context.ready?.();
    await first;
    context.state = 'suspended';
    context.resume.mockRejectedValueOnce(new Error('autoplay'));
    await sound.unlock();
    const retry = sound.unlock();
    expect(context.resume).toHaveBeenCalledTimes(3);
    context.ready?.();
    await retry;
    await context.close();
    const replacement = sound.unlock();
    expect(BrowserAudio.open).toHaveLength(2);
    BrowserAudio.open[1].ready?.();
    await replacement;
  });
});
