(() => {
  'use strict';
  const $ = id => document.getElementById('hosting-' + id);
  const params = new URLSearchParams(location.search);
  const flowKey = 'circuit-web-google';
  const localLookKey = 'circuit-web-local-look';
  const invitePattern = /^[A-Za-z0-9_-]{32}$/;
  const message = $('status');
  const actors = window.CircuitActors;
  const baseLook = actors.playerState().wirePayload.appearance;
  const stage = window.CircuitAccountStage?.mount(document.getElementById('street-canvas'));
  const themeKey = 'bitbuddies-circuit-theme';
  const colors = ['skin', 'hair', 'top'];
  const fragment = new URLSearchParams(location.hash.slice(1));
  let ticket, profile, look, invite = validInvite(params.get('join')), pair = validInvite(fragment.get('host')), busy = false;
  let fromStreet = Boolean(invite && params.get('from') === 'street');
  const offeredLook = fragment.get('look');
  if (offeredLook) {
    if (offeredLook.length <= 6000) sessionStorage.setItem(localLookKey, offeredLook);
    fragment.delete('look');
    history.replaceState(null, '', location.pathname + location.search + (fragment.size ? '#' + fragment : ''));
  }
  const errors = {
    invalid_name: 'Escolhe um nome de 3 a 20 caracteres com letras, números, hífen ou underscore.',
    invalid_bio: 'Usa até cinco hobbies com 28 caracteres e três frases com 80 caracteres cada.',
    appearance_already_saved: 'Esta conta já tem um boneco guardado.',
    name_taken: 'Esse nome já está em uso. Escolhe outro.',
    google_email_not_authoritative: 'Para criar conta, usa um endereço Gmail ou Google Workspace que o Google possa confirmar.',
    street_closed: 'Este convite já não está ativo. Pede outro a quem está a alojar a rua.',
    already_hosting: 'Já tens uma rua aberta.',
    hosting_full: 'Não há lugares para alojar mais ruas neste momento.',
    local_host_required: 'O anfitrião local não está disponível. Volta a abrir «Alojar servidor» no computador onde queres correr a rua.',
    signed_out: 'A tua sessão terminou. Volta a entrar com Google.',
    invalid_google_flow: 'A entrada com Google não foi concluída. Tenta novamente.',
    street_full: 'O bairro atingiu o limite de moradas.',
  };
  function validInvite(value) { return invitePattern.test(value || '') ? value : null; }
  function contextPath() {
    return invite ? '/?join=' + invite + (fromStreet ? '&from=street' : '') : pair ? '/#host=' + pair : '/';
  }
  function applyTheme(theme) {
    const night = theme === 'noite';
    document.documentElement.dataset.theme = night ? 'noite' : 'dia';
    document.documentElement.dataset.mode = night ? 'night' : 'day';
    $('day').setAttribute('aria-pressed', String(!night));
    $('night').setAttribute('aria-pressed', String(night));
    stage?.setTheme(night ? 'night' : 'day');
    try { localStorage.setItem(themeKey, night ? 'noite' : 'dia'); } catch { /* Theme preference is optional. */ }
  }
  try { applyTheme(localStorage.getItem(themeKey)); } catch { applyTheme('dia'); }
  $('day').addEventListener('click', () => applyTheme('dia'));
  $('night').addEventListener('click', () => applyTheme('noite'));
  function pageTitle(title, mode, description) {
    $('title').textContent = title;
    $('mode').textContent = mode;
    $('description').textContent = description;
    document.title = title + ' · BitBuddies Circuit';
  }
  function tell(text, error = false) { message.textContent = text; message.dataset.tone = error ? 'error' : 'success'; }
  async function post(route, action, input = {}) {
    const response = await fetch('/api/circuit/' + route, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, ...input }), signal: AbortSignal.timeout(9000),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(errors[result.error] || 'Não foi possível concluir o pedido. Tenta novamente.');
    return result;
  }
  const account = (action, input) => post('account', action, input);
  const hosting = (action, input) => post('hosting', action, input);
  async function run(control, operation) {
    if (busy) return;
    busy = true;
    if (control) control.disabled = true;
    tell('');
    try { await operation(); }
    catch (error) { tell(error.message, true); }
    finally { busy = false; if (control) control.disabled = false; }
  }
  function controls(state) {
    $('google').hidden = state !== 'signed_out';
    $('register').hidden = state !== 'choose_name';
    $('controls').hidden = state !== 'signed_in';
    $('logout').hidden = state !== 'signed_in';
  }
  function renderStreet(street) {
    $('create').hidden = Boolean(street?.invite) || !pair;
    $('active').hidden = !street?.invite;
    $('instructions').hidden = Boolean(street?.invite || pair || invite);
    $('name').value = street?.name || '';
    $('street').textContent = street?.name || '';
    $('invite').value = street?.invite ? new URL(street.invite, location.origin).href : '';
    $('play').hidden = fromStreet;
    if (street?.play) $('play').href = street.play;
    else $('play').removeAttribute('href');
  }
  async function waitForHost(street) {
    if (street?.starting) tell('A ligar ao computador anfitrião…');
    for (let attempt = 0; street?.starting && attempt < 32; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 500));
      ({ street } = await hosting('status'));
    }
    return street;
  }
  function paint() {
    for (const key of colors) $('look').elements.namedItem(key).value = look[key];
    actors.drawPreview($('portrait'), look);
    stage?.setPlayer({ name: profile.name, focus: true, appearance: look });
  }
  function presets() {
    $('preset').replaceChildren(new Option('Visual atual', ''), ...(profile.wardrobe || [])
      .flatMap((item, index) => item ? [new Option(item.name, String(index))] : []));
    paint();
  }
  async function accept(result) {
    controls(result.state);
    if (result.state === 'signed_out') {
      if (invite) {
        pageTitle(fromStreet ? 'Conta e servidor' : 'Convite para o Circuit', 'Multijogador',
          'Entra com Google para recuperares a tua conta Circuit ou criares uma nova e continuares para esta rua.');
      }
      return;
    }
    if (result.state === 'choose_name') {
      ticket = result.ticket;
      $('description').textContent = 'Escolhe um nome. A tua conta e o teu boneco acompanham-te a outras ruas.';
      $('handle').focus();
      return;
    }
    if (result.state !== 'signed_in') return;
    profile = result.profile;
    look = { ...(profile.appearance || baseLook) };
    if (profile.appearance || profile.wardrobe) sessionStorage.removeItem(localLookKey);
    $('import-look').hidden = !sessionStorage.getItem(localLookKey);
    $('hobbies').value = profile.bio?.hobbies.join(', ') ?? '';
    $('phrases').value = profile.bio?.phrases.join('\n') ?? '';
    presets();
    const hostingState = await hosting('status');
    if (invite) {
      $('instructions').hidden = $('create').hidden = $('active').hidden = true;
      if (fromStreet) pageTitle('Conta e servidor', 'Multijogador', 'A consultar a tua rua…');
      const { street } = await hosting('join', { invite });
      const ownerHere = fromStreet && hostingState.street?.play === street.play;
      pageTitle(fromStreet ? 'Conta e servidor' : street.name, fromStreet ? street.name : 'Multijogador',
        'Estás ligado como ' + profile.name + '. O teu boneco vem contigo.');
      $('role').hidden = false;
      $('role').textContent = ownerHere ? 'Anfitrião' : 'Convidado';
      $('join').textContent = fromStreet ? 'Voltar à rua' : 'Entrar na rua';
      $('join').href = street.play;
      $('join').hidden = false;
      if (ownerHere) renderStreet(hostingState.street);
    } else {
      renderStreet(await waitForHost(hostingState.street));
    }
  }
  const b64 = raw => btoa(String.fromCharCode(...raw)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  $('google').addEventListener('click', event => void run(event.currentTarget, async () => {
    const secret = b64(crypto.getRandomValues(new Uint8Array(32)));
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret)));
    const { url } = await account('google_start', { flowProof: b64(hash) });
    const destination = new URL(url);
    if (destination.origin !== 'https://accounts.google.com' || destination.pathname !== '/o/oauth2/v2/auth') {
      throw new Error('O endereço de login não é válido.');
    }
    sessionStorage.setItem(flowKey, JSON.stringify({ secret, invite, pair, fromStreet }));
    location.assign(destination.href);
  }));
  $('register').addEventListener('submit', event => {
    event.preventDefault();
    void run(event.submitter, async () => accept(await account('choose_name', { name: $('handle').value.trim(), ticket })));
  });
  $('create').addEventListener('submit', event => {
    event.preventDefault();
    void run(event.submitter, async () => {
      const { street: starting } = await hosting('start', { name: $('name').value.trim(), pair });
      pair = null;
      history.replaceState(null, '', '/');
      const street = await waitForHost(starting);
      renderStreet(street);
      if (!street?.invite) throw new Error(errors.local_host_required);
      tell('A rua está pronta. Copia o convite para a partilhar.');
    });
  });
  $('copy').addEventListener('click', event => void run(event.currentTarget, async () => {
    try { await navigator.clipboard.writeText($('invite').value); tell('Convite copiado.'); }
    catch { $('invite').focus(); $('invite').select(); tell('O convite está selecionado. Copia-o com Ctrl+C.'); }
  }));
  $('stop').addEventListener('click', event => void run(event.currentTarget, async () => {
    const { street } = await hosting('stop');
    if (fromStreet) {
      invite = null;
      fromStreet = false;
      history.replaceState(null, '', '/');
      $('join').hidden = true;
      $('join').removeAttribute('href');
      $('role').hidden = true;
      pageTitle('Alojar servidor', 'Multijogador', 'Cria uma rua e convida amigos, mesmo fora da tua rede.');
    }
    renderStreet(street);
    tell('Servidor parado. O convite deixou de funcionar.');
  }));
  $('logout').addEventListener('click', event => void run(event.currentTarget, async () => {
    await account('logout');
    location.assign(contextPath());
  }));
  $('look').addEventListener('input', event => {
    if (!look || !colors.includes(event.target.name)) return;
    look[event.target.name] = event.target.value;
    paint();
  });
  $('import-look').addEventListener('click', event => void run(event.currentTarget, async () => {
    const input = JSON.parse(sessionStorage.getItem(localLookKey));
    ({ profile } = await account('import_appearance', input));
    sessionStorage.removeItem(localLookKey);
    $('import-look').hidden = true;
    look = { ...profile.appearance };
    presets();
    tell('O teu boneco local ficou guardado na conta Circuit.');
  }));
  $('bio').addEventListener('submit', event => {
    event.preventDefault();
    void run(event.submitter, async () => {
      const hobbies = $('hobbies').value.split(',').map(value => value.trim()).filter(Boolean);
      const phrases = $('phrases').value.split(/\r?\n/).map(value => value.trim()).filter(Boolean);
      ({ profile } = await account('save_bio', { hobbies, phrases }));
      $('hobbies').value = profile.bio.hobbies.join(', ');
      $('phrases').value = profile.bio.phrases.join('\n');
      tell('Perfil guardado na conta Circuit.');
    });
  });
  $('preset').addEventListener('change', event => {
    const outfit = profile?.wardrobe?.[event.target.value];
    look = { ...(outfit?.appearance || profile?.appearance || baseLook) };
    paint();
  });
  $('look').addEventListener('submit', event => {
    event.preventDefault();
    void run(event.submitter, async () => {
      ({ profile } = await account('save_appearance', { appearance: look }));
      tell('Visual guardado na conta Circuit.');
    });
  });
  $('save-outfit').addEventListener('click', event => void run(event.currentTarget, async () => {
    const wardrobe = [...(profile.wardrobe || [])];
    const slot = wardrobe.indexOf(null);
    if (slot < 0 && wardrobe.length >= 8) throw new Error('O teu guarda-roupa está cheio.');
    let number = 1;
    while (wardrobe.some(item => item?.name === 'Conjunto ' + number)) number++;
    wardrobe[slot < 0 ? wardrobe.length : slot] = { name: 'Conjunto ' + number, appearance: look };
    ({ profile } = await account('save_appearance', { wardrobe }));
    presets();
    tell('Conjunto guardado na conta Circuit.');
  }));
  void run(null, async () => {
    if (location.pathname === '/circuit/google/') {
      let flow;
      try { flow = JSON.parse(sessionStorage.getItem(flowKey)); }
      finally { sessionStorage.removeItem(flowKey); }
      invite = validInvite(flow?.invite);
      pair = validInvite(flow?.pair);
      fromStreet = Boolean(invite && flow?.fromStreet === true);
      history.replaceState(null, '', contextPath());
      try {
        if (!flow?.secret || !params.get('state') || !params.get('code')) throw new Error(errors.invalid_google_flow);
        await accept(await account('google_finish', { state: params.get('state'), code: params.get('code'), flowSecret: flow.secret }));
      } catch (error) { controls('signed_out'); throw error; }
      return;
    }
    await accept(await account('status'));
    if (params.get('closed') === '1') tell(errors.street_closed, true);
  });
})();
