'use strict';
window.CircuitVisitsPanel = { mount(root, options) {
  const element = name => root.getElementById('street-visits' + (name ? '-' + name : ''));
  const trigger = element('');
  const panel = element('panel');
  const toggle = element('toggle');
  const closeButton = element('close');
  const status = element('status');
  const messages = {
    allow: 'Permitir visitas',
    stop: 'Fechar visitas',
    open: 'O teu escritório está aberto a visitas.',
    closed: 'O teu escritório está fechado a visitas.',
    error: 'Não foi possível alterar as visitas. Tenta novamente.',
    ...options.messages,
  };
  for (const [name, text] of Object.entries(options.labels ?? {})) element(name).textContent = text;
  let enabled = false, busy = false;
  function render() {
    toggle.textContent = enabled ? messages.stop : messages.allow;
    status.textContent = enabled ? messages.open : messages.closed;
  }
  trigger.addEventListener('click', () => {
    render();
    options.onOpen();
    panel.showModal();
  });
  closeButton.addEventListener('click', () => panel.close());
  panel.addEventListener('keydown', event => { if (event.key === 'Escape') event.stopPropagation(); });
  panel.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  toggle.addEventListener('click', async () => {
    if (busy) return;
    const next = !enabled;
    busy = toggle.disabled = closeButton.disabled = true;
    try {
      const response = await window.CircuitAccount.request('set_office_sharing', { enabled: next });
      if (!response.ok) throw new Error('Circuit office sharing unavailable');
      const body = await response.json();
      if (body.state !== 'office_sharing' || body.enabled !== next) throw new Error('Unexpected sharing state');
      enabled = next;
      if (panel.open) render();
    } catch { if (panel.open) status.textContent = messages.error; }
    finally { busy = toggle.disabled = closeButton.disabled = false; }
  });
  return {
    get open() { return panel.open; },
    sync(available, state) {
      if (trigger.hidden === available) trigger.hidden = !available;
      if (!available && panel.open) panel.close();
      if (!busy && enabled !== state) {
        enabled = state;
        if (panel.open) render();
      }
    },
  };
} };
