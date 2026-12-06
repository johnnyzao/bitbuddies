'use strict';
window.CircuitServerPanel = { mount(root, options) {
  const element = name => root.getElementById('street-server' + (name ? '-' + name : ''));
  const trigger = element('');
  const panel = element('panel');
  const form = element('form');
  const next = element('next');
  const status = element('status');
  const change = element('change');
  const inviteUrl = element('invite-url');
  const controls = [element('close'), change, element('disconnect'), element('connect'), element('cancel'), next];
  const messages = {
    loading: 'A verificar o servidor…',
    unavailable: 'Não foi possível consultar a configuração do servidor.',
    connecting: 'A testar a ligação…',
    disconnecting: 'A desligar do servidor…',
    invalid: 'Usa um endereço HTTPS válido.',
    unreachable: 'Não foi possível ligar a esse servidor Circuit.',
    incompatible: 'Este servidor não é compatível com esta versão do Circuit.',
    managed: 'Este servidor Circuit é gerido pela configuração desta instalação.',
    disconnectFailed: 'Não foi possível desligar deste servidor.',
    copied: 'Convite copiado.',
    copyFailed: 'Não foi possível copiar. Podes copiar o endereço selecionado.',
    ...options.messages,
  };
  for (const [name, text] of Object.entries(options.labels ?? {})) element(name).textContent = text;
  let busy = false;
  let openVersion = 0;
  const feedback = text => { status.textContent = text; };

  function showForm(open) {
    form.hidden = !open;
    change.setAttribute('aria-expanded', String(open));
    if (open) next.focus();
  }

  function render(config) {
    const url = typeof config.url === 'string' ? config.url : '';
    const invite = typeof config.hostPublicUrl === 'string' ? config.hostPublicUrl : '';
    element('details').hidden = false;
    element('current').value = url;
    element('invite').hidden = !invite;
    inviteUrl.value = invite;
    element('no-invite').hidden = !!invite;
    element('actions').hidden = !config.configured || config.managedByEnv;
    next.value = config.localCa ? '' : url;
    feedback(config.managedByEnv ? messages.managed : '');
  }

  function request(method, url) {
    return fetch('/api/circuit/config', {
      method, cache: 'no-store', signal: AbortSignal.timeout(method === 'POST' ? 7000 : 4000),
      ...(method === 'GET' ? {} : { headers: { 'Content-Type': 'application/json' } }),
      ...(url === undefined ? {} : { body: JSON.stringify({ url }) }),
    });
  }

  function close() {
    if (!panel.open) return;
    openVersion++;
    panel.close();
  }

  trigger.addEventListener('click', async () => {
    const version = ++openVersion;
    showForm(false);
    element('details').hidden = true;
    feedback(messages.loading);
    options.onOpen();
    panel.showModal();
    try {
      const response = await request('GET');
      if (!response.ok) throw new Error('Circuit config unavailable');
      const config = await response.json();
      if (panel.open && version === openVersion) render(config);
    } catch { if (panel.open && version === openVersion) feedback(messages.unavailable); }
  });
  element('close').addEventListener('click', close);
  panel.addEventListener('cancel', event => { event.preventDefault(); if (!busy) close(); });
  panel.addEventListener('keydown', event => { if (event.key === 'Escape') event.stopPropagation(); });
  change.addEventListener('click', () => { feedback(''); showForm(form.hidden); });
  element('cancel').addEventListener('click', () => { feedback(''); showForm(false); change.focus(); });

  element('copy').addEventListener('click', async () => {
    if (!inviteUrl.value || busy) return;
    const version = openVersion;
    try {
      await navigator.clipboard.writeText(inviteUrl.value);
      if (panel.open && version === openVersion) feedback(messages.copied);
    } catch {
      if (!panel.open || version !== openVersion) return;
      inviteUrl.focus();
      inviteUrl.select();
      feedback(messages.copyFailed);
    }
  });

  async function changeConnection(method, url) {
    if (busy) return;
    const version = openVersion;
    const disconnect = method === 'DELETE';
    const failure = disconnect ? messages.disconnectFailed : messages.unreachable;
    busy = true;
    controls.forEach(control => { control.disabled = true; });
    feedback(disconnect ? messages.disconnecting : messages.connecting);
    try {
      const response = await request(method, url);
      if (!panel.open || version !== openVersion) return;
      if (!response.ok) {
        const { error } = await response.json().catch(() => ({}));
        if (panel.open && version === openVersion) {
          feedback(error === 'circuit_invalid_url' ? messages.invalid
            : error === 'circuit_incompatible_protocol' ? messages.incompatible
            : error === 'circuit_managed_by_env' ? messages.managed : failure);
        }
        return;
      }
      options.onConnectionChanged();
    } catch { if (panel.open && version === openVersion) feedback(failure); }
    finally {
      busy = false;
      controls.forEach(control => { control.disabled = false; });
    }
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    const url = next.value.trim();
    if (URL.canParse(url) && new URL(url).protocol === 'https:') void changeConnection('POST', url);
    else { feedback(messages.invalid); next.focus(); }
  });
  element('disconnect').addEventListener('click', () => void changeConnection('DELETE'));

  return {
    get open() { return panel.open; },
    setAvailable(available) {
      if (trigger.hidden === available) trigger.hidden = !available;
      if (!available) close();
    },
  };
} };
