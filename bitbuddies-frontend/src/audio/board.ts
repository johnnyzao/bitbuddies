import { SoundScheduler, type SoundKind, type SoundSettings } from './scheduler';
import { createEcho, makeNoise, playVoice } from './synth';

interface AudioGraph {
  context: AudioContext;
  output: AudioNode;
  noise: AudioBuffer | null;
  echo: AudioNode;
  resuming?: Promise<void>;
}

function audioGraph(Context: typeof AudioContext): AudioGraph {
  const context = new Context();
  try {
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -18;
    limiter.knee.value = 12;
    limiter.ratio.value = 6;
    limiter.connect(context.destination);
    return { context, output: limiter, noise: makeNoise(context), echo: createEcho(context, limiter) };
  } catch (error) {
    void context.close().catch(() => undefined);
    throw error;
  }
}

export class SoundBoard {
  readonly scheduler = new SoundScheduler();
  private graph: AudioGraph | null = null;
  private enabled = false;

  configure(enabled: boolean, settings: SoundSettings): void {
    this.enabled = enabled;
    this.scheduler.configure(enabled, settings);
  }

  /** Call from a user gesture. Concurrent gestures share the same attempt to resume audio. */
  unlock(): Promise<void> {
    if (!this.enabled) return Promise.resolve();
    try {
      if (!this.graph || this.graph.context.state === 'closed') {
        const Context = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Context) return Promise.resolve();
        this.graph = audioGraph(Context);
      }
      const graph = this.graph;
      if (graph.context.state === 'suspended') {
        return graph.resuming ??= graph.context.resume().catch(() => undefined)
          .finally(() => { graph.resuming = undefined; });
      }
    } catch {
      const failed = this.graph;
      this.graph = null;
      if (failed && failed.context.state !== 'closed') void failed.context.close().catch(() => undefined);
    }
    return Promise.resolve();
  }

  play(kind: SoundKind, opts: { gain?: number; pan?: number; count?: number } = {}): boolean {
    const graph = this.graph;
    if (!graph || graph.context.state !== 'running') return false;
    const { context, output, noise, echo } = graph;
    const hidden = typeof document !== 'undefined' && document.hidden;
    const gain = this.scheduler.decide(kind, performance.now(), { hidden, gain: opts.gain });
    if (gain === null) return false;
    try {
      playVoice(context, output, kind, context.currentTime + 0.01, { gain, pan: opts.pan, count: opts.count, rng: Math.random, noise, echo });
      return true;
    } catch {
      return false;
    }
  }
}
