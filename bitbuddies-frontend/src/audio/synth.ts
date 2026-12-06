// Office sound set "soft chiptune", approved on 2026-12-06 (see docs/SONS.md).
// Console-style voices (band-limited pulse, stepped triangle, LFSR noise) with softened
// harmonics, a short filtered echo and vibrato on held notes.
import type { SoundKind } from './scheduler';

export interface VoiceOpts {
  gain: number;
  pan?: number;
  count?: number;
  rng: () => number;
  noise: AudioBuffer | null;
  /** Input of a shared echo from createEcho. Without it the voice builds its own (offline rendering). */
  echo?: AudioNode;
}

type Context = BaseAudioContext;
type Shape = 'p12' | 'p25' | 'p50' | 'tri';

// ---------------------------------------------------------------- waveforms

const SHAPES: Record<Shape, (phase: number) => number> = {
  p12: phase => (phase < .125 ? 1 : -1),
  p25: phase => (phase < .25 ? 1 : -1),
  p50: phase => (phase < .5 ? 1 : -1),
  // 16-level stepped triangle, like a console's 4-bit triangle channel.
  tri: phase => {
    const step = Math.floor(phase * 32);
    const level = step < 16 ? 15 - step : step - 16;
    return level / 7.5 - 1;
  },
};

const waveCache = new WeakMap<Context, Map<Shape, PeriodicWave>>();

/** Fourier series of the shape, cut at 36 harmonics with a gentle roll-off so it is not harsh. */
function wave(ctx: Context, shape: Shape): PeriodicWave {
  let cache = waveCache.get(ctx);
  if (!cache) waveCache.set(ctx, cache = new Map());
  let result = cache.get(shape);
  if (!result) {
    const size = 512;
    const harmonics = 36;
    const real = new Float32Array(harmonics);
    const imag = new Float32Array(harmonics);
    for (let k = 1; k < harmonics; k++) {
      let re = 0;
      let im = 0;
      for (let i = 0; i < size; i++) {
        const value = SHAPES[shape]((i + .5) / size);
        const angle = 2 * Math.PI * k * (i + .5) / size;
        re += value * Math.cos(angle);
        im += value * Math.sin(angle);
      }
      const soften = Math.exp(-k / 14);
      real[k] = 2 * re / size * soften;
      imag[k] = 2 * im / size * soften;
    }
    result = ctx.createPeriodicWave(real, imag);
    cache.set(shape, result);
  }
  return result;
}

// ---------------------------------------------------------------- voices

interface Note {
  hz: number;
  at: number;
  dur: number;
  level: number;
  shape: Shape;
  attack?: number;
  sustain?: number;
  release?: number;
  slideTo?: number;
  slide?: number;
  vibrato?: number;
}

function note(ctx: Context, out: AudioNode, n: Note): void {
  const osc = ctx.createOscillator();
  osc.setPeriodicWave(wave(ctx, n.shape));
  osc.frequency.setValueAtTime(n.hz, n.at);
  if (n.slideTo) osc.frequency.exponentialRampToValueAtTime(n.slideTo, n.at + (n.slide ?? n.dur * .6));
  const attack = n.attack ?? .004;
  const release = n.release ?? .06;
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0, n.at);
  amp.gain.linearRampToValueAtTime(n.level, n.at + attack);
  amp.gain.setTargetAtTime(n.level * (n.sustain ?? .6), n.at + attack, Math.max(.01, n.dur * .4));
  amp.gain.setTargetAtTime(0, n.at + n.dur, release / 5);
  const end = n.at + n.dur + release * 1.6;
  if (n.vibrato) {
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 5.6;
    const depth = ctx.createGain();
    depth.gain.setValueAtTime(0, n.at);
    depth.gain.linearRampToValueAtTime(n.hz * n.vibrato, n.at + Math.max(.08, n.dur * .5));
    lfo.connect(depth).connect(osc.frequency);
    lfo.onended = () => { lfo.disconnect(); depth.disconnect(); };
    lfo.start(n.at);
    lfo.stop(end);
  }
  osc.connect(amp).connect(out);
  osc.onended = () => { osc.disconnect(); amp.disconnect(); };
  osc.start(n.at);
  osc.stop(end);
}

interface Hit {
  at: number;
  dur: number;
  level: number;
  /** Short mode gives the metallic, pitched console noise. */
  mode: 'long' | 'short';
  rate?: number;
  band?: number;
  q?: number;
  lowpass?: number;
  attack?: number;
}

const NOISE_SECONDS = 1;

