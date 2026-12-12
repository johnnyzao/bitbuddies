import { launchLinks } from './launch.mjs';
import { mountPilot } from './pilot.mjs';
import { I18N_DATA } from './data.js';
import { drawAnimatedEngineEmblem } from './pixel-art.js';
import { attachAutoHideScrollbar } from './scrollbar.js';

const params = new URLSearchParams(window.location.search);

function getInitialTheme() {
  const qp = params.get('theme');
  if (qp === 'dia' || qp === 'noite') return qp;
  try {
    const saved = localStorage.getItem('bb-theme');
    if (saved === 'dia' || saved === 'noite') return saved;
  } catch {
    // Ignore storage unavailability
  }
  return 'noite';
}

function getInitialLang() {
  const qp = params.get('lang');
  if (qp === 'pt' || qp === 'en') return qp;
  try {
    const saved = localStorage.getItem('bb-lang');
    if (saved === 'pt' || saved === 'en') return saved;
  } catch {
    // Ignore storage unavailability
  }
  return 'pt';
}

const state = {
  theme: getInitialTheme(),
  lang: getInitialLang(),
  mode: 'docker', // 'docker' | 'rust' | 'mock'
};

const appEl = document.getElementById('install-app');
const paneEl = document.getElementById('install-pane');
const frameEl = document.getElementById('install-scroll-frame');
const railEl = document.getElementById('install-scroll-rail');
const thumbEl = document.getElementById('install-scroll-thumb');

const scrollbar = attachAutoHideScrollbar(paneEl, frameEl, railEl, thumbEl);

function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

async function copyTextWithFeedback(text, btn, copiedLabel, fallbackLabel) {
  const orig = btn.textContent;
  try {
    await navigator.clipboard.writeText(text);
    btn.textContent = copiedLabel;
  } catch {
    btn.textContent = fallbackLabel;
  }
  setTimeout(() => {
    if (btn.isConnected) btn.textContent = orig;
  }, 1600);
}

function syncBackLinks() {
  const links = launchLinks(params, state);
  document.getElementById('install-try-btn').href = links.demo;
  document.querySelectorAll('.js-back-site').forEach((link) => {
    link.setAttribute('href', links.home);
  });
}

