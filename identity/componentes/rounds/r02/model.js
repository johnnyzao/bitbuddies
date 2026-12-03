(function publish(root) {
  'use strict';

  const timing = Object.freeze({ grace: 120, shimmer: 1250, spin: 720, arrival: 120 });
  const normalize = (value) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
  const validCode = (value) => /^BB-\d{3}$/i.test(value.trim());

  function filterProjects(items, query, filter) {
    const needle = normalize(query);
    return items.filter((item) => (filter === 'all' || filter === item.state) && normalize(`${item.name} ${item.detail}`).includes(needle));
  }

  const durationOf = (config) => config.latency + timing.arrival;

  function frameAt(config, ms) {
    const time = Math.max(0, Math.min(ms, durationOf(config)));
    if (time >= config.latency) {
      const progress = Math.min(1, (time - config.latency) / timing.arrival);
      return { phase: 'result', stage: config.outcome === 'success' ? 'result' : 'message', alpha: .62 + .38 * progress };
    }
    if (time < timing.grace) return { phase: 'start', stage: 'waiting' };
    const animated = time - timing.grace;
    return { phase: 'indicator', stage: config.indicator, shine: -120 + 240 * ((animated % timing.shimmer) / timing.shimmer), angle: 360 * ((animated % timing.spin) / timing.spin) };
  }

  function createRequester(clock) {
    let active = null;
    function cancel() {
      if (!active) return;
      const request = active;
      active = null;
      for (const id of request.timers) clock.clearTimeout(id);
    }
    function start(config, hooks) {
      cancel();
      const identity = { timers: [] };
      active = identity;
      const finish = () => {
        if (active !== identity) return;
        cancel();
        hooks.result(config);
      };
      if (config.latency <= 0) { finish(); return; }
      hooks.pending(config);
      if (config.latency > timing.grace) {
        identity.timers.push(clock.setTimeout(() => { if (active === identity) hooks.indicator(config); }, timing.grace));
      }
      identity.timers.push(clock.setTimeout(finish, config.latency));
    }
    return { start, cancel };
  }

  const api = Object.freeze({ timing, normalize, validCode, filterProjects, durationOf, frameAt, createRequester });
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BitBuddiesSearchStudy = api;
})(globalThis);
