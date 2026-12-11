(() => {
  'use strict';
  const stage = window.CircuitAccountStage?.mount(document.getElementById('street-canvas'));
  const day = document.getElementById('theme-day');
  const night = document.getElementById('theme-night');
  const key = 'bitbuddies-circuit-theme';
  function apply(theme) {
    const dark = theme === 'noite';
    document.documentElement.dataset.theme = dark ? 'noite' : 'dia';
    document.documentElement.dataset.mode = dark ? 'night' : 'day';
    day.setAttribute('aria-pressed', String(!dark));
    night.setAttribute('aria-pressed', String(dark));
    stage?.setTheme(dark ? 'night' : 'day');
    try { localStorage.setItem(key, dark ? 'noite' : 'dia'); } catch { /* Optional preference. */ }
  }
  let saved;
  try { saved = localStorage.getItem(key); } catch { /* Default to Day. */ }
  apply(saved);
  day.addEventListener('click', () => apply('dia'));
  night.addEventListener('click', () => apply('noite'));
})();
