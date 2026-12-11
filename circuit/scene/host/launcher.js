(() => {
  'use strict';
  const stage = window.CircuitAccountStage?.mount(document.getElementById('street-canvas'));
  const day = document.getElementById('theme-day');
  const night = document.getElementById('theme-night');
  const params = new URLSearchParams(location.search);
  const themeKey = 'bitbuddies-circuit-theme';
  function applyTheme(theme) {
    const dark = theme === 'noite';
    document.documentElement.dataset.theme = dark ? 'noite' : 'dia';
    document.documentElement.dataset.mode = dark ? 'night' : 'day';
    day.setAttribute('aria-pressed', String(!dark));
    night.setAttribute('aria-pressed', String(dark));
    stage?.setTheme(dark ? 'night' : 'day');
    try { localStorage.setItem(themeKey, dark ? 'noite' : 'dia'); } catch { /* Optional preference. */ }
  }
  let saved;
  try { saved = localStorage.getItem(themeKey); } catch { /* Default to Day. */ }
  applyTheme(params.get('theme') ?? saved);
  day.addEventListener('click', () => applyTheme('dia'));
  night.addEventListener('click', () => applyTheme('noite'));
  try {
    const back = new URL(params.get('back'));
    if (back.origin === params.get('back') && ['http:', 'https:'].includes(back.protocol) &&
        ['127.0.0.1', 'localhost', '[::1]'].includes(back.hostname) && back.origin !== location.origin) {
      document.getElementById('launcher-back').href = new URL('/circuit/login/?view=app', back).href;
    }
  } catch { /* Keep the default local login link. */ }
  const look = new URLSearchParams(location.hash.slice(1)).get('look');
  if (!look || look.length > 6000) return;
  history.replaceState(null, '', location.pathname + location.search);
  document.getElementById('launcher-look-option').hidden = false;
  document.querySelector('form[action="/start"]').addEventListener('submit', async event => {
    if (!document.getElementById('launcher-look').checked) return;
    event.preventDefault();
    const button = event.submitter;
    button.disabled = true;
    try {
      const response = await fetch('/start', { method: 'POST', headers: { Accept: 'application/json' }, redirect: 'error' });
      if (!response.ok) throw new Error();
      const url = new URL((await response.json()).url);
      const fragment = new URLSearchParams(url.hash.slice(1));
      fragment.set('look', look);
      const back = document.getElementById('launcher-back');
      fragment.set('office', new URL(back.href).origin);
      url.hash = fragment;
      location.assign(url.href);
    } catch {
      document.querySelector('.account-message').textContent = 'Não foi possível contactar o Circuit. Tenta novamente.';
    } finally { button.disabled = false; }
  });
})();