function hit(ctx: Context, out: AudioNode, opts: VoiceOpts, h: Hit): void {
  if (!opts.noise) return;
  const source = ctx.createBufferSource();
  source.buffer = opts.noise;
  source.playbackRate.value = h.rate ?? 1;
  const chain: AudioNode[] = [source];
  let head: AudioNode = source;
  if (h.band) {
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = h.band;
    band.Q.value = h.q ?? 1;
    head = head.connect(band);
    chain.push(band);
  }
  if (h.lowpass) {
    const low = ctx.createBiquadFilter();
    low.type = 'lowpass';
    low.frequency.value = h.lowpass;
    head = head.connect(low);
    chain.push(low);
  }
  const amp = ctx.createGain();
  const attack = h.attack ?? .001;
  amp.gain.setValueAtTime(0, h.at);
  amp.gain.linearRampToValueAtTime(h.level, h.at + attack);
  amp.gain.setTargetAtTime(0, h.at + attack, h.dur / 4);
  head.connect(amp).connect(out);
  chain.push(amp);
  source.onended = () => chain.forEach(node => node.disconnect());
  const half = NOISE_SECONDS / 2;
  const offset = (h.mode === 'short' ? half : 0) + opts.rng() * (half - .3);
  source.start(h.at, offset, h.dur * 2 + attack);
}

/** Console-style LFSR noise: the first half in long mode, the second in short (metallic) mode. */
export function makeNoise(ctx: Context): AudioBuffer | null {
  try {
    const rate = ctx.sampleRate;
    const buffer = ctx.createBuffer(1, Math.ceil(rate * NOISE_SECONDS), rate);
    const data = buffer.getChannelData(0);
    const hold = Math.max(1, Math.round(rate / 28000));
    const half = Math.floor(data.length / 2);
    for (const [start, end, tap] of [[0, half, 1], [half, data.length, 6]] as const) {
      let register = 1;
      let value = 1;
      for (let i = start; i < end; i++) {
        if ((i - start) % hold === 0) {
          const bit = (register ^ (register >> tap)) & 1;
          register = (register >> 1) | (bit << 14);
          value = (register & 1) ? -1 : 1;
        }
        data[i] = value;
      }
    }
    return buffer;
  } catch {
    return null;
  }
}

/**
 * Short filtered echo, so the sounds sit in a room instead of being dry clicks.
 * The sound board builds one per audio context; returns the node voices send into.
 */
export function createEcho(ctx: Context, output: AudioNode): AudioNode {
  const delay = ctx.createDelay(1);
  delay.delayTime.value = .118;
  const tone = ctx.createBiquadFilter();
  tone.type = 'lowpass';
  tone.frequency.value = 2600;
  const loop = ctx.createGain();
  loop.gain.value = .32;
  delay.connect(tone);
  tone.connect(output);
  tone.connect(loop).connect(delay);
  return delay;
}

// ---------------------------------------------------------------- the seven sounds

function attention(ctx: Context, out: AudioNode, at: number): void {
  // A friendly call: G5 then D6, the second held with a slow vibrato. Triangle underneath for body.
  note(ctx, out, { hz: 783.99, at, dur: .1, level: .12, shape: 'p25', release: .07 });
  note(ctx, out, { hz: 392, at, dur: .1, level: .13, shape: 'tri', release: .07 });
  note(ctx, out, { hz: 1174.66, at: at + .13, dur: .34, level: .13, shape: 'p25', sustain: .5, release: .3, vibrato: .007 });
  note(ctx, out, { hz: 587.33, at: at + .13, dur: .34, level: .14, shape: 'tri', sustain: .5, release: .3 });
}

function success(ctx: Context, out: AudioNode, at: number): void {
  // Quick rising A major arpeggio that lands softly.
  const notes = [659.25, 880, 1108.73];
  notes.forEach((hz, i) => {
    const last = i === notes.length - 1;
    note(ctx, out, { hz, at: at + i * .042, dur: last ? .13 : .04, level: .052, shape: 'p50', sustain: last ? .45 : .8, release: last ? .14 : .03 });
  });
  note(ctx, out, { hz: 554.37, at: at + .084, dur: .13, level: .06, shape: 'tri', sustain: .45, release: .14 });
}

