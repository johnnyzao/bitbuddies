(async () => {
  'use strict';
  const api = window.CircuitAccount;
  const mode = document.documentElement.dataset.accountMode;
  const query = new URLSearchParams(mode === 'google' && location.hash.startsWith('#state=')
    ? location.hash.slice(1) : location.search);
  const flowKey = 'bitbuddies-circuit-google-flow';
  const themeKey = 'bitbuddies-circuit-theme';
  const callback = mode === 'google';
  const remoteInfo = mode !== 'register' && await fetch('/api/remote/login', {
    cache: 'no-store', signal: AbortSignal.timeout(4000),
  }).then(reply => reply.ok && reply.json()).catch(() => false);
  const remoteOffice = remoteInfo?.remote === true;

  let flow;
  if (callback) {
    history.replaceState(null, '', '/circuit/google/');
    try { flow = JSON.parse(sessionStorage.getItem(flowKey)); sessionStorage.removeItem(flowKey); } catch { /* No matching browser flow. */ }
  }

  const returning = callback ? flow?.returning === true : query.get('from') === 'office';
  const inApp = callback ? flow?.inApp === true : query.get('view') === 'app';
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname);
  const ownerSetup = loopback && !remoteOffice && inApp
    && (callback ? flow?.ownerSetup === true : query.get('intent') === 'owner');
  const request = (action, data) => api.request(action, data, remoteOffice, ownerSetup);
  const pageUrl = page => {
    if (remoteOffice) return page ? '/circuit/login/' : '/';
    if (!inApp) return api.pageUrl(page, returning);
    if (ownerSetup) return page ? api.pageUrl(page, false) + '?view=app&intent=owner' : '/';
    return page ? api.pageUrl(page, false) + '?view=app' : '/?view=circuit';
  };

  // Mount live Circuit street stage & Dia / Noite theme toggle
  const stage = window.CircuitAccountStage?.mount(document.getElementById('street-canvas'));
  const dayBtn = document.getElementById('theme-day');
  const nightBtn = document.getElementById('theme-night');

  function applyTheme(next) {
    const theme = next === 'noite' ? 'noite' : 'dia';
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.mode = theme === 'noite' ? 'night' : 'day';
    dayBtn?.setAttribute('aria-pressed', String(theme === 'dia'));
    nightBtn?.setAttribute('aria-pressed', String(theme === 'noite'));
    stage?.setTheme(theme === 'noite' ? 'night' : 'day');
    try { localStorage.setItem(themeKey, theme); } catch { /* Theme preference is optional. */ }
  }

  let initialTheme = 'dia';
  try {
    const saved = localStorage.getItem(themeKey);
    if (saved === 'dia' || saved === 'noite') initialTheme = saved;
  } catch { /* Default to Day theme. */ }
  applyTheme(initialTheme);
  dayBtn?.addEventListener('click', () => applyTheme('dia'));
  nightBtn?.addEventListener('click', () => applyTheme('noite'));

  const switchWrap = document.getElementById('account-switch-wrap');
  if (remoteOffice) {
    if (switchWrap) switchWrap.hidden = true;
    document.querySelector('.account-office-link').hidden = true;
    const certificate = document.getElementById('account-remote-certificate');
    if (certificate && location.protocol === 'https:' && remoteInfo.localCertificate) certificate.hidden = false;
  }

  const switchPage = document.getElementById('account-switch');
  switchPage.href = pageUrl(mode === 'register' ? 'login' : 'register');

  (switchWrap || switchPage).insertAdjacentHTML('beforebegin', `
    <div id="circuit-invite-welcome" class="account-form" hidden>
      <button type="button" class="btn-primary" id="circuit-invite-open" aria-expanded="false" aria-controls="circuit-invite-form">Entrar por convite</button>
      <form id="circuit-invite-form" class="account-form" hidden novalidate>
        <label for="circuit-invite-input" class="field-label">Link de convite</label>
        <input id="circuit-invite-input" class="text-input" type="url" autocomplete="off" spellcheck="false" required>
        <label id="circuit-invite-look-option" hidden><input id="circuit-invite-look" type="checkbox" checked> Levar o meu boneco local</label>
        <button type="submit" class="btn-primary">Abrir convite</button>
      </form>
    </div>
    <button type="button" class="btn-secondary" id="circuit-host-start" hidden>Alojar servidor</button>
    <div id="account-player-ready" class="player-ready-box" hidden>
      <canvas id="player-ready-canvas" class="player-preview-canvas" width="44" height="56" aria-hidden="true"></canvas>
      <div class="player-ready-copy">
        <strong>O teu boneco está pronto</strong>
        <span>Será carregado automaticamente assim que configurares o Circuit.</span>
      </div>
    </div>

    <form id="account-email" class="account-form" hidden>
      <div class="field-group">
        <label for="circuit-email" class="field-label">E-mail</label>
        <input id="circuit-email" class="text-input" type="email" autocomplete="email" maxlength="254" placeholder="nome@exemplo.pt" required>
      </div>
      <button type="submit" class="btn-primary">Enviar código</button>
      <div id="auth-divider" class="auth-divider" hidden>ou</div>
      <button type="button" class="btn-google" id="account-google" hidden>
        <img src="../assets/google-g.png" width="18" height="18" alt="">Continuar com Google
      </button>
    </form>

    <form id="account-code" class="account-form" hidden novalidate>
      <div class="email-chip">
        <span class="email-chip-label">Enviado para</span>
        <span id="code-email-value" class="email-chip-value"></span>
      </div>
      <div class="field-group">
        <label for="circuit-code" class="field-label">Código de entrada</label>
        <div id="otp-stage" class="otp-stage" data-phase="row" role="group" aria-label="Código de seis dígitos">
          <div class="otp-fx-back" aria-hidden="true">
            <span class="otp-rays"></span>
            <span id="otp-ring" class="otp-ring"></span>
          </div>
          <div id="otp-cards-layer" class="otp-cards-layer">
            <div class="otp-card" data-index="0">
              <input id="circuit-code" class="otp-digit" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required>
            </div>
            <div class="otp-card" data-index="1">
              <input id="otp-1" class="otp-digit" type="text" inputmode="numeric" maxlength="1" aria-label="Dígito 2 de 6">
            </div>
            <div class="otp-card" data-index="2">
              <input id="otp-2" class="otp-digit" type="text" inputmode="numeric" maxlength="1" aria-label="Dígito 3 de 6">
            </div>
            <div class="otp-card" data-index="3">
              <input id="otp-3" class="otp-digit" type="text" inputmode="numeric" maxlength="1" aria-label="Dígito 4 de 6">
            </div>
            <div class="otp-card" data-index="4">
              <input id="otp-4" class="otp-digit" type="text" inputmode="numeric" maxlength="1" aria-label="Dígito 5 de 6">
            </div>
            <div class="otp-card otp-card-front" data-index="5">
              <span class="otp-shimmer" aria-hidden="true"></span>
              <input id="otp-5" class="otp-digit" type="text" inputmode="numeric" maxlength="1" aria-label="Dígito 6 de 6">
              <span class="otp-check-mark" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="square" stroke-linejoin="miter">
                  <polyline class="otp-check-path" pathLength="100" points="5 12.5 10 17.5 19 7.5"></polyline>
                </svg>
              </span>
            </div>
          </div>
          <div id="otp-particles" class="otp-particles" aria-hidden="true"></div>
        </div>
        <p class="otp-hint">Podes colar os 6 dígitos de uma só vez.</p>
      </div>
      <button type="submit" class="btn-primary">Confirmar código</button>
      <div class="account-links-row">
        <button type="button" class="btn-secondary" id="account-resend">Enviar novo código</button>
        <button type="button" class="btn-secondary" id="account-back">Usar outro e-mail</button>
      </div>
    </form>

    <form id="account-name" class="account-form" hidden>
      <div class="name-preview-box" aria-live="polite">
        <canvas id="name-preview-canvas" class="player-preview-canvas" width="44" height="56" aria-hidden="true"></canvas>
        <div class="name-preview-copy">
          <span class="name-preview-label">Na rua do Circuit</span>
          <span class="street-nameplate">
            <span class="street-nameplate-diamond" aria-hidden="true">◆</span>
            <span id="nameplate-value">teu_nome</span>
          </span>
        </div>
      </div>
      <div class="field-group">
        <label for="circuit-name" class="field-label">Nome de jogador</label>
        <input id="circuit-name" class="text-input" type="text" autocomplete="username" minlength="3" maxlength="20" placeholder="ex.: aurora_dev" required aria-describedby="account-description">
      </div>
      <ul class="name-rules" aria-label="Regras do nome de jogador">
        <li id="rule-length"><span class="rule-dot" aria-hidden="true"></span>Entre 3 e 20 caracteres</li>
        <li id="rule-start"><span class="rule-dot" aria-hidden="true"></span>Começa por uma letra ou número</li>
        <li id="rule-chars"><span class="rule-dot" aria-hidden="true"></span>Apenas letras sem acentos, números, hífen (-) ou underscore (_)</li>
      </ul>
      <button type="submit" class="btn-primary">Entrar no Circuit</button>
    </form>

    <div id="account-appearance-choice" class="account-form" hidden>
      <div class="appearance-choice-grid">
        <button type="button" class="appearance-option" id="choose-local-appearance">
          <canvas id="choice-local-canvas" class="player-preview-canvas player-preview-canvas--lg" width="60" height="76" aria-hidden="true"></canvas>
          <strong class="appearance-option-title">Boneco local</strong>
          <span class="appearance-option-note">Usar o visual que configuraste aqui</span>
        </button>
        <button type="button" class="appearance-option" id="choose-account-appearance">
          <canvas id="choice-account-canvas" class="player-preview-canvas player-preview-canvas--lg" width="60" height="76" aria-hidden="true"></canvas>
          <strong class="appearance-option-title">Boneco da conta</strong>
          <span class="appearance-option-note">Carregar o visual já guardado</span>
        </button>
      </div>
    </div>

    <div id="account-google-loading" class="status-box" hidden>
      <div class="pixel-loader" aria-hidden="true">
        <span></span>
        <span></span>
        <span></span>
      </div>
      <div class="status-box-text">
        <strong>A validar sessão Google</strong>
        <span>A preparar o teu acesso ao Circuit…</span>
      </div>
    </div>

    <div id="account-unavailable" class="account-form" hidden>
      <div class="status-box">
        <div class="status-box-text">
          <strong>Sem resposta do servidor</strong>
          <span>Não foi possível contactar o Circuit. Confirma a ligação ou muda de servidor.</span>
        </div>
      </div>
      <button type="button" class="btn-primary" id="account-retry">Tentar novamente</button>
    </div>

    <p id="account-message" class="account-message" role="status" aria-live="polite"></p>
  `);

  const googleButton = document.getElementById('account-google');
  const authDivider = document.getElementById('auth-divider');
  const googleLoading = document.getElementById('account-google-loading');
  const message = document.getElementById('account-message');
  const hostingStart = document.getElementById('circuit-host-start');
  const canLaunch = loopback && !remoteOffice && !ownerSetup && mode === 'login';
  hostingStart.hidden = !canLaunch;
  const welcome = document.getElementById('circuit-invite-welcome');
  const inviteOpen = document.getElementById('circuit-invite-open');
  const inviteForm = document.getElementById('circuit-invite-form');
  const inviteInput = document.getElementById('circuit-invite-input');
  const localPlayer = loopback && !remoteOffice ? window.CircuitActors?.playerState() : undefined;
  const localLook = localPlayer ? {
    ...(localPlayer.hasStoredAppearance || localPlayer.hasLocalDraft ? { appearance: localPlayer.wirePayload.appearance } : {}),
    ...(localPlayer.hasStoredWardrobe ? { wardrobe: localPlayer.wirePayload.wardrobe } : {}),
  } : {};
  const sharedLook = Object.keys(localLook).length ? JSON.stringify(localLook) : '';
  const inviteLook = document.getElementById('circuit-invite-look');
  document.getElementById('circuit-invite-look-option').hidden = !sharedLook;
  let googleEnabled = false, googleOnly = false, signedOut = false, checkingGoogle = false;
  let serverConfig;

  function showWelcome() {
    welcome.hidden = false;
    switchPage.hidden = true;
    if (switchWrap) switchWrap.hidden = true;
    document.getElementById('account-mode-tag').textContent = 'Multijogador';
    document.getElementById('account-step-indicator').textContent = '';
    document.getElementById('account-title').textContent = 'Entrar no Circuit';
    document.getElementById('account-description').textContent = 'Abre o convite de um amigo ou aloja uma rua neste computador.';
  }

  async function loadServerConfig() {
    if (callback) return null;
    try {
      const response = await fetch('/api/circuit/config', { cache: 'no-store', signal: AbortSignal.timeout(4000) });
      if (!response.ok) return null;
      serverConfig = await response.json();
      return serverConfig;
    } catch { return null; }
  }

  inviteOpen.addEventListener('click', () => {
    inviteForm.hidden = !inviteForm.hidden;
    inviteOpen.setAttribute('aria-expanded', String(!inviteForm.hidden));
    if (!inviteForm.hidden) inviteInput.focus();
  });
  inviteForm.addEventListener('submit', event => {
    event.preventDefault();
    try {
      const url = new URL(inviteInput.value.trim());
      if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
          !/^\/i\/[A-Za-z0-9_-]{32}$/.test(url.pathname)) throw new Error();
      if (sharedLook && inviteLook.checked) url.hash = new URLSearchParams({ look: sharedLook, ...(loopback && { office: location.origin }) });
      location.assign(url.href);
    } catch {
      message.textContent = 'Cola o link de convite completo que recebeste.';
      message.dataset.tone = 'error';
      inviteInput.focus();
    }
  });
  hostingStart.addEventListener('click', async () => {
    hostingStart.disabled = true;
    try {
      const config = serverConfig ?? await loadServerConfig();
      const url = new URL(config?.hostingUrl);
      if (url.href !== 'http://127.0.0.1:5921/') throw new Error();
      url.searchParams.set('back', location.origin);
      url.searchParams.set('theme', document.documentElement.dataset.theme);
      if (sharedLook) url.hash = new URLSearchParams({ look: sharedLook });
      location.assign(url.href);
    } catch {
      message.textContent = 'O alojamento do Circuit ainda não está disponível nesta instalação.';
      message.dataset.tone = 'error';
    } finally {
      hostingStart.disabled = false;
    }
  });

  const transfer = new URLSearchParams(location.hash.slice(1)).get('wardrobeReturn');
  if (canLaunch && transfer) {
    try {
      const portal = new URL(transfer);
      if (portal.origin !== 'https://bitbuddies-circuit.tail7bcfd5.ts.net' || portal.pathname !== '/') throw new Error();
      history.replaceState(null, '', location.pathname + location.search);
      hostingStart.hidden = true;
      if (switchWrap) switchWrap.hidden = true;
      switchPage.hidden = true;
      document.getElementById('account-mode-tag').textContent = 'Vestuário';
      document.getElementById('account-step-indicator').textContent = '';
      document.getElementById('account-title').textContent = 'Levar o vestuário local';
      document.getElementById('account-description').textContent = 'Abre no Circuit o boneco e os conjuntos guardados neste navegador.';
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn-primary';
      button.textContent = sharedLook ? 'Levar o meu vestuário para o Circuit' : 'Voltar ao Circuit';
      hostingStart.after(button);
      if (!sharedLook) message.textContent = 'Ainda não tens um visual ou conjuntos guardados neste navegador.';
      button.addEventListener('click', () => {
        const fragment = new URLSearchParams(portal.hash.slice(1));
        fragment.set('office', location.origin);
        fragment.set('wardrobe', '1');
        if (sharedLook) fragment.set('look', sharedLook);
        portal.hash = fragment;
        location.assign(portal.href);
      });
      return;
    } catch { /* Invalid destinations do not replace the ordinary login. */ }
  }
  const showGoogle = () => {
    const visible = signedOut && googleEnabled;
    googleButton.hidden = !visible;
    if (authDivider) authDivider.hidden = !visible || googleOnly;
    if (signedOut && googleOnly) {
      document.querySelector('#account-email .field-group').hidden = true;
      document.querySelector('#account-email button[type=submit]').hidden = true;
      document.getElementById('circuit-email').disabled = true;
      document.getElementById('account-description').textContent = remoteOffice
        ? 'Usa a mesma conta Google que ligaste no computador do escritório.'
        : 'Liga a tua conta Google para abrir este escritório noutro computador.';
      document.getElementById('account-step-indicator').textContent = 'Google';
      document.getElementById('account-auth-method').textContent = 'Acesso privado com Google';
      if (switchWrap) switchWrap.hidden = true;
    }
  };

  async function checkGoogle() {
    if (callback || checkingGoogle) return;
    checkingGoogle = true;
    try {
      const result = await request('google_available');
      const data = result.ok && await result.json();
      googleEnabled = data.enabled === true;
      googleOnly = googleEnabled && data.googleOnly === true;
      showGoogle();
    } catch { /* Email sign-in is independent of Google availability. */ }
    finally { checkingGoogle = false; }
  }

  const account = api.mount({
    mode,
    stage,
    transport: request,
    remoteOffice: remoteOffice || ownerSetup,
    onAccess(state) {
      signedOut = state === 'signed_out';
      const hideSwitch = remoteOffice || (callback ? state !== 'signed_out' : state !== 'signed_out' && state !== 'unavailable');
      switchPage.hidden = hideSwitch;
      if (switchWrap) switchWrap.hidden = hideSwitch;
      showGoogle();
      if (signedOut) void checkGoogle();
      if (state === 'signed_in' || state === 'test_credential') location.replace(pageUrl(''));
    },
  });

  if (callback) {
    if (googleLoading) googleLoading.hidden = false;
    async function finish() {
      try {
        if (!flow?.secret || query.getAll('code').length !== 1 || query.getAll('state').length !== 1 || query.has('error')) throw new Error();
        const reply = await request('google_finish', { state: query.get('state'), code: query.get('code'), flowSecret: flow.secret });
        const data = await reply.json();
        if (!reply.ok) throw new Error(api.messages.get(data.error));
        if (data.state !== 'signed_in' && data.state !== 'choose_name') throw new Error();
        account.render(data, true);
      } catch (error) {
        if (googleLoading) googleLoading.hidden = true;
        const stepIndicator = document.getElementById('account-step-indicator');
        if (stepIndicator) stepIndicator.textContent = 'Falha na ligação';
        document.getElementById('account-description').textContent =
          error.message || 'A entrada com Google não foi concluída. Volta à página de login para tentar novamente.';
        switchPage.href = pageUrl(flow?.mode === 'register' ? 'register' : 'login');
        switchPage.textContent = flow?.mode === 'register' ? 'Voltar ao registo' : 'Voltar ao login';
        switchPage.hidden = false;
        if (switchWrap) switchWrap.hidden = false;
      }
    }
    void finish();
    return;
  }

  function base64url(bytes) {
    return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  }

  googleButton.addEventListener('click', async () => {
    googleButton.disabled = true;
    message.textContent = '';
    message.dataset.tone = '';
    try {
      const secret = base64url(crypto.getRandomValues(new Uint8Array(32)));
      const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
      const reply = await request('google_start', { flowProof: base64url(new Uint8Array(hash)) });
      const data = await reply.json();
      if (!reply.ok) throw new Error(api.messages.get(data.error));
      const url = new URL(data.url);
      if (url.origin !== 'https://accounts.google.com' || url.pathname !== '/o/oauth2/v2/auth') throw new Error();
      sessionStorage.setItem(flowKey, JSON.stringify({ secret, mode, returning, inApp, ownerSetup }));
      location.assign(url.href);
    } catch (error) {
      message.textContent = error.message || 'Não foi possível iniciar a entrada com Google.';
      message.dataset.tone = 'error';
    } finally { googleButton.disabled = false; }
  });

  addEventListener('pageshow', event => { if (event.persisted && (!serverConfig || serverConfig.configured)) account.refresh(); });
  if (remoteOffice || ownerSetup) account.refresh();
  else void loadServerConfig().then(cfg => {
    if (!cfg || cfg.configured) account.refresh();
    else showWelcome();
  });
})();
