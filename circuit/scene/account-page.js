(async () => {
  'use strict';
  const api = window.CircuitAccount;
  const mode = document.documentElement.dataset.accountMode;
  const query = new URLSearchParams(location.search);
  const flowKey = 'bitbuddies-circuit-google-flow';
  const themeKey = 'bitbuddies-circuit-theme';
  const callback = mode === 'google';
  const remoteOffice = mode !== 'register' && await fetch('/api/remote/login', {
    cache: 'no-store', signal: AbortSignal.timeout(4000),
  }).then(async reply => reply.ok && (await reply.json()).remote === true).catch(() => false);
  const request = (action, data) => api.request(action, data, remoteOffice);

  let flow;
  if (callback) {
    history.replaceState(null, '', '/circuit/google/');
    try { flow = JSON.parse(sessionStorage.getItem(flowKey)); sessionStorage.removeItem(flowKey); } catch { /* No matching browser flow. */ }
  }

  const returning = callback ? flow?.returning === true : query.get('from') === 'office';
  const inApp = callback ? flow?.inApp === true : query.get('view') === 'app';
  const pageUrl = page => {
    if (remoteOffice) return page ? '/circuit/login/' : '/';
    if (!inApp) return api.pageUrl(page, returning);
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
    if (certificate && location.protocol === 'https:') certificate.hidden = false;
  }

  const switchPage = document.getElementById('account-switch');
  switchPage.href = pageUrl(mode === 'register' ? 'login' : 'register');

  (switchWrap || switchPage).insertAdjacentHTML('beforebegin', `
    <div id="circuit-server-bar" class="circuit-server-bar" hidden>
      <div class="circuit-server-bar__info">
        <span class="circuit-server-bar__label">Servidor Circuit</span>
        <span id="circuit-server-url" class="circuit-server-bar__url"></span>
      </div>
      <div class="circuit-server-bar__actions">
        <button type="button" id="circuit-server-change" class="circuit-server-mini">Mudar</button>
      </div>
    </div>

    <div id="circuit-host-share" class="circuit-host-share" hidden>
      <div class="circuit-host-share__row">
        <span class="circuit-host-share__badge">Host público ativo</span>
        <button type="button" id="circuit-host-copy" class="circuit-server-mini circuit-server-mini--accent">Copiar convite</button>
      </div>
      <span id="circuit-host-url" class="circuit-server-bar__url"></span>
    </div>

    <form id="circuit-server-form" class="account-form" hidden novalidate>
      <div class="field-group">
        <label for="circuit-server-input" class="field-label">Endereço do Circuit</label>
        <input id="circuit-server-input" class="text-input" type="url" autocomplete="off" spellcheck="false" placeholder="https://nome-da-rua.trycloudflare.com" required>
        <p class="circuit-server-hint">Cola o endereço HTTPS de quem dá host. O BitBuddies testa a ligação e guarda-a sem reiniciar.</p>
      </div>
      <button type="submit" id="circuit-server-submit" class="btn-primary">Testar e ligar</button>
      <div id="circuit-server-extra" class="account-links-row" hidden>
        <button type="button" class="btn-secondary" id="circuit-server-cancel">Cancelar</button>
        <button type="button" class="btn-secondary" id="circuit-server-disconnect">Desligar</button>
      </div>
    </form>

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
      <button type="button" class="btn-secondary" id="account-unavailable-change">Mudar servidor Circuit</button>
    </div>

    <p id="account-message" class="account-message" role="status" aria-live="polite"></p>
  `);

  const googleButton = document.getElementById('account-google');
  const authDivider = document.getElementById('auth-divider');
  const googleLoading = document.getElementById('account-google-loading');
  const message = document.getElementById('account-message');
  const serverBar = document.getElementById('circuit-server-bar');
  const serverUrlEl = document.getElementById('circuit-server-url');
  const serverChangeBtn = document.getElementById('circuit-server-change');
  const unavailableChangeBtn = document.getElementById('account-unavailable-change');
  const hostShare = document.getElementById('circuit-host-share');
  const hostUrlEl = document.getElementById('circuit-host-url');
  const hostCopyBtn = document.getElementById('circuit-host-copy');
  const serverForm = document.getElementById('circuit-server-form');
  const serverInput = document.getElementById('circuit-server-input');
  const serverSubmit = document.getElementById('circuit-server-submit');
  const serverExtra = document.getElementById('circuit-server-extra');
  const serverCancel = document.getElementById('circuit-server-cancel');
  const serverDisconnect = document.getElementById('circuit-server-disconnect');
  let googleEnabled = false, signedOut = false, checkingGoogle = false;
  let serverConfig = null, editingServer = false;

  const accountForms = () => ['account-email', 'account-code', 'account-name', 'account-appearance-choice', 'account-unavailable', 'account-player-ready']
    .map(id => document.getElementById(id)).filter(Boolean);

  function renderServerUi() {
    if (callback || !serverConfig) return;
    const configured = Boolean(serverConfig.configured);
    const managed = Boolean(serverConfig.managedByEnv);
    if (hostShare && hostUrlEl) {
      hostShare.hidden = !serverConfig.hostPublicUrl;
      hostUrlEl.textContent = serverConfig.hostPublicUrl || '';
    }
    if (serverChangeBtn) serverChangeBtn.hidden = managed;
    if (unavailableChangeBtn) unavailableChangeBtn.hidden = managed;
    if (editingServer || !configured) {
      if (serverBar) serverBar.hidden = true;
      if (serverForm) serverForm.hidden = false;
      if (serverExtra) serverExtra.hidden = !configured;
      for (const el of accountForms()) el.hidden = true;
      switchPage.hidden = true;
      if (switchWrap) switchWrap.hidden = true;
      const modeTag = document.getElementById('account-mode-tag');
      const stepIndicator = document.getElementById('account-step-indicator');
      const title = document.getElementById('account-title');
      const desc = document.getElementById('account-description');
      if (modeTag) modeTag.textContent = 'Servidor';
      if (stepIndicator) stepIndicator.textContent = 'Passo 1 · Ligar a um Circuit';
      if (title) title.textContent = 'Ligar a um Circuit';
      if (desc) desc.textContent = 'Cola o endereço HTTPS do servidor de um amigo (ou o teu) para entrares na rua partilhada.';
      if (serverInput && !serverInput.value && serverConfig.url && !serverConfig.localCa) {
        serverInput.value = serverConfig.url;
      }
      return;
    }
    if (serverForm) serverForm.hidden = true;
    if (serverBar && serverUrlEl) {
      serverBar.hidden = false;
      serverUrlEl.textContent = serverConfig.url || '';
    }
  }

  async function loadServerConfig() {
    if (callback) return null;
    try {
      const response = await fetch('/api/circuit/config', { cache: 'no-store', signal: AbortSignal.timeout(4000) });
      if (!response.ok) return null;
      serverConfig = await response.json();
      renderServerUi();
      return serverConfig;
    } catch { return null; }
  }

  function openServerEditor() {
    editingServer = true;
    message.textContent = '';
    message.dataset.tone = '';
    if (serverInput && serverConfig?.url && !serverConfig.localCa) serverInput.value = serverConfig.url;
    renderServerUi();
    serverInput?.focus({ preventScroll: true });
  }

  serverChangeBtn?.addEventListener('click', openServerEditor);
  unavailableChangeBtn?.addEventListener('click', openServerEditor);
  serverCancel?.addEventListener('click', () => {
    editingServer = false;
    message.textContent = '';
    message.dataset.tone = '';
    renderServerUi();
    account.refresh();
  });

  serverDisconnect?.addEventListener('click', async () => {
    if (serverDisconnect.disabled) return;
    serverDisconnect.disabled = true;
    message.textContent = '';
    try {
      const response = await fetch('/api/circuit/config', {
        method: 'DELETE', headers: { 'Content-Type': 'application/json' }, cache: 'no-store',
      });
      if (response.ok) {
        serverConfig = await response.json();
        editingServer = false;
        if (serverInput) serverInput.value = '';
        renderServerUi();
        message.textContent = 'Ligação ao servidor removida.';
        message.dataset.tone = '';
      }
    } catch {
      message.textContent = 'Não foi possível desligar o servidor.';
      message.dataset.tone = 'error';
    } finally { serverDisconnect.disabled = false; }
  });

  serverForm?.addEventListener('submit', async event => {
    event.preventDefault();
    const url = serverInput?.value.trim() || '';
    if (!url) {
      message.textContent = 'Cola o endereço HTTPS do servidor Circuit.';
      message.dataset.tone = 'error';
      serverInput?.focus();
      return;
    }
    serverSubmit.disabled = true;
    serverSubmit.textContent = 'A testar ligação…';
    message.textContent = '';
    message.dataset.tone = '';
    try {
      const response = await fetch('/api/circuit/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
        cache: 'no-store',
        signal: AbortSignal.timeout(7000),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (payload.error === 'circuit_invalid_url') {
          message.textContent = 'Endereço inválido. Usa um URL https:// válido (ex.: https://nome.trycloudflare.com).';
        } else if (payload.error === 'circuit_incompatible_protocol') {
          message.textContent = 'Este servidor não é compatível com esta versão do Circuit.';
        } else if (payload.error === 'circuit_managed_by_env') {
          message.textContent = 'Este servidor Circuit está fixado por variável de ambiente.';
        } else {
          message.textContent = 'Não foi possível contactar esse servidor Circuit. Confirma se está online.';
        }
        message.dataset.tone = 'error';
        return;
      }
      serverConfig = payload;
      editingServer = false;
      renderServerUi();
      account.refresh();
    } catch {
      message.textContent = 'Não foi possível contactar esse servidor Circuit.';
      message.dataset.tone = 'error';
    } finally {
      serverSubmit.disabled = false;
      serverSubmit.textContent = 'Testar e ligar';
    }
  });

  hostCopyBtn?.addEventListener('click', async () => {
    const value = serverConfig?.hostPublicUrl;
    if (!value) return;
    try { await navigator.clipboard.writeText(value); } catch { /* Clipboard optional. */ }
    hostCopyBtn.textContent = 'Copiado!';
    setTimeout(() => { hostCopyBtn.textContent = 'Copiar convite'; }, 1800);
  });

  const showGoogle = () => {
    const visible = signedOut && googleEnabled;
    googleButton.hidden = !visible;
    if (authDivider) authDivider.hidden = !visible;
  };

  async function checkGoogle() {
    if (callback || checkingGoogle) return;
    checkingGoogle = true;
    try {
      const result = await request('google_available');
      googleEnabled = result.ok && (await result.json()).enabled === true;
      showGoogle();
    } catch { /* Email sign-in is independent of Google availability. */ }
    finally { checkingGoogle = false; }
  }

  const account = api.mount({
    mode,
    stage,
    transport: request,
    remoteOffice,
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
      sessionStorage.setItem(flowKey, JSON.stringify({ secret, mode, returning, inApp }));
      location.assign(url.href);
    } catch (error) {
      message.textContent = error.message || 'Não foi possível iniciar a entrada com Google.';
      message.dataset.tone = 'error';
    } finally { googleButton.disabled = false; }
  });

  addEventListener('pageshow', event => { if (event.persisted && (!serverConfig || serverConfig.configured)) account.refresh(); });
  if (remoteOffice) account.refresh();
  else void loadServerConfig().then(cfg => {
    if (!cfg || cfg.configured) account.refresh();
  });
})();
