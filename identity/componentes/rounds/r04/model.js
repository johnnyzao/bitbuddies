(() => {
  'use strict';
  const timing = Object.freeze({ segment: 150, commit: 105, progress: 230 });
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const fraction = (value, max) => max > 0 ? clamp(value / max, 0, 1) : 0;
  const clock = seconds => `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  const nextChoice = (index, length, delta) => (index + length + delta) % length;
  const taskState = (done, total) => {
    const finished = clamp(done, 0, total);
    return { done: finished, total, value: fraction(finished, total), state: !total ? 'empty' : finished === total ? 'complete' : 'working' };
  };
  const steps = {
    segment: { length: 590, phases: [0, 170, 170 + timing.segment] },
    slider: { length: 750, phases: [0, 140, 470, 470 + timing.commit] },
    progress: { length: 660, phases: [0, 170, 170 + timing.progress] },
  };
  const ramp = (t, from, duration) => clamp((t - from) / duration, 0, 1);
  const ease = value => 1 - (1 - value) ** 3;
  function frameAt(study, time) {
    const { length, phases } = steps[study];
    const t = clamp(time, 0, length);
    const phase = phases.findLastIndex(from => from <= t);
    if (study === 'segment') {
      return { phase, plate: ease(ramp(t, phases[1], timing.segment)), active: t < phases[1] ? 0 : 1 };
    }
    if (study === 'slider') {
      const position = ramp(t, phases[1], phases[2] - phases[1]);
      const pulse = ramp(t, phases[2], timing.commit);
      return { phase, value: 40 + Math.round(40 * position), scale: 1 + .08 * Math.sin(Math.PI * pulse) };
    }
    const p = ease(ramp(t, phases[1], timing.progress));
    return { phase, done: t < phases[1] ? 3 : 4, fill: .6 + .2 * p };
  }
  globalThis.BitBuddiesControlsStudy = { timing, fraction, clock, nextChoice, taskState, steps, frameAt };
})();