function applyTheme(theme) {
  state.theme = theme === 'dia' ? 'dia' : 'noite';
  document.documentElement.setAttribute('data-theme', state.theme);
  try {
    localStorage.setItem('bb-theme', state.theme);
  } catch {
    // Ignore storage unavailability
  }
  document.querySelectorAll('.theme-btn').forEach((btn) => {
    const active = btn.dataset.theme === state.theme;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
  syncBackLinks();
}

function applyLang(lang) {
  state.lang = lang === 'en' ? 'en' : 'pt';
  const copy = I18N_DATA[state.lang];
  document.documentElement.setAttribute('lang', copy.htmlLang);
  document.title = copy.installPage.title;
  try {
    localStorage.setItem('bb-lang', state.lang);
  } catch {
    // Ignore storage unavailability
  }

  document.querySelectorAll('.lang-btn').forEach((btn) => {
    const active = btn.dataset.lang === state.lang;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', String(active));
  });

  const sloganEl = document.getElementById('install-brand-slogan');
  if (sloganEl) sloganEl.textContent = copy.slogan;

  const backEl = document.getElementById('install-back-link');
  if (backEl) backEl.textContent = copy.installPage.backLink;

  const tryEl = document.getElementById('install-try-btn');
  if (tryEl) tryEl.textContent = copy.topbar.tryDemo;

  const starEl = document.getElementById('install-star-label');
  if (starEl) starEl.textContent = copy.topbar.star;

  const diaBtn = document.querySelector('.theme-btn[data-theme="dia"]');
  const noiteBtn = document.querySelector('.theme-btn[data-theme="noite"]');
  if (diaBtn) {
    diaBtn.setAttribute('aria-label', copy.topbar.dayTitle);
    diaBtn.setAttribute('title', copy.topbar.dayTitle);
  }
  if (noiteBtn) {
    noiteBtn.setAttribute('aria-label', copy.topbar.nightTitle);
    noiteBtn.setAttribute('title', copy.topbar.nightTitle);
  }

  if (thumbEl) thumbEl.setAttribute('aria-label', copy.stage.scrollAria);

  syncBackLinks();
  renderInstallPage();
}

function renderInstallPage() {
  if (!appEl) return;
  const copy = I18N_DATA[state.lang];
  const ip = copy.installPage;
  const activeMode = ip.modes[state.mode] || ip.modes.docker;
  const links = launchLinks(params, state);

  appEl.innerHTML = `
    <section class="install-hero pixel-card">
      <div class="section-head">
        <span class="section-kicker">${escapeHtml(ip.eyebrow)}</span>
        <span class="sync-pill">http://127.0.0.1:4747/</span>
      </div>

      <h1 class="install-title">${ip.heroHeadline}</h1>
      <p class="install-subtitle">${ip.heroSubtitle}</p>

      <div class="install-badges-row">
        <div class="install-badge-group">
          <span class="install-badge-label">${escapeHtml(ip.worksWith)}</span>
          <span class="engine-tag engine-tag--codex">
            <canvas class="js-engine-anim pixel-art" data-engine="codex" width="24" height="24" style="width:16px;height:16px;"></canvas>
            Codex
          </span>
          <span class="engine-tag engine-tag--claude">
            <canvas class="js-engine-anim pixel-art" data-engine="claude" width="24" height="24" style="width:16px;height:16px;"></canvas>
            Claude Code
          </span>
          <span class="engine-tag engine-tag--antigravity">
            <canvas class="js-engine-anim pixel-art" data-engine="antigravity" width="24" height="24" style="width:16px;height:16px;"></canvas>
            Antigravity CLI
          </span>
        </div>

        <div class="install-badge-group">
          <span class="install-badge-label">${escapeHtml(ip.runsOn)}</span>
          <span class="sync-pill">Windows</span>
          <span class="sync-pill">macOS</span>
          <span class="sync-pill">Linux</span>
        </div>
      </div>
    </section>

    <section class="install-switcher-wrap" aria-label="Modo de instalação">
      <div class="pixel-tabs install-mode-tabs" role="tablist">
        ${Object.values(ip.modes).map((m) => `
          <button type="button" role="tab" aria-selected="${m.id === activeMode.id}" class="pixel-tab install-mode-tab ${m.id === activeMode.id ? 'is-active' : ''}" data-install-mode="${m.id}">
            ${escapeHtml(m.label)}
          </button>
        `).join('')}
      </div>

      <div class="install-prompt-card pixel-card">
        <div class="install-prompt-head">
          <div>
            <span class="section-kicker">${escapeHtml(ip.promptLabel)}</span>
            <span class="install-prompt-hint">${escapeHtml(ip.promptHint)}</span>
          </div>
          <span class="sync-pill">${escapeHtml(activeMode.badge)}</span>
        </div>

        <p class="install-mode-summary">${escapeHtml(activeMode.summary)}</p>

        <div class="cmd-box install-prompt-box">
          <pre id="install-prompt-pre">${escapeHtml(activeMode.prompt)}</pre>
          <button type="button" class="btn-ice install-copy-prompt-btn" id="btn-copy-guide-prompt">
            ${escapeHtml(ip.copyPromptBtn)}
          </button>
        </div>
      </div>
    </section>

    <section class="install-steps-section">
      <h2 class="install-section-heading">${escapeHtml(ip.stepsHeading)}</h2>
      <div class="install-steps-grid">
        ${activeMode.steps.map((step, idx) => `
          <article class="pixel-card install-step-card">
            <div class="install-step-num">${escapeHtml(step.num)}</div>
            <h3>${escapeHtml(step.title)}</h3>
            <p>${escapeHtml(step.desc)}</p>
            <div class="cmd-box install-step-cmd">
              <pre>${escapeHtml(step.cmd)}</pre>
              <button type="button" class="copy-btn js-copy-step" data-step-idx="${idx}">
                ${escapeHtml(ip.copyCmdBtn)}
              </button>
            </div>
          </article>
        `).join('')}
      </div>
    </section>

    <section class="install-integrations-section pixel-card">
      <h2 class="install-section-heading">${escapeHtml(ip.integrationsHeading)}</h2>
      <p class="install-integrations-sub">${escapeHtml(ip.integrationsSub)}</p>
      <div class="install-integrations-grid">
        ${ip.integrations.map((item, idx) => `
          <div class="install-int-card">
            <div class="install-int-head">
              <span class="engine-tag ${item.badgeClass}">
                <canvas class="js-engine-anim pixel-art" data-engine="${item.engine}" width="24" height="24" style="width:16px;height:16px;"></canvas>
                ${escapeHtml(item.name)}
              </span>
            </div>
            <p>${escapeHtml(item.desc)}</p>
            <div class="cmd-box">
              <pre>${escapeHtml(item.cmd)}</pre>
              <button type="button" class="copy-btn js-copy-int" data-int-idx="${idx}">
                ${escapeHtml(ip.copyCmdBtn)}
              </button>
            </div>
          </div>
        `).join('')}
      </div>
    </section>

    <footer class="page-footer install-footer">
      <div class="footer-brand">
        <img src="assets/brand/icon-32.png" alt="Símbolo 01 BitBuddies" width="28" height="28" class="pixel-art">
        <div>
          <strong>${escapeHtml(copy.footer.brandLine)}</strong>
          <small>${copy.footer.licenseLine}</small>
        </div>
      </div>

      <div class="install-footer-actions">
        <a href="${links.home}" class="btn-ghost js-back-site">${escapeHtml(ip.backLink)}</a>
        <a href="${links.demo}" target="_blank" rel="noreferrer" class="btn-ice">${escapeHtml(ip.openDemoBtn)}</a>
        <a href="https://github.com/johnnyzao/bitbuddies" target="_blank" rel="noreferrer" class="btn-ghost">${escapeHtml(ip.openGithubBtn)}</a>
      </div>
    </footer>
  `;

  mountPilot(appEl.querySelector('.install-subtitle'), links);
  appEl.querySelectorAll('[data-install-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.mode = btn.dataset.installMode;
      renderInstallPage();
    });
  });

  const promptBtn = document.getElementById('btn-copy-guide-prompt');
  promptBtn?.addEventListener('click', () => {
    copyTextWithFeedback(activeMode.prompt, promptBtn, copy.hero.copiedFeedback, copy.hero.copyFallback);
  });

  appEl.querySelectorAll('.js-copy-step').forEach((btn) => {
    const idx = Number(btn.dataset.stepIdx);
    const step = activeMode.steps[idx];
    if (step) {
      btn.addEventListener('click', () => {
        copyTextWithFeedback(step.cmd, btn, copy.hero.copiedFeedback, copy.hero.copyFallback);
      });
    }
  });

  appEl.querySelectorAll('.js-copy-int').forEach((btn) => {
    const idx = Number(btn.dataset.intIdx);
    const item = ip.integrations[idx];
    if (item) {
      btn.addEventListener('click', () => {
        copyTextWithFeedback(item.cmd, btn, copy.hero.copiedFeedback, copy.hero.copyFallback);
      });
    }
  });

  tickEngineBadges(performance.now());
  scrollbar.sync();
}

let lastAnimTick = -999;
function tickEngineBadges(now) {
  if (now - lastAnimTick >= 130) {
    lastAnimTick = now;
    document.querySelectorAll('.js-engine-anim').forEach((canvas) => {
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      drawAnimatedEngineEmblem(ctx, canvas.dataset.engine, now, 0, 0, 1);
    });
  }
  requestAnimationFrame(tickEngineBadges);
}

document.querySelectorAll('.theme-btn').forEach((btn) => {
  btn.addEventListener('click', () => applyTheme(btn.dataset.theme));
});

document.querySelectorAll('.lang-btn').forEach((btn) => {
  btn.addEventListener('click', () => applyLang(btn.dataset.lang));
});

applyTheme(state.theme);
applyLang(state.lang);
requestAnimationFrame(tickEngineBadges);