function keyboard(ctx: Context, out: AudioNode, at: number, opts: VoiceOpts): void {
  const count = Math.max(1, Math.min(8, Math.ceil(opts.count ?? 4)));
  let time = at;
  for (let i = 0; i < count; i++) {
    const pitch = .9 + opts.rng() * .22;
    const touch = .7 + opts.rng() * .3;
    hit(ctx, out, opts, { at: time, dur: .016, level: .06 * touch, mode: 'long', rate: .9 * pitch, band: 3400 * pitch, q: 1.1 });
    note(ctx, out, { hz: 1050 * pitch, slideTo: 620 * pitch, slide: .012, at: time, dur: .014, level: .025 * touch, shape: 'tri', sustain: .3, release: .02 });
    time += .07 + opts.rng() * .05 + (i % 3 === 2 ? .05 : 0);
  }
}

function lift(ctx: Context, out: AudioNode, at: number, opts: VoiceOpts): void {
  // Arrival ding-dong, then the door sliding open as a soft noise sweep.
  note(ctx, out, { hz: 1318.51, at, dur: .2, level: .08, shape: 'p12', sustain: .45, release: .4 });
  note(ctx, out, { hz: 659.25, at, dur: .2, level: .13, shape: 'tri', sustain: .45, release: .4 });
  note(ctx, out, { hz: 1046.5, at: at + .27, dur: .32, level: .075, shape: 'p12', sustain: .45, release: .5, vibrato: .005 });
  note(ctx, out, { hz: 523.25, at: at + .27, dur: .32, level: .13, shape: 'tri', sustain: .45, release: .5 });
  hit(ctx, out, opts, { at: at + .62, dur: .16, level: .045, mode: 'long', rate: .35, lowpass: 1100, attack: .12 });
}

function rally(ctx: Context, out: AudioNode, at: number, opts: VoiceOpts, paddle: boolean): void {
  const pitch = .96 + opts.rng() * .08;
  if (paddle) {
    note(ctx, out, { hz: 1567.98 * pitch, slideTo: 1046.5 * pitch, slide: .022, at, dur: .03, level: .095, shape: 'p25', sustain: .5, release: .045 });
    hit(ctx, out, opts, { at, dur: .006, level: .07, mode: 'short', rate: 1.4, band: 4200, q: .8 });
  } else {
    note(ctx, out, { hz: 698.46 * pitch, slideTo: 466.16 * pitch, slide: .03, at, dur: .04, level: .065, shape: 'tri', sustain: .5, release: .05 });
    hit(ctx, out, opts, { at, dur: .008, level: .016, mode: 'long', rate: .6, lowpass: 2200 });
  }
}

const ARCADE_PHRASES = [
  [523.25, 659.25, 783.99, 1046.5],
  [783.99, 659.25, 587.33, 659.25],
  [587.33, 783.99, 880, 783.99],
] as const;

function cabinet(ctx: Context, out: AudioNode, at: number, opts: VoiceOpts): void {
  const phrase = ARCADE_PHRASES[Math.min(2, Math.floor(opts.rng() * ARCADE_PHRASES.length))];
  phrase.forEach((hz, i) => {
    const last = i === phrase.length - 1;
    note(ctx, out, { hz, at: at + i * .068, dur: last ? .11 : .05, level: .033, shape: 'p25', sustain: .65, release: last ? .1 : .03, vibrato: last ? .006 : 0 });
  });
  note(ctx, out, { hz: phrase[0] / 2, at, dur: .25, level: .036, shape: 'tri', sustain: .5, release: .1 });
}

const WET: Record<SoundKind, number> = {
  chime: .26, pop: .2, keys: .08, elevator: .28, pingpong: .16, table: .16, arcade: .22,
};

export function playVoice(ctx: Context, output: AudioNode, kind: SoundKind, at: number, opts: VoiceOpts): void {
  // warm lowpass -> gain -> pan -> output, with a send from the panned signal into the echo.
  const out = ctx.createBiquadFilter();
  out.type = 'lowpass';
  out.frequency.value = 6800;
  out.Q.value = .5;
  const bus = ctx.createGain();
  bus.gain.value = opts.gain;
  let voice: AudioNode = out.connect(bus);
  if (opts.pan && typeof ctx.createStereoPanner === 'function') {
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.max(-1, Math.min(1, opts.pan));
    voice = voice.connect(pan);
  }
  voice.connect(output);
  const send = ctx.createGain();
  send.gain.value = WET[kind];
  voice.connect(send).connect(opts.echo ?? createEcho(ctx, output));
  switch (kind) {
    case 'chime': return attention(ctx, out, at);
    case 'pop': return success(ctx, out, at);
    case 'keys': return keyboard(ctx, out, at, opts);
    case 'elevator': return lift(ctx, out, at, opts);
    case 'pingpong': return rally(ctx, out, at, opts, true);
    case 'table': return rally(ctx, out, at, opts, false);
    case 'arcade': return cabinet(ctx, out, at, opts);
  }
}
