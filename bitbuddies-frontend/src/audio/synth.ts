import type { SoundKind } from './scheduler';

export interface VoiceOpts {
  gain: number;
  pan?: number;
  count?: number;
  rng: () => number;
  noise: AudioBuffer | null;
}

type Context = BaseAudioContext;

interface Note {
  hz: number;
  endHz?: number;
  level: number;
  duration: number;
  attack?: number;
  wave?: OscillatorType;
}

function envelope(param: AudioParam, at: number, attack: number, peak: number, duration: number): void {
  param.setValueAtTime(0, at);
  param.linearRampToValueAtTime(peak, at + attack);
  param.exponentialRampToValueAtTime(peak * 0.002, at + duration);
  param.linearRampToValueAtTime(0, at + duration + .002);
}

function tone(ctx: Context, output: AudioNode, at: number, note: Note): void {
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = note.wave ?? 'sine';
  osc.frequency.setValueAtTime(note.hz, at);
  if (note.endHz !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(note.endHz, at + note.duration * .7);
  }
  envelope(amp.gain, at, note.attack ?? .002, note.level, note.duration);
  osc.connect(amp).connect(output);
  osc.onended = () => { osc.disconnect(); amp.disconnect(); };
  osc.start(at);
  osc.stop(at + note.duration + .003);
}

/** Shared excitation for the physical sounds. Filtering and envelopes belong to each material. */
export function makeNoise(ctx: Context): AudioBuffer | null {
  try {
    const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * .84), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let state = 0x42697473;
    for (let i = 0; i < data.length; i++) {
      state = (Math.imul(1664525, state) + 1013904223) >>> 0;
      data[i] = state / 0x80000000 - 1;
    }
    return buffer;
  } catch {
    return null;
  }
}

interface Friction {
  hz: number;
  endHz?: number;
  level: number;
  duration: number;
  attack?: number;
  hold?: number;
  q?: number;
}

function friction(ctx: Context, output: AudioNode, opts: VoiceOpts, at: number, stroke: Friction): void {
  if (!opts.noise) return;
  const source = ctx.createBufferSource();
  const band = ctx.createBiquadFilter();
  const amp = ctx.createGain();
  const attack = stroke.attack ?? .001;
  const end = at + stroke.duration;
  source.buffer = opts.noise;
  band.type = 'bandpass';
  band.Q.value = stroke.q ?? .85;
  band.frequency.setValueAtTime(stroke.hz, at);
  band.frequency.exponentialRampToValueAtTime(stroke.endHz ?? stroke.hz, end);
  amp.gain.setValueAtTime(0, at);
  amp.gain.linearRampToValueAtTime(stroke.level, at + attack);
  amp.gain.linearRampToValueAtTime(stroke.level * .78, at + attack + (stroke.hold ?? 0));
  amp.gain.exponentialRampToValueAtTime(stroke.level * .002, end);
  amp.gain.linearRampToValueAtTime(0, end + .002);
  source.connect(band).connect(amp).connect(output);
  source.onended = () => { source.disconnect(); band.disconnect(); amp.disconnect(); };
  source.start(at, .12 * opts.rng(), stroke.duration + .003);
}

function attention(ctx: Context, out: AudioNode, at: number): void {
  // A pair of tuned tines. The high, inharmonic attack dies before the pitched body.
  for (const [offset, hz, duration, level] of [[0, 587.33, .18, .16], [.15, 880, .31, .19]]) {
    tone(ctx, out, at + offset, { hz, level, duration, attack: .006, wave: 'triangle' });
    tone(ctx, out, at + offset, { hz: hz * 2.67, level: .049, duration: .06 });
  }
}

function button(ctx: Context, out: AudioNode, at: number, opts: VoiceOpts): void {
  friction(ctx, out, opts, at, { hz: 2120, level: .14, duration: .016 });
  tone(ctx, out, at, { hz: 710, endHz: 440, level: .175, duration: .075, wave: 'triangle' });
  tone(ctx, out, at + .022, { hz: 307, endHz: 245, level: .055, duration: .064 });
}

