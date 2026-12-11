(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const messages = new Map([
    ['circuit_invalid_email', 'Confirma o endereço de e-mail e tenta novamente.'],
    ['circuit_code_rate_limited', 'Espera um pouco antes de pedires outro código.'],
    ['circuit_mail_unavailable', 'Não conseguimos entregar o código. Verifica o endereço e tenta novamente.'],
    ['circuit_invalid_code', 'O código não é válido. Confirma os seis dígitos ou pede outro código.'],
    ['circuit_code_expired', 'A confirmação expirou. Pede outro código.'],
    ['circuit_invalid_name', 'Usa 3 a 20 caracteres. Começa por uma letra ou número. Podes usar hífen e underscore.'],
    ['circuit_name_taken', 'Esse nome já está em uso. Escolhe outro.'],
    ['circuit_no_address', 'O Circuit não tem moradas disponíveis.'],
    ['circuit_busy', 'Já há um pedido em curso. Tenta novamente.'],
    ['circuit_session_storage', 'Não foi possível guardar a sessão neste computador.'],
    ['circuit_google_failed', 'Não foi possível confirmar a conta Google. Tenta novamente.'],
    ['circuit_google_unavailable', 'O acesso com Google não está disponível nesta instalação.'],
    ['circuit_google_use_email', 'Para este endereço, confirma a conta com um código de e-mail.'],
    ['circuit_not_office_owner', 'Entra com a conta Circuit ligada a este escritório.'],
    ['circuit_remote_unavailable', 'O acesso remoto não está disponível. Confirma a conta Circuit no computador do escritório.'],
    ['circuit_invalid_appearance', 'Não foi possível guardar o visual do boneco. Tenta novamente.'],
    ['circuit_incompatible_protocol', 'Este servidor não é compatível com esta versão do Circuit.'],
  ]);
  const unavailable = 'Não foi possível contactar o Circuit. Tenta novamente.';
  function firstAccountPage() {
    return 'login';
  }
  function pageUrl(page, returning) {
    return '/circuit/' + (page ? page + '/' : '') + (returning ? '?from=office' : '');
  }
  function request(action, data = {}, remoteOffice = false, ownerSetup = false) {
    const path = remoteOffice ? '/api/remote/login' : ownerSetup ? '/api/host/remote-access/account' : '/api/circuit/account';
    return fetch(path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, ...data }), signal: AbortSignal.timeout(action === 'google_finish' ? 12000 : 7000), cache: 'no-store',
    });
  }

  function mount({ mode, onAccess, stage, transport = request, remoteOffice = false }) {
    const panel = $('circuit-account'), title = $('account-title'), description = $('account-description');
    const modeTag = $('account-mode-tag'), stepIndicator = $('account-step-indicator');
    const email = $('circuit-email'), name = $('circuit-name');
    const codeEmailValue = $('code-email-value');
    const otpStage = $('otp-stage'), otpCardsLayer = $('otp-cards-layer');
    const otpRing = $('otp-ring'), otpParticles = $('otp-particles');
    const otpCards = Array.from(panel.querySelectorAll('.otp-card'));
    const otpDigits = Array.from(panel.querySelectorAll('.otp-digit'));
    const codeFirst = otpDigits[0] || $('circuit-code');
    const nameplateValue = $('nameplate-value');
    const playerReadyBox = $('account-player-ready');
    const playerReadyCanvas = $('player-ready-canvas');
    const namePreviewCanvas = $('name-preview-canvas');
    const appearanceChoiceBox = $('account-appearance-choice');
    const chooseLocalBtn = $('choose-local-appearance');
    const chooseAccountBtn = $('choose-account-appearance');
    const choiceLocalCanvas = $('choice-local-canvas');
    const choiceAccountCanvas = $('choice-account-canvas');
    const ruleLength = $('rule-length'), ruleStart = $('rule-start'), ruleChars = $('rule-chars');
    const message = $('account-message');
    const isRegistration = mode === 'register';
    let busy = false, state = 'loading', profile, pendingChoice = null, otpTimers = [];

    function setControlsDisabled(disabled) {
      for (const control of panel.querySelectorAll('button,input')) control.disabled = disabled;
    }

    function setMessage(text = '', tone = 'error') {
      message.textContent = text;
      message.dataset.tone = text ? tone : '';
    }

    function setOtpPhase(phase) {
      if (otpStage) otpStage.dataset.phase = phase;
    }

    function clearOtpTimers() {
      for (const timer of otpTimers) clearTimeout(timer);
      otpTimers = [];
    }

    function clearOtpFx() {
      if (otpParticles) otpParticles.replaceChildren();
      if (otpRing) otpRing.classList.remove('is-ice-ring', 'is-ok-ring');
      if (otpCardsLayer) otpCardsLayer.classList.remove('is-deck-land', 'is-charging');
      for (const card of otpCards) card.classList.remove('is-ready-ripple');
    }

    function triggerOtpRing(kind) {
      if (!otpRing) return;
      otpRing.classList.remove('is-ice-ring', 'is-ok-ring');
      void otpRing.offsetWidth;
      otpRing.classList.add(kind === 'ok' ? 'is-ok-ring' : 'is-ice-ring');
    }

    function spawnParticle({ x, y, tx, ty, size, color, dur, delay = 0, star = false, dust = false }) {
      if (!otpParticles) return;
      const node = document.createElement('span');
      node.className = dust ? 'otp-dust' : (star ? 'otp-spark is-star' : 'otp-spark');
      node.style.left = x + '%';
      node.style.top = y + '%';
      node.style.setProperty('--tx', tx + 'px');
      node.style.setProperty('--ty', ty + 'px');
      if (size) node.style.setProperty('--size', size + 'px');
      node.style.setProperty('--color', color);
      node.style.setProperty('--dur', dur + 'ms');
      node.style.setProperty('--delay', delay + 'ms');
      node.addEventListener('animationend', () => node.remove(), { once: true });
      otpParticles.appendChild(node);
    }

    function spawnCardGlint(idx) {
      const xPct = ((idx + 0.5) / 6) * 100;
      spawnParticle({ x: xPct - 1.5, y: 24, tx: -10, ty: -18, size: 4, color: '#a9e9e9', dur: 320 });
      spawnParticle({ x: xPct + 1.5, y: 20, tx: 11, ty: -22, size: 3, color: '#f2fbff', dur: 360, delay: 30 });
    }

    function popOtpCard(idx, emitSpark = true) {
      const card = otpCards[idx];
      if (!card) return;
      card.classList.remove('is-popping');
      void card.offsetWidth;
      card.classList.add('is-popping');
      if (emitSpark) spawnCardGlint(idx);
    }

    function triggerReadyRipple() {
      for (const card of otpCards) {
        card.classList.remove('is-ready-ripple');
        void card.offsetWidth;
        card.classList.add('is-ready-ripple');
      }
      otpTimers.push(setTimeout(() => {
        for (const card of otpCards) card.classList.remove('is-ready-ripple');
      }, 540));
    }

    function spawnVerifiedBurst() {
      const stars = [
        { angle: -150, dist: 54, size: 4, color: '#a9e9e9', star: true, dur: 460, delay: 0 },
        { angle: -112, dist: 48, size: 3, color: '#f2fbff', star: false, dur: 440, delay: 20 },
        { angle: -68,  dist: 50, size: 4, color: '#8dd1a1', star: true, dur: 470, delay: 10 },
        { angle: -26,  dist: 56, size: 4, color: '#a9e9e9', star: false, dur: 450, delay: 25 },
        { angle: 22,   dist: 52, size: 3, color: '#f2fbff', star: true, dur: 460, delay: 15 },
        { angle: 66,   dist: 46, size: 4, color: '#8dd1a1', star: false, dur: 430, delay: 30 },
        { angle: 118,  dist: 48, size: 3, color: '#a9e9e9', star: true, dur: 450, delay: 18 },
        { angle: 158,  dist: 54, size: 4, color: '#8dd1a1', star: false, dur: 470, delay: 8 },
      ];
      for (const s of stars) {
        const rad = (s.angle * Math.PI) / 180;
        spawnParticle({
          x: 50, y: 50,
          tx: Math.round(Math.cos(rad) * s.dist),
          ty: Math.round(Math.sin(rad) * s.dist),
          size: s.size, color: s.color, dur: s.dur, delay: s.delay, star: s.star,
        });
      }
      const dust = [
        { x: 44, y: 42, tx: -18, ty: -28, color: '#a9e9e9', dur: 860, delay: 70 },
        { x: 56, y: 44, tx: 22,  ty: -30, color: '#8dd1a1', dur: 900, delay: 95 },
        { x: 48, y: 58, tx: -26, ty: -14, color: '#f2fbff', dur: 820, delay: 110 },
        { x: 53, y: 56, tx: 24,  ty: -16, color: '#a9e9e9', dur: 880, delay: 85 },
        { x: 50, y: 38, tx: 4,   ty: -34, color: '#f2fbff', dur: 920, delay: 130 },
      ];
      for (const d of dust) spawnParticle({ ...d, dust: true });
    }

    function getOtpValue() {
      return otpDigits.map(input => input.value).join('');
    }

    function setOtpValue(raw, animatePop = false) {
      const clean = String(raw || '').replace(/\D/g, '').slice(0, 6);
      const prevFull = getOtpValue().length === 6;
      otpDigits.forEach((input, idx) => {
        const ch = clean[idx] || '';
        const changed = ch && input.value !== ch;
        input.value = ch;
        input.dataset.filled = ch ? 'true' : 'false';
        if (otpCards[idx]) otpCards[idx].dataset.filled = ch ? 'true' : 'false';
        if (animatePop && changed) popOtpCard(idx, idx === clean.length - 1);
      });
      if (animatePop && clean.length === 6 && !prevFull) triggerReadyRipple();
    }

    function updateNamePreview() {
      if (!name) return;
      const raw = name.value;
      const value = raw.trim();
      const hasInput = raw.length > 0;
      const lenOk = value.length >= 3 && value.length <= 20;
      const startOk = /^[A-Za-z0-9]/.test(value);
      const charsOk = value.length > 0 && /^[A-Za-z0-9_-]+$/.test(value);
      if (nameplateValue) nameplateValue.textContent = value || 'teu_nome';
      if (ruleLength) ruleLength.dataset.valid = hasInput ? String(lenOk) : '';
      if (ruleStart) ruleStart.dataset.valid = hasInput ? String(startOk) : '';
      if (ruleChars) ruleChars.dataset.valid = hasInput ? String(charsOk) : '';
      if (stage && state === 'choose_name') {
        stage.setPlayer({ name: value || 'Novo morador', focus: true });
      }
    }

    function drawCharacterPreviews(nextState, choice) {
      const actors = window.CircuitActors;
      if (!actors?.drawPreview || !actors?.playerState) {
        if (playerReadyBox) playerReadyBox.hidden = true;
        return;
      }
      const local = actors.playerState();
      const showReadyBanner = (nextState === 'signed_out' || nextState === 'code_sent')
        && (local.hasStoredAppearance || local.hasLocalDraft);
      if (playerReadyBox) playerReadyBox.hidden = !showReadyBanner;
      if (showReadyBanner && playerReadyCanvas) {
        actors.drawPreview(playerReadyCanvas, local.appearance, { dir: 'down', pose: 'stand' });
      }
      if (nextState === 'choose_name' && namePreviewCanvas) {
        actors.drawPreview(namePreviewCanvas, local.appearance, { dir: 'down', pose: 'stand' });
      }
      if (nextState === 'choose_appearance' && choice) {
        if (choiceLocalCanvas) actors.drawPreview(choiceLocalCanvas, choice.localAppearance, { dir: 'down', pose: 'stand' });
        if (choiceAccountCanvas) actors.drawPreview(choiceAccountCanvas, choice.remoteAppearance, { dir: 'down', pose: 'stand' });
      }
    }

    async function resolveSignedIn(data, focus) {
      const actors = window.CircuitActors;
      if (!actors?.playerState) {
        render({ ...data, _synced: true }, focus);
        return;
      }
      const local = actors.playerState();
      const remoteAppearance = data.profile?.appearance;

      if (!remoteAppearance) {
        if (local.hasStoredAppearance || local.hasLocalDraft) {
          busy = true;
          setControlsDisabled(true);
          panel.setAttribute('aria-busy', 'true');
          let nextProfile = data.profile;
          try {
            const response = await request('save_appearance', local.wirePayload);
            if (response.ok) {
              const payload = await response.json();
              if (payload?.profile) nextProfile = payload.profile;
              actors.clearLocalDraft();
            }
          } catch { /* Keep local draft so it can sync later without blocking entry. */ }
          finally {
            busy = false;
            setControlsDisabled(false);
            panel.removeAttribute('aria-busy');
          }
          render({ ...data, profile: nextProfile, _synced: true }, focus);
          return;
        }
        render({ ...data, _synced: true }, focus);
        return;
      }

      if (local.hasLocalDraft && !actors.sameAppearance(local.appearance, remoteAppearance)) {
        render({
          state: 'choose_appearance',
          profile: data.profile,
          localAppearance: local.appearance,
          remoteAppearance,
        }, true);
        return;
      }

      actors.hydrateAccount(data.profile);
      render({ ...data, _synced: true }, focus);
    }

    function render(data, focus = false) {
      if (remoteOffice && data.state === 'signed_in') {
        onAccess('signed_in');
        return;
      }
      if (data.state === 'signed_in' && !data._synced) {
        void resolveSignedIn(data, focus);
        return;
      }

      clearOtpTimers();
      clearOtpFx();
      setOtpPhase('row');
      state = data.state;
      profile = data.profile;
      pendingChoice = state === 'choose_appearance' ? data : null;

      if (modeTag && stepIndicator) {
        if (state === 'unavailable') {
          modeTag.textContent = isRegistration ? 'Registo' : 'Login';
          stepIndicator.textContent = 'Sem ligação';
        } else if (state === 'signed_in') {
          modeTag.textContent = 'Sessão ativa';
          stepIndicator.textContent = 'Circuit';
        } else if (state === 'choose_appearance') {
          modeTag.textContent = profile?.name || 'Conta Circuit';
          stepIndicator.textContent = 'Último passo · Boneco';
        } else if (state === 'choose_name') {
          modeTag.textContent = mode === 'google' ? 'Conta Google' : (isRegistration ? 'Registo' : 'Login');
          stepIndicator.textContent = isRegistration ? 'Passo 3 de 3 · Nome' : 'Último passo · Nome';
        } else if (state === 'code_sent') {
          modeTag.textContent = isRegistration ? 'Registo' : 'Login';
          stepIndicator.textContent = isRegistration ? 'Passo 2 de 3 · Código' : 'Passo 2 de 2 · Código';
        } else {
          modeTag.textContent = isRegistration ? 'Registo' : 'Login';
          stepIndicator.textContent = isRegistration ? 'Passo 1 de 3 · E-mail' : 'Passo 1 de 2 · E-mail';
        }
      }

      title.textContent = state === 'signed_in' ? profile.name :
        state === 'choose_appearance' ? 'Escolhe o teu boneco' :
        state === 'code_sent' ? 'Confirma o teu e-mail' :
        state === 'choose_name' ? 'Escolhe o teu nome de jogador' :
        isRegistration ? 'Criar conta no Circuit' : 'Entrar no Circuit';
      description.textContent = state === 'signed_in' ? 'A tua conta do Circuit está ligada neste computador.' :
        state === 'choose_appearance' ? 'Configuraste um boneco neste computador, mas a tua conta já tem outro guardado.' :
        state === 'code_sent' ? 'O código tem seis dígitos e é válido durante 10 minutos.' :
        state === 'choose_name' ? '3 a 20 caracteres. Usa letras sem acentos, números, hífen ou underscore.' :
        state === 'unavailable' ? 'A ligação ao Circuit está indisponível.' :
        state === 'remote_unlinked' ? 'Liga uma conta Circuit no próprio escritório para ativares a entrada remota.' :
        remoteOffice ? 'Entra com a conta Circuit ligada a este escritório.' :
        isRegistration ? 'Confirma o teu e-mail e escolhe o nome que vais usar na cidade.' :
        'Usa o e-mail da tua conta para receberes um código de entrada.';

      $('account-email').hidden = state !== 'signed_out';
      $('account-code').hidden = state !== 'code_sent';
      $('account-name').hidden = state !== 'choose_name';
      if (appearanceChoiceBox) appearanceChoiceBox.hidden = state !== 'choose_appearance';
      const unavailableBox = $('account-unavailable');
      if (unavailableBox) unavailableBox.hidden = state !== 'unavailable';
      const retry = $('account-retry');
      if (retry && !unavailableBox) retry.hidden = state !== 'unavailable';
      const googleLoading = $('account-google-loading');
      if (googleLoading) googleLoading.hidden = true;

      if (codeEmailValue && email?.value) codeEmailValue.textContent = email.value.trim();
      if (state === 'signed_in') { email.value = ''; setOtpValue(''); name.value = ''; }
      drawCharacterPreviews(state, pendingChoice);
      if (state === 'choose_name') updateNamePreview();
      else if (state === 'choose_appearance' && stage && pendingChoice) {
        stage.setPlayer({ name: profile?.name || '', focus: true, appearance: pendingChoice.localAppearance });
      }
      else if (stage) stage.setPlayer({ name: '', focus: false, appearance: 0 });

      onAccess(state);
      if (focus) ({
        signed_out: email, code_sent: codeFirst, choose_name: name,
        choose_appearance: chooseLocalBtn,
        unavailable: $('account-retry'),
      })[state]?.focus({ preventScroll: true });
    }

    async function send(action, data = {}, focus = true) {
      if (busy) return;
      busy = true;
      setControlsDisabled(true);
      panel.setAttribute('aria-busy', 'true');
      setMessage('');
      let next, feedback = '';
      try {
        const response = await transport(action, data);
        const payload = await response.json();
        if (response.ok) next = payload;
        else {
          feedback = messages.get(payload.error) ?? unavailable;
          if (action === 'status') next = { state: 'unavailable' };
          if (payload.error === 'circuit_code_expired') next = { state: 'signed_out' };
        }
      } catch {
        feedback = unavailable;
        if (action === 'status') next = { state: 'unavailable' };
      } finally {
        busy = false;
        setControlsDisabled(false);
        panel.removeAttribute('aria-busy');
      }
      if (next) render(next, focus);
      if (feedback) setMessage(feedback, 'error');
    }

    async function verifyOtp() {
      if (busy) return;
      const code = getOtpValue();
      if (!/^[0-9]{6}$/.test(code)) {
        setMessage(messages.get('circuit_invalid_code'), 'error');
        const firstEmpty = otpDigits.find(i => !i.value) || codeFirst;
        firstEmpty?.focus({ preventScroll: true });
        return;
      }

      clearOtpTimers();
      clearOtpFx();
      busy = true;
      setControlsDisabled(true);
      panel.setAttribute('aria-busy', 'true');
      setMessage('');

      const startTime = performance.now();
      const anticipateMs = 75;
      const fanMs = 330;
      const deckLockMs = 320;
      const deckReadyMinMs = anticipateMs + fanMs + deckLockMs + 80;

      // Start the real server verification in parallel with the 6-card animation
      setOtpPhase('anticipate');
      otpTimers.push(setTimeout(() => {
        if (state === 'code_sent' && busy) setOtpPhase('fan');
      }, anticipateMs));
      otpTimers.push(setTimeout(() => {
        if (state === 'code_sent' && busy) setOtpPhase('deck');
      }, anticipateMs + fanMs));
      otpTimers.push(setTimeout(() => {
        if (state === 'code_sent' && busy && otpStage?.dataset.phase === 'deck') {
          if (otpCardsLayer) {
            otpCardsLayer.classList.remove('is-deck-land', 'is-charging');
            void otpCardsLayer.offsetWidth;
            otpCardsLayer.classList.add('is-deck-land');
          }
          triggerOtpRing('ice');
          otpTimers.push(setTimeout(() => {
            if (state === 'code_sent' && busy && otpStage?.dataset.phase === 'deck' && otpCardsLayer) {
              otpCardsLayer.classList.remove('is-deck-land');
              otpCardsLayer.classList.add('is-charging');
            }
          }, 240));
        }
      }, anticipateMs + fanMs + deckLockMs));

      let next, feedback = '', expired = false;
      try {
        const response = await transport('verify_code', { code });
        const payload = await response.json();
        if (response.ok) next = payload;
        else {
          feedback = messages.get(payload.error) ?? unavailable;
          expired = payload.error === 'circuit_code_expired';
        }
      } catch {
        feedback = unavailable;
      }

      if (next) {
        const waitForDeck = Math.max(0, deckReadyMinMs - (performance.now() - startTime));
        await new Promise(resolve => otpTimers.push(setTimeout(resolve, waitForDeck)));
        if (otpCardsLayer) otpCardsLayer.classList.remove('is-deck-land', 'is-charging');
        setOtpPhase('verified');
        triggerOtpRing('ok');
        spawnVerifiedBurst();
        await new Promise(resolve => otpTimers.push(setTimeout(resolve, 620)));
        clearOtpTimers();
        clearOtpFx();
        busy = false;
        setControlsDisabled(false);
        panel.removeAttribute('aria-busy');
        render(next, true);
        return;
      }

      // Error recovery: localized horizontal recoil + blocked-red flash -> return to row
      clearOtpTimers();
      if (otpCardsLayer) otpCardsLayer.classList.remove('is-deck-land', 'is-charging');
      setOtpPhase('recoil');
      await new Promise(resolve => otpTimers.push(setTimeout(resolve, 260)));
      clearOtpTimers();
      clearOtpFx();
      setOtpPhase('row');
      busy = false;
      setControlsDisabled(false);
      panel.removeAttribute('aria-busy');
      if (expired) {
        setOtpValue('');
        render({ state: 'signed_out' }, true);
      } else if (codeFirst) {
        codeFirst.focus({ preventScroll: true });
        codeFirst.select();
      }
      if (feedback) setMessage(feedback, 'error');
    }

    // 6-digit OTP input interactions
    otpDigits.forEach((input, idx) => {
      input.addEventListener('focus', () => {
        if (input.value) input.select();
      });

      input.addEventListener('input', () => {
        const digits = input.value.replace(/\D/g, '');
        if (digits.length > 1) {
          setOtpValue(digits, true);
          otpDigits[Math.min(5, digits.length)]?.focus();
          return;
        }
        input.value = digits;
        input.dataset.filled = digits ? 'true' : 'false';
        if (otpCards[idx]) otpCards[idx].dataset.filled = digits ? 'true' : 'false';
        if (digits) {
          popOtpCard(idx, true);
          if (idx < 5) otpDigits[idx + 1]?.focus();
          if (getOtpValue().length === 6) triggerReadyRipple();
        }
      });

      input.addEventListener('keydown', event => {
        if (event.key === 'Backspace' && !input.value && idx > 0) {
          otpDigits[idx - 1].value = '';
          otpDigits[idx - 1].dataset.filled = 'false';
          if (otpCards[idx - 1]) otpCards[idx - 1].dataset.filled = 'false';
          otpDigits[idx - 1].focus();
          event.preventDefault();
        } else if (event.key === 'ArrowLeft' && idx > 0) {
          otpDigits[idx - 1].focus();
          event.preventDefault();
        } else if (event.key === 'ArrowRight' && idx < 5) {
          otpDigits[idx + 1].focus();
          event.preventDefault();
        }
      });

      input.addEventListener('paste', event => {
        const pasted = (event.clipboardData || window.clipboardData).getData('text');
        const digits = pasted.replace(/\D/g, '').slice(0, 6);
        if (!digits) return;
        event.preventDefault();
        setOtpValue(digits, true);
        otpDigits[Math.min(5, digits.length)]?.focus();
      });
    });

    name?.addEventListener('input', updateNamePreview);

    $('account-email').addEventListener('submit', event => {
      event.preventDefault();
      if (codeEmailValue) codeEmailValue.textContent = email.value.trim();
      setOtpValue('');
      void send('request_code', { email: email.value });
    });
    $('account-code').addEventListener('submit', event => { event.preventDefault(); void verifyOtp(); });
    $('account-name').addEventListener('submit', event => { event.preventDefault(); void send('choose_name', { name: name.value.trim() }); });
    $('account-resend').addEventListener('click', () => { setOtpValue(''); void send('request_code', { email: email.value }); });
    $('account-back').addEventListener('click', () => { setOtpValue(''); setMessage(''); render({ state: 'signed_out' }, true); });
    $('account-retry').addEventListener('click', () => void send('status'));

    const previewChoice = appearance => {
      if (state === 'choose_appearance' && stage && pendingChoice) {
        stage.setPlayer({ name: profile?.name || '', focus: true, appearance });
      }
    };
    chooseLocalBtn?.addEventListener('mouseenter', () => pendingChoice && previewChoice(pendingChoice.localAppearance));
    chooseLocalBtn?.addEventListener('focus', () => pendingChoice && previewChoice(pendingChoice.localAppearance));
    chooseAccountBtn?.addEventListener('mouseenter', () => pendingChoice && previewChoice(pendingChoice.remoteAppearance));
    chooseAccountBtn?.addEventListener('focus', () => pendingChoice && previewChoice(pendingChoice.remoteAppearance));

    chooseLocalBtn?.addEventListener('click', async () => {
      if (busy || !pendingChoice || !window.CircuitActors?.playerState) return;
      busy = true;
      setControlsDisabled(true);
      panel.setAttribute('aria-busy', 'true');
      setMessage('');
      let nextProfile = pendingChoice.profile;
      let feedback = '';
      try {
        const response = await request('save_appearance', window.CircuitActors.playerState().wirePayload);
        const payload = await response.json();
        if (response.ok) {
          if (payload?.profile) nextProfile = payload.profile;
          window.CircuitActors.clearLocalDraft();
        } else {
          feedback = messages.get(payload.error) ?? unavailable;
        }
      } catch {
        feedback = unavailable;
      } finally {
        busy = false;
        setControlsDisabled(false);
        panel.removeAttribute('aria-busy');
      }
      if (feedback) {
        setMessage(feedback, 'error');
        return;
      }
      render({ state: 'signed_in', profile: nextProfile, _synced: true }, true);
    });

    chooseAccountBtn?.addEventListener('click', () => {
      if (busy || !pendingChoice || !window.CircuitActors?.hydrateAccount) return;
      window.CircuitActors.hydrateAccount(pendingChoice.profile);
      render({ state: 'signed_in', profile: pendingChoice.profile, _synced: true }, true);
    });

    return { refresh: () => void send('status', {}, false), render };
  }

  window.CircuitAccount = { mount, request, firstAccountPage, pageUrl, messages };
})();