function keyboard(ctx: Context, out: AudioNode, at: number, opts: VoiceOpts): void {
  const count = Math.max(1, Math.min(8, Math.ceil(opts.count ?? 4)));
  let time = at;
  for (let i = 0; i < count; i++) {
    const pitch = .87 + opts.rng() * .29;
    const touch = .72 + opts.rng() * .28;
    const release = time + .025 + opts.rng() * .016;
    friction(ctx, out, opts, time, { hz: 2350 * pitch, endHz: 1450, level: .12 * touch, duration: .018 });
    tone(ctx, out, time + .003, { hz: 485 * pitch, endHz: 370 * pitch, level: .065 * touch, duration: .034 });
    friction(ctx, out, opts, release, { hz: 1670 * pitch, level: .046 * touch, duration: .014 });
    time += .065 + opts.rng() * .045 + (i % 3 === 2 ? .045 : 0);
  }
}

function lift(ctx: Context, out: AudioNode, at: number, opts: VoiceOpts): void {
  // Latch, sliding door, slowing rollers, padded stop.
  friction(ctx, out, opts, at, { hz: 1630, endHz: 890, level: .15, duration: .045 });
  tone(ctx, out, at + .009, { hz: 610, endHz: 470, level: .073, duration: .083 });
  friction(ctx, out, opts, at + .049, { hz: 1340, endHz: 460, level: .095, duration: .59, attack: .10, hold: .20, q: .68 });
  let wheelAt = at + .075;
  for (let i = 0; i < 7; i++) {
    tone(ctx, out, wheelAt, { hz: 260 - 9 * i, endHz: 184 - 5 * i, level: .023, duration: .062, attack: .009 });
    wheelAt += .046 + .008 * i;
  }
  tone(ctx, out, at + .645, { hz: 308, endHz: 203, level: .103, duration: .112 });
  friction(ctx, out, opts, at + .65, { hz: 835, endHz: 515, level: .073, duration: .053 });
}

function rally(ctx: Context, out: AudioNode, at: number, opts: VoiceOpts, paddle: boolean): void {
  const pitch = .95 + opts.rng() * .10;
  if (paddle) {
    friction(ctx, out, opts, at, { hz: 2950, level: .16, duration: .015 });
    tone(ctx, out, at, { hz: 1620 * pitch, endHz: 1480 * pitch, level: .114, duration: .039 });
    tone(ctx, out, at, { hz: 2380 * pitch, level: .067, duration: .022 });
  } else {
    tone(ctx, out, at, { hz: 655 * pitch, endHz: 605 * pitch, level: .103, duration: .076 });
    tone(ctx, out, at + .001, { hz: 1015 * pitch, level: .046, duration: .044 });
    friction(ctx, out, opts, at, { hz: 1240, level: .067, duration: .016 });
  }
}

const ARCADE_PHRASES = [[392, 587.33, 466.16], [392, 523.25, 440], [349.23, 523.25, 392]] as const;

function cabinet(ctx: Context, out: AudioNode, at: number, opts: VoiceOpts): void {
  const notes = ARCADE_PHRASES[Math.min(2, Math.floor(opts.rng() * ARCADE_PHRASES.length))];
  for (const [i, offset] of [0, .074, .186].entries()) {
    // The first three harmonics of a narrow pulse suggest the cabinet's small speaker.
    const hz = notes[i];
    const duration = i === 1 ? .092 : .065;
    tone(ctx, out, at + offset, { hz, level: .052, duration, attack: .004 });
    tone(ctx, out, at + offset, { hz: 2 * hz, level: .031, duration: duration * .83 });
    tone(ctx, out, at + offset, { hz: 3 * hz, level: .012, duration: duration * .65 });
  }
}

export function playVoice(ctx: Context, output: AudioNode, kind: SoundKind, at: number, opts: VoiceOpts): void {
  const bus = ctx.createGain();
  bus.gain.value = opts.gain;
  if (opts.pan && typeof ctx.createStereoPanner === 'function') {
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.max(-1, Math.min(1, opts.pan));
    bus.connect(pan).connect(output);
  } else {
    bus.connect(output);
  }
  switch (kind) {
    case 'chime': return attention(ctx, bus, at);
    case 'pop': return button(ctx, bus, at, opts);
    case 'keys': return keyboard(ctx, bus, at, opts);
    case 'elevator': return lift(ctx, bus, at, opts);
    case 'pingpong': return rally(ctx, bus, at, opts, true);
    case 'table': return rally(ctx, bus, at, opts, false);
    case 'arcade': return cabinet(ctx, bus, at, opts);
  }
}
