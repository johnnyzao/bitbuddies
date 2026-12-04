import {
  CIRCUIT_H,
  CIRCUIT_W,
  ELEVATOR_X,
  FLOOR_BASE_Y,
  FLOOR_NAMES_I18N,
  I18N_DATA,
  INITIAL_AGENTS,
  REACTION_SPRITES,
  SECTION_STAGE_TARGETS,
  STATIONS,
  STATUS_META_I18N,
  USAGE_IMPACT_ART,
  WALK_MAX_X,
  WALK_MIN_X,
  WORLD_H,
  WORLD_W,
} from './data.js';
import {
  createVisitorAtlas,
  drawAgentCastPortrait,
  drawAnimatedEngineEmblem,
  drawPixelMatrix,
  mixColor,
  renderBuildingFrame,
  renderCircuitFrame,
  runCircuitPulse,
} from './pixel-art.js';
import { attachAutoHideScrollbar } from './scrollbar.js';

// ---------- Initial Theme & Language ----------

const urlParams = new URLSearchParams(window.location.search);

function resolveInitialTheme() {
  const qp = urlParams.get('theme');
  if (qp === 'dia' || qp === 'noite') return qp;
  try {
    const saved = localStorage.getItem('bb-theme');
    if (saved === 'dia' || saved === 'noite') return saved;
  } catch {
    // Ignore storage unavailability
  }
  return 'noite';
}

function resolveInitialLang() {
  const qp = urlParams.get('lang');
  if (qp === 'pt' || qp === 'en') return qp;
  try {
    const saved = localStorage.getItem('bb-lang');
    if (saved === 'pt' || saved === 'en') return saved;
  } catch {
    // Ignore storage unavailability
  }
  return 'pt';
}

const initialTheme = resolveInitialTheme();
const initialLang = resolveInitialLang();

// ---------- Application State ----------

const state = {
  mode: 'office', // 'office' | 'circuit'
  theme: initialTheme, // 'dia' | 'noite'
  lang: initialLang, // 'pt' | 'en'
  nightTarget: initialTheme === 'noite' ? 1 : 0,
  nightCurrent: initialTheme === 'noite' ? 1 : 0,
  overview: false,
  timeMs: 0,
  lastFrameTime: 0,
  lastInlineAnimMs: -999,
  shellSecondAccum: 0,

  // Camera (starts focused on Floor 4 Miradouro to match top of right page)
  camX: 235,
  camY: FLOOR_BASE_Y[4] - 46,
  camScale: 1.6,
  manualPanUntil: 0,

  // Selection, Hover & Sync
  selectedId: 'crisostomo',
  hoveredId: null,
  hoverElapsed: 0,
  hoveredHouseId: null,
  selectedHouseId: 'marta',
  nearStationId: null,
  nearHouseId: null,
  activeSectionId: 'sec-hero',
  lastScrollSyncedSection: 'sec-hero',
  suppressScrollSyncUntil: 0,
  isPulsing: false,
  pendingCircuitRequest: null,

  // Interactive page controls
  engineFilter: 'all', // 'all' | 'crisostomo' | 'urraca' | 'isilda'
  installTab: 'mock',
  planningSection: 'geral',
  planningZoom: 'fit', // 'fit' | '100'
  reviewMarked: false,
  focusedP4Room: null, // 'planning' | 'review' | null

  // Agents on Floor 3
  agents: structuredClone(INITIAL_AGENTS),

  // Visitor character (starts at Floor 4 Miradouro synced with sec-hero)
  visitor: {
    floor: 4,
    x: 162,
    dir: 'sul',
    moving: false,
    inElevator: false,
    targetX: null,
    queuedFloor: null,
    queuedX: null,
    circuitX: 108,
    circuitY: 194,
    circuitTargetX: null,
    circuitTargetY: null,
  },

  // Working Elevator
  elevator: {
    floor: 4,
    y: FLOOR_BASE_Y[4],
    doorOpen: 0,
    phase: 'idle',
    phaseMs: 0,
    targetFloor: 4,
  },
};

const assets = {
  castAtlas: null,
  visitorAtlas: createVisitorAtlas(),
  brandFrames: null,
  brandIcon: null,
};

function loadImg(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

// DOM References
const worldCanvas = document.getElementById('world-canvas');
const worldCtx = worldCanvas.getContext('2d');
const bufferCanvas = document.createElement('canvas');
const bufferCtx = bufferCanvas.getContext('2d');
const overlayEl = document.getElementById('world-overlay');
const stageEl = document.getElementById('stage');
const pagePaneEl = document.getElementById('page-pane');
const pageScrollFrameEl = document.getElementById('page-scroll-frame');
const pageScrollRailEl = document.getElementById('page-scroll-rail');
const pageScrollThumbEl = document.getElementById('page-scroll-thumb');
const stageStatusLabel = document.getElementById('stage-status-label');
const proximityBar = document.getElementById('proximity-bar');
const proximityText = document.getElementById('proximity-text');
const btnProximity = document.getElementById('btn-proximity-interact');
const btnMobileAct = document.getElementById('btn-mobile-interact');

const pageScrollbar = attachAutoHideScrollbar(pagePaneEl, pageScrollFrameEl, pageScrollRailEl, pageScrollThumbEl);

const p4RoomsHost = document.getElementById('p4-rooms-host');
const engineCardsHost = document.getElementById('engine-cards-host');
const centralHubHost = document.getElementById('central-hub-host');
const dayHost = document.getElementById('day-host');
const circuitHost = document.getElementById('circuit-host');
const arranqueHost = document.getElementById('arranque-host');
const faqHost = document.getElementById('faq-host');

const keysDown = new Set();

// Overlay caches
const agentOverlayMap = new Map();
const stationBadgeMap = new Map();
const circuitBadgeMap = new Map();

// ---------- Helpers ----------

function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function sectionForAgent(agentId) {
  return `agent-${agentId}`;
}

function buildReactionCanvas(iconKey) {
  const art = REACTION_SPRITES[iconKey];
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 16;
  if (!art) return c;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = false;
  drawPixelMatrix(g, art.frames[0], art.colors, 0, 0, 1);
  return c;
}

function buildImpactCanvas(theme) {
  const c = document.createElement('canvas');
  c.width = 17;
  c.height = 8;
  c.style.width = '34px';
  c.style.height = '16px';
  c.className = 'quota-impact-glyph';
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = false;
  drawPixelMatrix(g, USAGE_IMPACT_ART[theme], USAGE_IMPACT_ART.palette, 0, 0, 1);
  return c;
}

function copyStr() {
  return I18N_DATA[state.lang] || I18N_DATA.pt;
}

function getCircuitHouses() {
  return copyStr().circuit.houses;
}

function syncInstallLinks() {
  const q = `?theme=${encodeURIComponent(state.theme)}&lang=${encodeURIComponent(state.lang)}`;
  document.querySelectorAll('.js-install-link').forEach((link) => {
    link.setAttribute('href', `instalar.html${q}`);
  });
}

async function copyTextWithFeedback(text, btn) {
  const orig = btn.textContent;
  const heroStrings = copyStr().hero;
  try {
    await navigator.clipboard.writeText(text);
    btn.textContent = heroStrings.copiedFeedback;
  } catch {
    btn.textContent = heroStrings.copyFallback;
  }
  setTimeout(() => {
    if (btn.isConnected) btn.textContent = orig;
  }, 1600);
}

// ---------- Theme, Language, Overview & HUD Sync ----------

function setTheme(theme) {
  state.theme = theme === 'dia' ? 'dia' : 'noite';
  state.nightTarget = state.theme === 'noite' ? 1 : 0;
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
  document.querySelectorAll('.quota-impact-glyph').forEach((canvas) => {
    const g = canvas.getContext('2d');
    if (g) {
      g.clearRect(0, 0, canvas.width, canvas.height);
      drawPixelMatrix(g, USAGE_IMPACT_ART[state.theme], USAGE_IMPACT_ART.palette, 0, 0, 1);
    }
  });
  syncInstallLinks();
}

function applyStaticTranslations() {
  const c = copyStr();
  document.documentElement.setAttribute('lang', c.htmlLang);
  document.title = c.pageTitle;
  const metaDesc = document.querySelector('meta[name="description"]');
  if (metaDesc) metaDesc.setAttribute('content', c.pageDesc);

  const setText = (id, value) => {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
  };
  const setHtml = (id, value) => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = value;
  };

  setText('skip-link', c.skipLink);
  setText('brand-slogan', c.slogan);
  document.querySelectorAll('[data-nav]').forEach((link) => {
    const key = link.dataset.nav;
    if (c.nav[key]) link.textContent = c.nav[key];
  });

  setText('topbar-star-label', c.topbar.star);
  setText('topbar-try-btn', c.topbar.tryDemo);
  setText('topbar-install-btn', c.topbar.install);
  const diaBtn = document.querySelector('.theme-btn[data-theme="dia"]');
  const noiteBtn = document.querySelector('.theme-btn[data-theme="noite"]');
  if (diaBtn) {
    diaBtn.setAttribute('aria-label', c.topbar.dayTitle);
    diaBtn.setAttribute('title', c.topbar.dayTitle);
  }
  if (noiteBtn) {
    noiteBtn.setAttribute('aria-label', c.topbar.nightTitle);
    noiteBtn.setAttribute('title', c.topbar.nightTitle);
  }

  setText('stage-hint', c.stage.hint);
  setText('btn-overview', c.stage.overviewBtn);
  setText('proximity-action-label', c.stage.viewSection);
  setText('btn-mobile-interact', c.stage.viewSection);
  if (pageScrollThumbEl) pageScrollThumbEl.setAttribute('aria-label', c.stage.scrollAria);

  // Hero
  setText('hero-kicker', c.hero.kicker);
  setText('hero-sync-pill', c.hero.syncPill);
  setText('hero-status-text', c.hero.statusPill);
  setText('hero-title-prefix', c.hero.titlePrefix);
  setText('hero-title-and', c.hero.titleAnd);
  setText('hero-title-verb', c.hero.titleVerb);
  setText('hero-title-word', c.hero.titleWord);
  setText('hero-title-end', c.hero.titleEnd);
  setHtml('hero-lead', `<strong>${escapeHtml(c.hero.leadStrong)}</strong> ${escapeHtml(c.hero.leadRest)}`);
  setText('hero-install-cta', c.hero.installCta);
  setText('hero-github-label', c.hero.githubCta);
  setText('hero-prompt-preview', c.hero.promptPreview);
  setText('btn-copy-hero-prompt', c.hero.promptBtn);
  setText('hero-meta-a', c.hero.metaLineA);
  setText('hero-meta-b', c.hero.metaLineB);
  setText('hero-meta-c', c.hero.metaLineC);

  // P4 & Section Headers
  setText('p4-kicker', c.p4.kicker);
  setText('p4-sync-pill', c.p4.syncPill);
  setText('p4-title', c.p4.title);
  setHtml('p4-copy', c.p4.copy);

  setText('engines-kicker', c.engines.kicker);
  setText('engines-title', c.engines.title);
  setText('engines-copy', c.engines.copy);
  setText('spotlight-title', c.engines.spotlightTitle);
  setHtml('spotlight-copy', c.engines.spotlightCopy);
  const tabMap = {
    all: c.engines.tabAll,
    crisostomo: c.engines.tabCris,
    urraca: c.engines.tabUrraca,
    isilda: c.engines.tabIsilda,
  };
  document.querySelectorAll('#engine-filter-tabs [data-engine-filter]').forEach((tab) => {
    const k = tab.dataset.engineFilter;
    if (tabMap[k]) tab.textContent = tabMap[k];
  });

  setText('central-kicker', c.central.kicker);
  setText('central-title', c.central.title);
  setHtml('central-copy', c.central.copy);

  setText('day-kicker', c.day.kicker);
  setText('day-sync-pill', c.day.syncPill);
  setText('day-title', c.day.title);
  setHtml('day-copy', c.day.copy);

  setText('circuit-kicker', c.circuit.kicker);
  setText('circuit-title', c.circuit.title);
  setText('circuit-copy', c.circuit.copy);

  setText('start-kicker', c.start.kicker);
  setText('start-sync-pill', c.start.syncPill);
  setText('start-title', c.start.title);
  setHtml('start-copy', c.start.copy);

  setText('faq-kicker', c.faq.kicker);
  setText('faq-title', c.faq.title);

  // Footer
  setText('footer-brand-line', c.footer.brandLine);
  setHtml('footer-license-line', c.footer.licenseLine);
  setHtml('footer-inspiration', c.footer.inspiration);
  setText('footer-cycles', c.footer.cycles);
  setText('footer-palette', c.footer.palette);
}

function setLanguage(lang) {
  state.lang = lang === 'en' ? 'en' : 'pt';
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

  const c = copyStr();
  const prevLang = state.lang === 'en' ? 'pt' : 'en';
  const prevEng = I18N_DATA[prevLang].engines;
  const nextEng = c.engines;
  const activityKeys = [
    'approvedActivity',
    'deniedActivity',
    'waitReplyActivity',
    'waitChoiceActivity',
    'shellActivity',
    'shellDoneActivity',
  ];
  const calloutPairs = [
    ['Executar npm test?', 'Run npm test?'],
    ['Vitest ou Node test?', 'Vitest or Node test?'],
  ];
  for (const ag of state.agents) {
    const pDef = prevEng.agentDefaults[ag.id];
    const nDef = nextEng.agentDefaults[ag.id];
    if (pDef && nDef) {
      if (ag.activity === pDef.activity) ag.activity = nDef.activity;
      if (pDef.calloutText && ag.calloutText === pDef.calloutText) ag.calloutText = nDef.calloutText;
    }
    for (const k of activityKeys) {
      if (ag.activity === prevEng[k]) ag.activity = nextEng[k];
    }
    for (const [ptTxt, enTxt] of calloutPairs) {
      if (state.lang === 'en' && ag.calloutText === ptTxt) ag.calloutText = enTxt;
      if (state.lang === 'pt' && ag.calloutText === enTxt) ag.calloutText = ptTxt;
    }
  }

  for (const [id, badge] of stationBadgeMap) {
    if (c.stage.stations[id]) badge.textContent = c.stage.stations[id];
  }

  applyStaticTranslations();
  renderP4Rooms();
  renderEngineCards();
  renderCentralHub();
  renderDaySection();
  renderCircuitSection();
  renderArranque();
  renderFaq();
  updateFloorHud();
  syncInstallLinks();
  pageScrollbar.sync();
}

function updateFloorHud() {
  const c = copyStr();
  const floorNames = FLOOR_NAMES_I18N[state.lang] || FLOOR_NAMES_I18N.pt;
  if (stageStatusLabel) {
    if (state.mode === 'circuit') {
      stageStatusLabel.textContent = c.stage.circuitStatus;
    } else if (state.overview) {
      stageStatusLabel.textContent = c.stage.overviewStatus;
    } else {
      stageStatusLabel.textContent = floorNames[state.visitor.floor] || 'BitBuddies';
    }
  }
  const circuitBadge = document.getElementById('circuit-stage-badge');
  if (circuitBadge) {
    circuitBadge.textContent = state.mode === 'circuit'
      ? c.stage.circuitStageBadgeIn
      : c.stage.circuitStageBadgeOut;
  }
}

function setOverview(on) {
  if (on && state.mode === 'circuit') {
    switchDioramaMode('out', () => setOverview(true));
    return;
  }
  state.overview = on;
  overlayEl.dataset.overview = String(on);
  const btn = document.getElementById('btn-overview');
  if (btn) btn.setAttribute('aria-pressed', String(on));
  updateFloorHud();
}

// ---------- Left <-> Right Synchronization ----------

function scrollToRightTarget(targetId) {
  const el = document.getElementById(targetId);
  if (!el) return;
  const parentSec = el.closest('.page-section') || el;
  state.suppressScrollSyncUntil = performance.now() + 900;
  if (parentSec.id) {
    state.activeSectionId = parentSec.id;
    state.lastScrollSyncedSection = parentSec.id;
    markActiveSection(parentSec.id);
  }
  el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  el.classList.remove('is-synced-flash');
  void el.offsetWidth;
  el.classList.add('is-synced-flash');
  setTimeout(() => el.classList.remove('is-synced-flash'), 800);
}

function markActiveSection(sectionId) {
  document.querySelectorAll('.page-section').forEach((sec) => {
    sec.classList.toggle('is-active-section', sec.id === sectionId);
  });
  document.querySelectorAll('.site-nav .nav-link').forEach((link) => {
    link.classList.toggle('is-active', link.dataset.jump === sectionId);
  });
}

function switchDioramaMode(forcedDir = null, afterCallback = null) {
  const targetDir = forcedDir || (state.mode === 'office' ? 'in' : 'out');
  const desiredMode = targetDir === 'in' ? 'circuit' : 'office';

  if (state.isPulsing) {
    state.pendingCircuitRequest = { dir: targetDir, after: afterCallback };
    return;
  }
  if (state.mode === desiredMode) {
    if (afterCallback) afterCallback();
    return;
  }

  state.isPulsing = true;
  runCircuitPulse(targetDir, () => {
    if (targetDir === 'in') {
      state.mode = 'circuit';
      setOverview(false);
      state.visitor.circuitX = 108;
      state.visitor.circuitY = 194;
      state.camX = 260;
      state.camY = 162;
    } else {
      state.mode = 'office';
      state.visitor.floor = 1;
      state.visitor.x = 344;
      state.elevator.floor = 1;
      state.elevator.y = FLOOR_BASE_Y[1];
      state.camX = 235;
      state.camY = FLOOR_BASE_Y[1] - 46;
    }
    updateFloorHud();
    updateCircuitStageUI();
    if (afterCallback) afterCallback();
  }, stageEl).then(() => {
    state.isPulsing = false;
    const queued = state.pendingCircuitRequest;
    state.pendingCircuitRequest = null;
    if (queued) {
      const queuedMode = queued.dir === 'in' ? 'circuit' : 'office';
      if (state.mode !== queuedMode) {
        switchDioramaMode(queued.dir, queued.after);
      } else if (queued.after) {
        queued.after();
      }
    }
  });
}

function syncStageToTarget(target, customX = null) {
  if (!target) return;
  if (target.mode === 'circuit') {
    if (state.mode !== 'circuit') {
      switchDioramaMode('in');
    }
    return;
  }

  const applyOfficeTarget = () => {
    if (target.overview) {
      if (state.visitor.floor !== target.floor) {
        goToFloorAndPoint(target.floor, customX ?? target.x);
      }
      setOverview(true);
    } else {
      goToFloorAndPoint(target.floor, customX ?? target.x);
    }
  };

  if (state.mode === 'circuit') {
    switchDioramaMode('out', applyOfficeTarget);
  } else {
    applyOfficeTarget();
  }
}

function handleRightPaneScroll() {
  if (performance.now() < state.suppressScrollSyncUntil) return;
  const paneRect = pagePaneEl.getBoundingClientRect();
  const focalY = paneRect.top + paneRect.height * 0.34;
  const sections = [...pagePaneEl.querySelectorAll('.page-section')];
  if (!sections.length) return;

  let activeSec = sections[0];
  const atBottom = pagePaneEl.scrollTop + pagePaneEl.clientHeight >= pagePaneEl.scrollHeight - 28;
  if (atBottom) {
    activeSec = sections[sections.length - 1];
  } else {
    for (const sec of sections) {
      const r = sec.getBoundingClientRect();
      if (r.top <= focalY && r.bottom >= focalY) {
        activeSec = sec;
        break;
      }
      if (r.top <= focalY) activeSec = sec;
    }
  }

  const secId = activeSec.id;
  if (state.activeSectionId !== secId) {
    state.activeSectionId = secId;
    markActiveSection(secId);
  }

  const sectionChanged = secId !== state.lastScrollSyncedSection;
  if (sectionChanged) {
    state.lastScrollSyncedSection = secId;
    const target = SECTION_STAGE_TARGETS[secId];
    if (target && secId !== 'sec-engines') {
      syncStageToTarget(target);
    } else if (target && secId === 'sec-engines' && state.mode === 'circuit') {
      switchDioramaMode('out', () => goToFloorAndPoint(3, 244));
    }
  }

  // Sub-sync inside Floor 3 (walking visitor between Crisóstomo / Urraca / Isilda cards)
  if (secId === 'sec-engines' && state.mode === 'office') {
    const cards = [...document.querySelectorAll('[data-agent-card]')];
    let matchedCard = false;
    for (const card of cards) {
      const cr = card.getBoundingClientRect();
      if (cr.top <= focalY + 30 && cr.bottom >= focalY - 30) {
        const agId = card.dataset.agentCard;
        const ag = state.agents.find((a) => a.id === agId);
        if (ag) {
          matchedCard = true;
          if (state.selectedId !== agId || state.visitor.floor !== 3 || state.overview) {
            state.selectedId = agId;
            goToFloorAndPoint(3, ag.x - 20);
            highlightAgentSelectionInDom();
          }
        }
        break;
      }
    }
    if (!matchedCard && sectionChanged) {
      goToFloorAndPoint(3, 244);
    }
  }
}

let scrollSyncRaf = 0;
pagePaneEl.addEventListener('scroll', () => {
  if (scrollSyncRaf) return;
  scrollSyncRaf = requestAnimationFrame(() => {
    scrollSyncRaf = 0;
    handleRightPaneScroll();
  });
}, { passive: true });

// ---------- Navigation & Elevator State Machine ----------

function clampWalkX(x) {
  return Math.max(WALK_MIN_X, Math.min(WALK_MAX_X, x));
}

function goToFloorAndPoint(targetFloor, targetX) {
  const v = state.visitor;
  setOverview(false);
  state.manualPanUntil = 0;

  if (v.floor === targetFloor && !v.inElevator) {
    v.targetX = clampWalkX(targetX);
    v.queuedFloor = null;
    v.queuedX = null;
    updateFloorHud();
    return;
  }

  v.queuedFloor = targetFloor;
  v.queuedX = clampWalkX(targetX);
  if (!v.inElevator) {
    v.targetX = ELEVATOR_X;
  } else {
    state.elevator.targetFloor = targetFloor;
  }
}

function stepVisitorAndElevator(dtMs) {
  const v = state.visitor;
  const el = state.elevator;

  if (state.mode === 'circuit') {
    const speed = 0.088 * dtMs;
    let dx = 0;
    if (keysDown.has('ArrowLeft') || keysDown.has('KeyA') || keysDown.has('dpad-left')) dx -= 1;
    if (keysDown.has('ArrowRight') || keysDown.has('KeyD') || keysDown.has('dpad-right')) dx += 1;
    let dy = 0;
    if (keysDown.has('ArrowUp') || keysDown.has('KeyW') || keysDown.has('dpad-up')) dy -= 1;
    if (keysDown.has('ArrowDown') || keysDown.has('KeyS') || keysDown.has('dpad-down')) dy += 1;

    if (dx !== 0 || dy !== 0) {
      v.circuitTargetX = null;
      v.circuitTargetY = null;
      v.circuitX = Math.max(18, Math.min(502, v.circuitX + dx * speed));
      v.circuitY = Math.max(176, Math.min(214, v.circuitY + dy * speed * 0.65));
      v.dir = Math.abs(dx) >= Math.abs(dy) ? (dx < 0 ? 'oeste' : 'este') : (dy < 0 ? 'norte' : 'sul');
      v.moving = true;
    } else if (v.circuitTargetX !== null) {
      const tx = v.circuitTargetX - v.circuitX;
      const ty = (v.circuitTargetY ?? v.circuitY) - v.circuitY;
      const dist = Math.hypot(tx, ty);
      if (dist < 2) {
        v.circuitX = v.circuitTargetX;
        v.circuitY = v.circuitTargetY ?? v.circuitY;
        v.circuitTargetX = null;
        v.circuitTargetY = null;
        v.moving = false;
        v.dir = 'sul';
      } else {
        v.circuitX += (tx / dist) * speed;
        v.circuitY += (ty / dist) * speed * 0.7;
        v.dir = Math.abs(tx) >= Math.abs(ty) ? (tx < 0 ? 'oeste' : 'este') : (ty < 0 ? 'norte' : 'sul');
        v.moving = true;
      }
    } else {
      v.moving = false;
    }

    let near = null;
    let minD = 34;
    for (const h of getCircuitHouses()) {
      const d = Math.abs(v.circuitX - h.x);
      if (d < minD) { minD = d; near = h.id; }
    }
    state.nearHouseId = near;
    return;
  }

  // Office horizontal movement
  const speed = 0.098 * dtMs;
  let kdx = 0;
  if (keysDown.has('ArrowLeft') || keysDown.has('KeyA') || keysDown.has('dpad-left')) kdx -= 1;
  if (keysDown.has('ArrowRight') || keysDown.has('KeyD') || keysDown.has('dpad-right')) kdx += 1;

  if (kdx !== 0 && !v.inElevator) {
    state.manualPanUntil = 0;
    v.queuedFloor = null;
    v.targetX = null;
    v.x = clampWalkX(v.x + kdx * speed);
    v.dir = kdx < 0 ? 'oeste' : 'este';
    v.moving = true;
  } else if (!v.inElevator && v.targetX !== null) {
    const diff = v.targetX - v.x;
    if (Math.abs(diff) <= speed + 0.5) {
      v.x = v.targetX;
      v.targetX = null;
      v.moving = false;
      v.dir = 'sul';
      if (v.queuedFloor !== null && v.queuedFloor !== v.floor) {
        el.targetFloor = v.floor;
        el.phase = Math.abs(el.y - FLOOR_BASE_Y[v.floor]) < 2 ? 'opening' : 'summon';
        el.phaseMs = 0;
      }
    } else {
      v.x += Math.sign(diff) * speed;
      v.dir = diff < 0 ? 'oeste' : 'este';
      v.moving = true;
    }
  } else {
    v.moving = false;
  }

  // Elevator State Machine
  if (el.phase === 'summon') {
    const destY = FLOOR_BASE_Y[v.floor];
    const dy = destY - el.y;
    const step = 0.25 * dtMs;
    if (Math.abs(dy) <= step) {
      el.y = destY;
      el.floor = v.floor;
      el.phase = 'opening';
      el.phaseMs = 0;
    } else {
      el.y += Math.sign(dy) * step;
    }
  } else if (el.phase === 'opening') {
    el.phaseMs += dtMs;
    el.doorOpen = Math.min(1, el.phaseMs / 180);
    if (el.doorOpen >= 1) {
      el.phase = 'boarding';
      el.phaseMs = 0;
      v.inElevator = true;
      v.x = ELEVATOR_X;
      v.dir = 'sul';
    }
  } else if (el.phase === 'boarding') {
    el.phaseMs += dtMs;
    if (el.phaseMs >= 90) {
      el.phase = 'closing';
      el.phaseMs = 0;
    }
  } else if (el.phase === 'closing') {
    el.phaseMs += dtMs;
    el.doorOpen = Math.max(0, 1 - el.phaseMs / 160);
    if (el.doorOpen <= 0) {
      el.targetFloor = v.queuedFloor ?? v.floor;
      el.phase = 'moving';
      el.phaseMs = 0;
    }
  } else if (el.phase === 'moving') {
    const destY = FLOOR_BASE_Y[el.targetFloor];
    const dy = destY - el.y;
    const step = 0.28 * dtMs;
    if (Math.abs(dy) <= step) {
      el.y = destY;
      el.floor = el.targetFloor;
      v.floor = el.targetFloor;
      updateFloorHud();
      el.phase = 'exiting';
      el.phaseMs = 0;
    } else {
      el.y += Math.sign(dy) * step;
      for (const fl of [1, 2, 3, 4]) {
        if (Math.abs(el.y - FLOOR_BASE_Y[fl]) < 45) el.floor = fl;
      }
    }
  } else if (el.phase === 'exiting') {
    el.phaseMs += dtMs;
    el.doorOpen = Math.min(1, el.phaseMs / 180);
    if (el.doorOpen >= 1 && v.inElevator) {
      v.inElevator = false;
      v.x = WALK_MIN_X + 6;
      v.dir = 'este';
      v.targetX = v.queuedX ?? WALK_MIN_X + 36;
      v.queuedFloor = null;
      v.queuedX = null;
    }
    if (el.phaseMs >= 380) {
      el.doorOpen = 0;
      el.phase = 'idle';
    }
  }

  // Gentle ambient idle motion for Urraca when working
  const urraca = state.agents.find((a) => a.id === 'urraca');
  if (urraca && urraca.status === 'working') {
    const phase = (state.timeMs % 9000) / 9000;
    if (phase > 0.72 && phase < 0.86) {
      urraca.walking = true;
      urraca.dir = 'oeste';
      urraca.x = 244 - ((phase - 0.72) / 0.14) * 18;
    } else if (phase >= 0.86 && phase < 0.99) {
      urraca.walking = true;
      urraca.dir = 'este';
      urraca.x = 226 + ((phase - 0.86) / 0.13) * 18;
    } else {
      urraca.walking = false;
      urraca.x = 244;
      urraca.dir = 'este';
    }
  }

  // Nearest station check
  let near = null;
  let minD = 38;
  for (const st of STATIONS) {
    if (st.floor !== v.floor || v.inElevator) continue;
    const d = Math.abs(v.x - st.x);
    if (d < minD) { minD = d; near = st.id; }
  }
  state.nearStationId = near;
}

// ---------- Camera & Projection ----------

function getStageMetrics() {
  const rect = stageEl.getBoundingClientRect();
  const sw = Math.max(260, Math.round(rect.width));
  const sh = Math.max(180, Math.round(rect.height));
  return { sw, sh };
}

function updateCamera(dtMs) {
  const { sw, sh } = getStageMetrics();
  const isCircuit = state.mode === 'circuit';
  const ww = isCircuit ? CIRCUIT_W : WORLD_W;
  const wh = isCircuit ? CIRCUIT_H : WORLD_H;

  let targetScale;
  let targetX = 235;
  let targetY = 277;

  if (state.overview && !isCircuit) {
    targetScale = Math.max(0.42, Math.min(sw / 450, sh / 552) * 0.94);
    targetX = 235;
    targetY = 277;
  } else if (isCircuit) {
    targetScale = sw < 460
      ? Math.max(1.2, Math.min(1.9, sw / 270))
      : Math.max(1.2, Math.min(2.3, sw / 440));
    targetX = sw < 460 ? state.visitor.circuitX : 260;
    targetY = 162;
  } else {
    targetScale = sw < 460
      ? Math.max(1.2, Math.min(1.9, sw / 290))
      : Math.max(1.45, Math.min(2.35, sw / 385));
    const v = state.visitor;
    const focusY = v.inElevator ? state.elevator.y - 44 : FLOOR_BASE_Y[v.floor] - 46;
    targetX = sw < 460 ? v.x : 235;
    targetY = state.timeMs < state.manualPanUntil ? state.camY : focusY;
  }

  const lerp = Math.min(1, dtMs / 160);
  state.camScale += (targetScale - state.camScale) * lerp;
  state.camX += (targetX - state.camX) * lerp;
  if (state.overview || state.timeMs >= state.manualPanUntil) {
    state.camY += (targetY - state.camY) * lerp;
  }

  if (Math.abs(targetScale - state.camScale) < 0.0005) state.camScale = targetScale;
  if (Math.abs(targetX - state.camX) < 0.05) state.camX = targetX;
  if ((state.overview || state.timeMs >= state.manualPanUntil) && Math.abs(targetY - state.camY) < 0.05) {
    state.camY = targetY;
  }

  if (!state.overview && !isCircuit) {
    const halfVisH = sh / (2 * state.camScale);
    const minY = Math.min(277, halfVisH - 12);
    const maxY = Math.max(277, wh - halfVisH + 12);
    state.camY = Math.max(minY, Math.min(maxY, state.camY));

    const halfVisW = sw / (2 * state.camScale);
    if (halfVisW * 2 < ww) {
      state.camX = Math.max(halfVisW - 16, Math.min(ww - halfVisW + 16, state.camX));
    } else {
      state.camX = 235;
    }
  }
}

function worldToScreen(wx, wy) {
  const { sw, sh } = getStageMetrics();
  const sx = (wx - state.camX) * state.camScale + sw / 2;
  const sy = (wy - state.camY) * state.camScale + sh / 2;
  return { x: Math.round(sx), y: Math.round(sy) };
}

function screenToWorld(sx, sy) {
  const { sw, sh } = getStageMetrics();
  const wx = (sx - sw / 2) / state.camScale + state.camX;
  const wy = (sy - sh / 2) / state.camScale + state.camY;
  return { x: wx, y: wy };
}

// ---------- Diorama Overlay Synchronization ----------

function syncOverlays() {
  const isCircuit = state.mode === 'circuit';

  for (const [, els] of agentOverlayMap) {
    els.foot.hidden = isCircuit;
    if (els.callout) els.callout.hidden = isCircuit;
  }
  for (const [, el] of stationBadgeMap) {
    el.hidden = isCircuit;
  }
  for (const [, el] of circuitBadgeMap) {
    el.hidden = !isCircuit;
  }

  if (isCircuit) {
    const c = copyStr();
    const houses = getCircuitHouses();
    for (const house of houses) {
      let badge = circuitBadgeMap.get(house.id);
      if (!badge) {
        badge = document.createElement('button');
        badge.type = 'button';
        badge.className = 'station-badge';
        badge.addEventListener('click', () => handleCircuitHouseSelect(house.id, true));
        overlayEl.append(badge);
        circuitBadgeMap.set(house.id, badge);
      }
      const pos = worldToScreen(house.x, 86);
      badge.style.left = `${pos.x}px`;
      badge.style.top = `${pos.y}px`;
      const kindLabel = house.kind === 'own'
        ? c.stage.circuitOwn
        : house.kind === 'offline'
          ? c.stage.circuitOffline
          : c.stage.circuitVisit;
      badge.textContent = `${house.handle} · ${kindLabel}`;
      badge.classList.toggle('is-near', state.nearHouseId === house.id || state.selectedHouseId === house.id);
    }

    if (state.nearHouseId) {
      const h = houses.find((item) => item.id === state.nearHouseId);
      if (h) {
        proximityBar.hidden = false;
        proximityText.textContent = `${h.handle} (${h.status})`;
        btnProximity.onclick = () => handleCircuitHouseSelect(h.id, true);
        btnMobileAct.hidden = false;
        btnMobileAct.onclick = () => handleCircuitHouseSelect(h.id, true);
        return;
      }
    }
    proximityBar.hidden = true;
    btnMobileAct.hidden = true;
    return;
  }

  for (const ag of state.agents) {
    let els = agentOverlayMap.get(ag.id);
    if (!els) {
      const foot = document.createElement('button');
      foot.type = 'button';
      foot.className = 'agent-foot-tag';
      foot.addEventListener('click', () => focusAgentFromStage(ag.id));
      foot.addEventListener('mouseenter', () => { state.hoveredId = ag.id; state.hoverElapsed = 0; });
      foot.addEventListener('mouseleave', () => { if (state.hoveredId === ag.id) state.hoveredId = null; });
      overlayEl.append(foot);
      els = { foot, callout: null, lastSig: null };
      agentOverlayMap.set(ag.id, els);
    }

    const fy = FLOOR_BASE_Y[ag.floor];
    const footPos = worldToScreen(ag.x, fy + 6);
    const isSel = state.selectedId === ag.id;
    const isHov = state.hoveredId === ag.id && !isSel;
    els.foot.style.left = `${footPos.x}px`;
    els.foot.style.top = `${footPos.y}px`;
    els.foot.classList.toggle('is-selected', isSel);
    els.foot.classList.toggle('is-hovered', isHov);

    const bitMark = isSel ? '<span class="foot-bit">01</span>' : isHov ? '<span class="foot-bit">0</span>' : '';
    const html = `${bitMark}<span class="status-pip" data-status="${ag.status}"></span><span>${escapeHtml(ag.name)} · ${escapeHtml(ag.engine)}</span>`;
    if (els.foot.dataset.sig !== `${ag.status}-${isSel}-${isHov}`) {
      els.foot.innerHTML = html;
      els.foot.dataset.sig = `${ag.status}-${isSel}-${isHov}`;
    }

    const hasCallout = Boolean(ag.calloutIcon && (ag.status === 'waiting' || ag.status === 'shell'));
    const showBubble = ag.status === 'waiting' && !state.overview;
    const sig = `${ag.calloutIcon}|${showBubble ? ag.calloutText : ''}`;
    if (hasCallout) {
      if (!els.callout || els.lastSig !== sig) {
        if (els.callout) els.callout.remove();
        const wrap = document.createElement('div');
        wrap.className = 'callout-anchor';

        if (showBubble) {
          const bubble = document.createElement('button');
          bubble.type = 'button';
          bubble.className = 'callout-bubble-btn';
          bubble.textContent = ag.calloutText;
          bubble.addEventListener('click', () => focusAgentFromStage(ag.id));
          wrap.append(bubble);
        }

        const iconBtn = document.createElement('button');
        iconBtn.type = 'button';
        iconBtn.className = 'callout-icon-btn';
        iconBtn.setAttribute('aria-label', `${ag.name}: ${ag.calloutText}`);
        iconBtn.append(buildReactionCanvas(ag.calloutIcon));
        iconBtn.addEventListener('click', () => focusAgentFromStage(ag.id));

        wrap.append(iconBtn);
        overlayEl.append(wrap);
        els.callout = wrap;
        els.lastSig = sig;
      }
      const headPos = worldToScreen(ag.x, fy - 33);
      els.callout.style.left = `${headPos.x}px`;
      els.callout.style.top = `${headPos.y}px`;
      els.callout.hidden = false;
    } else if (els.callout) {
      els.callout.remove();
      els.callout = null;
      els.lastSig = null;
    }
  }

  const stMap = copyStr().stage.stations;
  for (const st of STATIONS) {
    if (st.agentId) continue;
    let badge = stationBadgeMap.get(st.id);
    if (!badge) {
      badge = document.createElement('button');
      badge.type = 'button';
      badge.className = 'station-badge';
      badge.textContent = stMap[st.id] || st.label;
      badge.addEventListener('click', () => handleStationClickFromStage(st.id));
      overlayEl.append(badge);
      stationBadgeMap.set(st.id, badge);
    }
    const floorInFocus = !state.overview && Math.abs(FLOOR_BASE_Y[st.floor] - 46 - state.camY) < 96;
    badge.hidden = !floorInFocus;
    if (floorInFocus) {
      const pos = worldToScreen(st.x, FLOOR_BASE_Y[st.floor] + st.yOffset - 26);
      badge.style.left = `${pos.x}px`;
      badge.style.top = `${pos.y}px`;
      badge.classList.toggle('is-near', state.nearStationId === st.id);
    }
  }

  if (state.nearStationId) {
    const st = STATIONS.find((s) => s.id === state.nearStationId);
    if (st) {
      proximityBar.hidden = false;
      proximityText.textContent = stMap[st.id] || st.label;
      btnProximity.onclick = () => handleStationClickFromStage(st.id);
      btnMobileAct.hidden = false;
      btnMobileAct.onclick = () => handleStationClickFromStage(st.id);
      return;
    }
  }
  proximityBar.hidden = true;
  btnMobileAct.hidden = true;
}

// ---------- Left -> Right Actions ----------

function highlightAgentSelectionInDom() {
  document.querySelectorAll('[data-agent-card]').forEach((card) => {
    card.classList.toggle('is-selected-agent', card.dataset.agentCard === state.selectedId);
  });
}

function focusAgentFromStage(agentId) {
  const ag = state.agents.find((a) => a.id === agentId);
  if (!ag) return;
  state.selectedId = ag.id;
  if (state.engineFilter !== 'all' && state.engineFilter !== ag.id) {
    state.engineFilter = 'all';
    updateEngineFilterTabs();
    renderEngineCards();
  } else {
    highlightAgentSelectionInDom();
  }
  goToFloorAndPoint(ag.floor, ag.x - 20);
  scrollToRightTarget(sectionForAgent(ag.id));
}

function handleStationClickFromStage(stationId) {
  const st = STATIONS.find((s) => s.id === stationId);
  if (!st) return;
  if (st.isCircuitPortal) {
    switchDioramaMode('in');
    scrollToRightTarget('sec-circuit');
    return;
  }
  if (st.roomFocus) {
    state.focusedP4Room = st.roomFocus;
    renderP4Rooms();
  }
  goToFloorAndPoint(st.floor, st.x);
  if (st.sectionId) {
    scrollToRightTarget(st.sectionId);
  }
}

function handleCircuitHouseSelect(houseId, fromStage = false) {
  const house = getCircuitHouses().find((h) => h.id === houseId);
  if (!house) return;
  state.selectedHouseId = house.id;
  if (state.mode === 'circuit') {
    state.visitor.circuitTargetX = house.x;
    state.visitor.circuitTargetY = 194;
  }
  renderCircuitSection();
  if (fromStage) {
    scrollToRightTarget('sec-circuit');
  }
}

// ---------- Inline Animated Pixel Canvases (Right Page) ----------

function tickInlinePixelCanvases(timeMs) {
  if (timeMs - state.lastInlineAnimMs < 110) return;
  state.lastInlineAnimMs = timeMs;

  document.querySelectorAll('.js-agent-portrait').forEach((canvas) => {
    const castIndex = Number(canvas.dataset.cast);
    const agId = canvas.dataset.agent;
    const ag = state.agents.find((a) => a.id === agId);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (assets.castAtlas) {
      let frameCol = 0;
      if (ag?.status === 'working') {
        frameCol = 2 + (Math.floor(timeMs / 130) % 8);
      } else {
        frameCol = Math.floor(timeMs / 650) % 7 === 0 ? 1 : 0;
      }
      drawAgentCastPortrait(ctx, assets.castAtlas, castIndex, 0, -2, 2, frameCol, 0);
    }
  });

  document.querySelectorAll('.js-engine-anim').forEach((canvas) => {
    const engineId = canvas.dataset.engine;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawAnimatedEngineEmblem(ctx, engineId, timeMs, 0, 0, 1);
  });

  document.querySelectorAll('.js-reaction-anim').forEach((canvas) => {
    const key = canvas.dataset.reaction;
    const art = REACTION_SPRITES[key];
    const ctx = canvas.getContext('2d');
    if (!ctx || !art) return;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawPixelMatrix(ctx, art.frames[0], art.colors, 0, 0, 1);
  });
}

// ---------- Quota Animation Helper ----------

function animateMeterGroup(configs) {
  const started = performance.now();
  const travelMs = 555;
  const impactMs = 620;

  function step(now) {
    const elapsed = now - started;
    let active = false;
    for (const m of configs) {
      const host = document.getElementById(m.id);
      if (!host) continue;
      const progress = Math.max(0, Math.min(1, (elapsed - m.delay) / travelMs));
      const amount = m.pct * progress * (2 - progress);
      const age = elapsed - m.delay - travelMs;
      const impact = age >= 0 && age < impactMs;
      if (elapsed < m.delay + travelMs + impactMs) active = true;

      const valEl = host.querySelector('.quota-val');
      if (valEl) valEl.textContent = `${Math.round(amount)}${copyStr().engines.usedSuffix}`;

      const rebound = age < 0 ? 1 : age < 75 ? 1 - 0.35 * (1 - age / 75) : age < 140 ? 1 + 0.25 * Math.sin(Math.PI * (age - 75) / 65) : 1;
      const cells = host.querySelectorAll('.quota-cell');
      const endIdx = Math.max(0, Math.ceil(m.pct / 10) - 1);

      cells.forEach((cell, i) => {
        const fillEl = cell.querySelector('.quota-fill');
        const flashEl = cell.querySelector('.quota-flash');
        const frac = Math.max(0, Math.min(1, (amount - i * 10) / 10));
        fillEl.style.setProperty('--fill', String(frac));
        fillEl.style.setProperty('--rebound', String(rebound));
        const flashVal = frac > 0 && age >= 0 && age < 140 ? (1 - age / 140) * 0.7 : 0;
        flashEl.style.setProperty('--flash', String(flashVal));
      });

      const glyph = host.querySelector('.quota-impact-glyph');
      if (glyph) {
        glyph.hidden = !impact;
        if (impact) {
          const endCell = cells[endIdx];
          if (endCell && glyph.parentElement !== endCell) {
            endCell.append(glyph);
            const frac = (m.pct - endIdx * 10) / 10;
            glyph.style.left = `${frac * 100}%`;
          }
          glyph.style.opacity = String(1 - Math.max(0, (age - 450) / 170));
          glyph.style.transform = `translate(-50%, ${-Math.round(10 * Math.min(1, age / 130))}px)`;
        }
      }
    }
    if (active) requestAnimationFrame(step);
  }
  requestAnimationFrame(step);
}

function renderQuotaTrackHtml() {
  return `<div class="quota-track">${Array.from({ length: 10 }, () => '<span class="quota-cell"><span class="quota-fill"></span><span class="quota-flash"></span></span>').join('')}</div>`;
}

// ---------- Section 1b: Piso 4 — Sala de Planeamento & Sala de Revisão ----------

function renderP4Rooms() {
  if (!p4RoomsHost) return;
  const p4 = copyStr().p4;
  const activeSec = p4.sections.find((s) => s.id === state.planningSection) || p4.sections[0];
  const isFitZoom = state.planningZoom === 'fit';
  const zoomPct = isFitZoom ? '92%' : '100%';

  p4RoomsHost.innerHTML = `
    <article id="p4-room-planning" class="engine-client-card p4-room-card ${state.focusedP4Room === 'planning' ? 'is-selected-agent' : ''}">
      <div class="engine-client-topbar">
        <div class="engine-client-title">
          <span class="engine-tag engine-tag--planning">${escapeHtml(p4.planningTag)}</span>
          <span>${escapeHtml(p4.planningTitle)}</span>
        </div>
        <button type="button" class="btn-ghost" data-p4-station="planning-board" style="padding:3px 8px;font-size:0.86rem;">
          ${escapeHtml(p4.viewFloor)}
        </button>
      </div>

      <div class="engine-client-body">
        <p class="p4-room-desc">${p4.planningDesc}</p>

        <div class="planning-board-mini" aria-label="${escapeHtml(p4.planningTitle)}">
          <div class="planning-mini-toolbar">
            <div class="planning-mini-sections" role="tablist">
              ${p4.sections.map((sec) => `
                <button type="button" class="planning-sec-btn ${sec.id === activeSec.id ? 'is-active' : ''}" data-plan-sec="${sec.id}">
                  ${escapeHtml(sec.name)}
                </button>
              `).join('')}
            </div>
            <div class="planning-mini-zoom-tools">
              <button type="button" class="planning-tool-btn ${isFitZoom ? 'is-active' : ''}" data-plan-zoom="fit">${escapeHtml(p4.fitNotes)}</button>
              <button type="button" class="planning-tool-btn ${!isFitZoom ? 'is-active' : ''}" data-plan-zoom="100">100%</button>
              <span class="planning-zoom-readout">${zoomPct}</span>
            </div>
          </div>

          <div class="planning-mini-canvas ${isFitZoom ? 'is-fit' : 'is-full'}">
            <div class="planning-notes-grid">
              ${activeSec.notes.map((note) => `
                <div class="planning-note-card" data-paper="${escapeHtml(note.color)}">
                  <strong>${escapeHtml(note.title)}</strong>
                  <span>${escapeHtml(note.text)}</span>
                </div>
              `).join('')}
            </div>
          </div>

          <div class="planning-mini-tray" aria-hidden="true">
            <i></i><i></i><i></i>
          </div>
        </div>
      </div>
    </article>

    <article id="p4-room-review" class="engine-client-card p4-room-card ${state.focusedP4Room === 'review' ? 'is-selected-agent' : ''}">
      <div class="engine-client-topbar">
        <div class="engine-client-title">
          <span class="engine-tag engine-tag--review">${escapeHtml(p4.reviewTag)}</span>
          <span>${escapeHtml(p4.reviewTitle)}</span>
        </div>
        <button type="button" class="btn-ghost" data-p4-station="review-crt" style="padding:3px 8px;font-size:0.86rem;">
          ${escapeHtml(p4.viewFloor)}
        </button>
      </div>

      <div class="engine-client-body">
        <p class="p4-room-desc">${p4.reviewDesc}</p>

        <div class="review-crt-mini ${state.reviewMarked ? 'is-reviewed' : ''}" aria-label="${escapeHtml(p4.reviewTitle)}">
          <div class="review-crt-glass">
            <div class="review-crt-header">
              <strong>${escapeHtml(p4.reviewTitle)}</strong>
              <span class="review-crt-badge ${state.reviewMarked ? 'is-done' : ''}">
                ${escapeHtml(state.reviewMarked ? p4.badgeDone : p4.badgeNew)}
              </span>
            </div>

            <div class="review-crt-body">
              <div class="review-delivery-meta">
                <div><span class="review-meta-label">${escapeHtml(p4.reqLabel)}</span> ${escapeHtml(p4.reqText)}</div>
                <div><span class="review-meta-label">${escapeHtml(p4.resLabel)}</span> ${escapeHtml(p4.resText)}</div>
                <div class="review-attach-row">
                  <span class="review-attach-chip">antes.png</span>
                  <span class="review-attach-chip">depois.png</span>
                  <span class="review-attach-chip">central.html</span>
                </div>
              </div>

              <div class="review-crt-compare">
                <div class="review-compare-head">
                  <span>${escapeHtml(p4.autoCompare)}</span>
                  <span class="review-compare-tag">${escapeHtml(p4.beforeAfter)}</span>
                </div>
                <div class="review-compare-cols">
                  <div class="review-compare-pane review-compare-pane--before">
                    <span class="review-pane-label">${escapeHtml(p4.before)}</span>
                    <div class="review-mini-ui">
                      <span class="mini-bar is-dim" style="width:72%"></span>
                      <span class="mini-bar is-warn" style="width:52%"></span>
                      <span class="mini-bar is-dim" style="width:84%"></span>
                    </div>
                  </div>
                  <div class="review-compare-pane review-compare-pane--after">
                    <span class="review-pane-label">${escapeHtml(p4.after)}</span>
                    <div class="review-mini-ui">
                      <span class="mini-bar is-ice" style="width:86%"></span>
                      <span class="mini-bar is-ok" style="width:76%"></span>
                      <span class="mini-bar is-ice" style="width:92%"></span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div class="review-crt-footer">
              <span class="review-crt-source">${escapeHtml(p4.deliverySource)}</span>
              <button type="button" class="${state.reviewMarked ? 'btn-ghost' : 'btn-approve'} btn-review-mark" id="btn-p4-mark-reviewed">
                ${escapeHtml(state.reviewMarked ? p4.markPending : p4.markReviewed)}
              </button>
            </div>
          </div>
          <span class="review-crt-led" aria-hidden="true"></span>
        </div>
      </div>
    </article>
  `;

  p4RoomsHost.querySelectorAll('[data-p4-station]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const st = STATIONS.find((s) => s.id === btn.dataset.p4Station);
      if (!st) return;
      state.focusedP4Room = st.roomFocus || null;
      renderP4Rooms();
      if (state.mode === 'circuit') {
        switchDioramaMode('out', () => goToFloorAndPoint(st.floor, st.x));
      } else {
        goToFloorAndPoint(st.floor, st.x);
      }
    });
  });

  p4RoomsHost.querySelectorAll('[data-plan-sec]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.planningSection = btn.dataset.planSec;
      state.focusedP4Room = 'planning';
      renderP4Rooms();
    });
  });

  p4RoomsHost.querySelectorAll('[data-plan-zoom]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.planningZoom = btn.dataset.planZoom;
      state.focusedP4Room = 'planning';
      renderP4Rooms();
    });
  });

  document.getElementById('btn-p4-mark-reviewed')?.addEventListener('click', () => {
    state.reviewMarked = !state.reviewMarked;
    state.focusedP4Room = 'review';
    renderP4Rooms();
  });
}

// ---------- Section 2: 3 Dedicated Engine Cards (P3) ----------

function updateEngineFilterTabs() {
  document.querySelectorAll('#engine-filter-tabs [data-engine-filter]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.engineFilter === state.engineFilter);
  });
}

function approveAgent(ag) {
  const e = copyStr().engines;
  ag.status = 'working';
  ag.calloutIcon = null;
  ag.calloutText = '';
  ag.activity = e.approvedActivity;
  ag.tasksCompleted = Math.min(ag.tasksTotal, ag.tasksCompleted + 1);
  ag.reaction = 'trophy';
  ag.reactionUntil = state.timeMs + 1500;
  if (state.mode === 'office') {
    state.selectedId = ag.id;
    goToFloorAndPoint(ag.floor, ag.x - 20);
  }
  renderEngineCards();
}

function denyAgent(ag) {
  const e = copyStr().engines;
  ag.status = 'done';
  ag.calloutIcon = null;
  ag.calloutText = '';
  ag.activity = e.deniedActivity;
  if (state.mode === 'office') {
    state.selectedId = ag.id;
    goToFloorAndPoint(ag.floor, ag.x - 20);
  }
  renderEngineCards();
}

function triggerAgentSimulation(ag, mode = 'permission') {
  const e = copyStr().engines;
  if (mode === 'permission') {
    ag.status = 'waiting';
    ag.calloutIcon = 'alert';
    ag.calloutText = state.lang === 'en' ? 'Run npm test?' : 'Executar npm test?';
    ag.pendingKind = 'permission';
    ag.pendingCommand = 'npm test -- --run';
    ag.activity = e.waitReplyActivity;
  } else if (mode === 'question') {
    ag.status = 'waiting';
    ag.calloutIcon = 'question';
    ag.calloutText = state.lang === 'en' ? 'Vitest or Node test?' : 'Vitest ou Node test?';
    ag.pendingKind = 'question';
    ag.pendingCommand = state.lang === 'en'
      ? 'Choose test runner (Vitest | node --test)'
      : 'Escolher executor de testes (Vitest | node --test)';
    ag.activity = e.waitChoiceActivity;
  } else if (mode === 'shell') {
    ag.status = 'shell';
    ag.calloutIcon = 'hourglass';
    ag.shellSeconds = ag.id === 'isilda' ? 14 : 9;
    ag.calloutText = `cargo check · ${ag.shellSeconds} s`;
    ag.pendingKind = 'shell';
    ag.pendingCommand = 'cargo check --locked --workspace';
    ag.activity = e.shellActivity;
  }
  if (state.mode === 'office') {
    state.selectedId = ag.id;
    goToFloorAndPoint(ag.floor, ag.x - 20);
  }
  renderEngineCards();
}

function portraitBadgeHtml(ag) {
  const icon = ag.calloutIcon || (ag.status === 'working' ? 'sparkle' : null);
  if (!icon) return '';
  return `<canvas class="portrait-reaction-tag js-reaction-anim" data-reaction="${icon}" width="16" height="16"></canvas>`;
}

function getStatusMeta(status) {
  const table = STATUS_META_I18N[state.lang] || STATUS_META_I18N.pt;
  return table[status] || table.idle;
}

function renderCrisostomoCard(ag) {
  const e = copyStr().engines;
  const meta = getStatusMeta(ag.status);
  const isWaiting = ag.status === 'waiting';
  return `
    <article id="agent-crisostomo" data-agent-card="crisostomo" class="engine-client-card ${state.selectedId === 'crisostomo' ? 'is-selected-agent' : ''}">
      <div class="engine-client-topbar">
        <div class="engine-client-title">
          <span class="engine-tag engine-tag--codex">CODEX</span>
          <span>${escapeHtml(e.roomPrefix)} <code>${escapeHtml(ag.project)}</code></span>
        </div>
        <button type="button" class="btn-ghost" data-focus-stage="crisostomo" style="padding:3px 8px;font-size:0.88rem;">
          ${escapeHtml(e.viewFloor3)}
        </button>
      </div>

      <div class="engine-client-body">
        <div class="client-agent-header">
          <div class="agent-visual-pair">
            <div class="portrait-box">
              <canvas class="js-agent-portrait" data-agent="crisostomo" data-cast="${ag.castIndex}" width="48" height="52"></canvas>
              ${portraitBadgeHtml(ag)}
            </div>
            <div class="emblem-box">
              <canvas class="js-engine-anim" data-engine="codex" width="24" height="24" style="width:28px;height:28px;"></canvas>
            </div>
          </div>

          <div class="client-agent-meta">
            <h3>
              <span>${escapeHtml(ag.name)}</span>
              <span class="status-pill" data-status="${ag.status}">${escapeHtml(meta.label)}</span>
            </h3>
            <p>${escapeHtml(ag.activity)}</p>
            <p style="font-size:0.82rem;">${escapeHtml(e.subagentLabel)} <code>${escapeHtml(ag.subagents[0] || 'explorer · mapa')}</code> · ${escapeHtml(e.tasksLabel)} ${ag.tasksCompleted}/${ag.tasksTotal}</p>
          </div>
        </div>

        <div class="permission-panel ${isWaiting ? '' : 'is-resolved'}">
          <div class="permission-panel-head">
            <span>${escapeHtml(isWaiting ? e.permOpen : e.permClosed)}</span>
            <span>${escapeHtml(isWaiting ? e.permWait : e.permSimHint)}</span>
          </div>
          <div class="bash-command-line">
            $ ${escapeHtml(isWaiting ? (ag.pendingCommand || 'npm test -- --run') : 'npm test -- --run  # ready')}
          </div>
          <div class="btn-row">
            <button type="button" class="btn-approve" id="btn-cris-approve" ${isWaiting ? '' : 'disabled'}>${escapeHtml(e.approve)}</button>
            <button type="button" class="btn-danger" id="btn-cris-deny" ${isWaiting ? '' : 'disabled'}>${escapeHtml(e.deny)}</button>
            <button type="button" class="btn-ice" id="btn-cris-sim">${escapeHtml(e.simulate)}</button>
          </div>
        </div>

        <figure class="shot-frame">
          <img src="assets/shots/sessao.png" alt="Codex permission prompt inside BitBuddies">
          <figcaption class="shot-caption">${e.shotCaption}</figcaption>
        </figure>
      </div>
    </article>
  `;
}

function renderUrracaCard(ag) {
  const e = copyStr().engines;
  const meta = getStatusMeta(ag.status);
  const isWaiting = ag.status === 'waiting';
  return `
    <article id="agent-urraca" data-agent-card="urraca" class="engine-client-card ${state.selectedId === 'urraca' ? 'is-selected-agent' : ''}">
      <div class="engine-client-topbar">
        <div class="engine-client-title">
          <span class="engine-tag engine-tag--claude">CLAUDE CODE</span>
          <span>${escapeHtml(e.roomPrefix)} <code>${escapeHtml(ag.project)}</code></span>
        </div>
        <button type="button" class="btn-ghost" data-focus-stage="urraca" style="padding:3px 8px;font-size:0.88rem;">
          ${escapeHtml(e.viewFloor3)}
        </button>
      </div>

      <div class="engine-client-body">
        <div class="client-agent-header">
          <div class="agent-visual-pair">
            <div class="portrait-box">
              <canvas class="js-agent-portrait" data-agent="urraca" data-cast="${ag.castIndex}" width="48" height="52"></canvas>
              ${portraitBadgeHtml(ag)}
            </div>
            <div class="emblem-box">
              <canvas class="js-engine-anim" data-engine="claude" width="24" height="24" style="width:28px;height:28px;"></canvas>
            </div>
          </div>

          <div class="client-agent-meta">
            <h3>
              <span>${escapeHtml(ag.name)}</span>
              <span class="status-pill" data-status="${ag.status}">${escapeHtml(meta.label)}</span>
            </h3>
            <p>${escapeHtml(ag.activity)}</p>
            <p style="font-size:0.82rem;">${escapeHtml(e.roomProgress)} ${ag.tasksCompleted}/${ag.tasksTotal} ${escapeHtml(e.tasksDoneLabel)}</p>
          </div>
        </div>

        <div class="subagent-tree-row">
          <div>
            <strong>${escapeHtml(ag.subagents[0] || 'explorer · sprites-2d')}</strong>
            <div style="font-size:0.82rem;color:var(--bb-muted);">${escapeHtml(e.subagentDesc)}</div>
          </div>
          <span class="subagent-badge">${escapeHtml(e.subagentBadge)}</span>
        </div>

        <div class="pixel-card" style="padding:10px 12px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;">
            <strong style="font-family:var(--bb-font-display);font-size:0.92rem;">${escapeHtml(e.quotasTitle)}</strong>
            <button type="button" class="btn-ice btn-ice--sm" id="btn-urraca-quota-pulse">${escapeHtml(e.refresh)}</button>
          </div>
          <div class="quota-meter" id="urraca-meter-5h">
            <div class="quota-head"><span>${escapeHtml(e.win5h)}</span><span class="quota-val">${ag.quota5h}${escapeHtml(e.usedSuffix)}</span></div>
            ${renderQuotaTrackHtml()}
          </div>
          <div class="quota-meter" id="urraca-meter-week" style="margin-top:8px;">
            <div class="quota-head"><span>${escapeHtml(e.winWeek)}</span><span class="quota-val">${ag.quotaWeek}${escapeHtml(e.usedSuffix)}</span></div>
            ${renderQuotaTrackHtml()}
          </div>
        </div>

        <div class="btn-row" style="margin-top:0;">
          ${isWaiting ? `
            <button type="button" class="btn-approve" id="btn-urraca-approve">${escapeHtml(e.approve)} (${escapeHtml(ag.pendingCommand)})</button>
            <button type="button" class="btn-danger" id="btn-urraca-deny">${escapeHtml(e.deny)}</button>
          ` : `
            <button type="button" class="btn-ice" id="btn-urraca-sim-perm">${escapeHtml(e.askPerm)}</button>
            <button type="button" class="btn-ghost" id="btn-urraca-sim-q">${escapeHtml(e.simQuestion)}</button>
            <button type="button" class="btn-ghost" id="btn-urraca-sim-shell">${escapeHtml(e.simCommand)}</button>
          `}
        </div>
      </div>
    </article>
  `;
}

function renderIsildaCard(ag) {
  const e = copyStr().engines;
  const meta = getStatusMeta(ag.status);
  const isShell = ag.status === 'shell';
  const isWaiting = ag.status === 'waiting';
  return `
    <article id="agent-isilda" data-agent-card="isilda" class="engine-client-card ${state.selectedId === 'isilda' ? 'is-selected-agent' : ''}">
      <div class="engine-client-topbar">
        <div class="engine-client-title">
          <span class="engine-tag engine-tag--antigravity">ANTIGRAVITY CLI</span>
          <span>${escapeHtml(e.roomPrefix)} <code>${escapeHtml(ag.project)}</code></span>
        </div>
        <button type="button" class="btn-ghost" data-focus-stage="isilda" style="padding:3px 8px;font-size:0.88rem;">
          ${escapeHtml(e.viewFloor3)}
        </button>
      </div>

      <div class="engine-client-body">
        <div class="client-agent-header">
          <div class="agent-visual-pair">
            <div class="portrait-box">
              <canvas class="js-agent-portrait" data-agent="isilda" data-cast="${ag.castIndex}" width="48" height="52"></canvas>
              ${portraitBadgeHtml(ag)}
            </div>
            <div class="emblem-box">
              <canvas class="js-engine-anim" data-engine="antigravity" width="24" height="24" style="width:26px;height:26px;"></canvas>
            </div>
          </div>

          <div class="client-agent-meta">
            <h3>
              <span>${escapeHtml(ag.name)}</span>
              <span class="status-pill" data-status="${ag.status}">${escapeHtml(meta.label)}</span>
            </h3>
            <p>${escapeHtml(ag.activity)}</p>
            <p style="font-size:0.82rem;">${escapeHtml(e.roomProgress)} ${ag.tasksCompleted}/${ag.tasksTotal} ${escapeHtml(e.tasksDoneLabel)}</p>
          </div>
        </div>

        <div class="shell-runner-panel">
          <div class="shell-runner-head">
            <div style="display:inline-flex;align-items:center;gap:8px;">
              <canvas class="js-reaction-anim" data-reaction="${isWaiting ? 'alert' : 'hourglass'}" width="16" height="16" style="width:20px;height:20px;image-rendering:pixelated;"></canvas>
              <strong style="font-family:var(--bb-font-display);font-size:0.94rem;">
                ${escapeHtml(isShell ? e.cmdRunning : isWaiting ? e.cmdOpen : e.cmdDone)}
              </strong>
            </div>
            <span class="shell-timer-pill" id="isilda-shell-timer">
              ${escapeHtml(isShell ? `${ag.shellSeconds || 14} ${e.secRunningSuffix}` : isWaiting ? e.awaitDecision : e.doneLabel)}
            </span>
          </div>
          <div class="bash-command-line">
            $ ${escapeHtml(isWaiting ? (ag.pendingCommand || 'npm test -- --run') : 'cargo check --locked --workspace')}
          </div>
          <div class="btn-row" style="margin-top:2px;">
            ${isWaiting ? `
              <button type="button" class="btn-approve" id="btn-isilda-approve">${escapeHtml(e.approve)}</button>
              <button type="button" class="btn-danger" id="btn-isilda-deny">${escapeHtml(e.deny)}</button>
            ` : isShell ? `
              <button type="button" class="btn-ice" id="btn-isilda-finish-shell">${escapeHtml(e.finishCmd)}</button>
              <button type="button" class="btn-ghost" id="btn-isilda-sim-perm">${escapeHtml(e.askPerm)}</button>
            ` : `
              <button type="button" class="btn-ice" id="btn-isilda-restart-shell">${escapeHtml(e.restartCmd)}</button>
              <button type="button" class="btn-ghost" id="btn-isilda-sim-perm">${escapeHtml(e.askPerm)}</button>
            `}
          </div>
        </div>
      </div>
    </article>
  `;
}

function renderEngineCards() {
  const visibleAgents = state.engineFilter === 'all'
    ? state.agents
    : state.agents.filter((a) => a.id === state.engineFilter);

  engineCardsHost.innerHTML = visibleAgents.map((ag) => {
    if (ag.id === 'crisostomo') return renderCrisostomoCard(ag);
    if (ag.id === 'urraca') return renderUrracaCard(ag);
    return renderIsildaCard(ag);
  }).join('');

  state.lastInlineAnimMs = -999;
  tickInlinePixelCanvases(state.timeMs);

  // Wire Focus buttons
  engineCardsHost.querySelectorAll('[data-focus-stage]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ag = state.agents.find((a) => a.id === btn.dataset.focusStage);
      if (!ag) return;
      state.selectedId = ag.id;
      highlightAgentSelectionInDom();
      if (state.mode === 'circuit') {
        switchDioramaMode('out', () => goToFloorAndPoint(ag.floor, ag.x - 20));
      } else {
        goToFloorAndPoint(ag.floor, ag.x - 20);
      }
    });
  });

  // Crisóstomo controls
  const cris = state.agents.find((a) => a.id === 'crisostomo');
  if (cris) {
    document.getElementById('btn-cris-approve')?.addEventListener('click', () => approveAgent(cris));
    document.getElementById('btn-cris-deny')?.addEventListener('click', () => denyAgent(cris));
    document.getElementById('btn-cris-sim')?.addEventListener('click', () => {
      if (cris.status !== 'waiting') {
        cris.simVariant = 0;
        triggerAgentSimulation(cris, 'permission');
      } else {
        cris.simVariant = (cris.simVariant + 1) % 2;
        triggerAgentSimulation(cris, cris.simVariant === 1 ? 'question' : 'permission');
      }
    });
  }

  // Urraca controls & quota meters
  const urraca = state.agents.find((a) => a.id === 'urraca');
  if (urraca) {
    ['urraca-meter-5h', 'urraca-meter-week'].forEach((id) => {
      const host = document.getElementById(id);
      if (host) host.querySelector('.quota-cell').append(buildImpactCanvas(state.theme));
    });
    const runUrracaMeters = () => animateMeterGroup([
      { id: 'urraca-meter-5h', pct: urraca.quota5h || 38, delay: 80 },
      { id: 'urraca-meter-week', pct: urraca.quotaWeek || 52, delay: 160 },
    ]);
    runUrracaMeters();
    document.getElementById('btn-urraca-quota-pulse')?.addEventListener('click', runUrracaMeters);
    document.getElementById('btn-urraca-approve')?.addEventListener('click', () => approveAgent(urraca));
    document.getElementById('btn-urraca-deny')?.addEventListener('click', () => denyAgent(urraca));
    document.getElementById('btn-urraca-sim-perm')?.addEventListener('click', () => triggerAgentSimulation(urraca, 'permission'));
    document.getElementById('btn-urraca-sim-q')?.addEventListener('click', () => triggerAgentSimulation(urraca, 'question'));
    document.getElementById('btn-urraca-sim-shell')?.addEventListener('click', () => triggerAgentSimulation(urraca, 'shell'));
  }

  // Isilda controls
  const isilda = state.agents.find((a) => a.id === 'isilda');
  if (isilda) {
    document.getElementById('btn-isilda-approve')?.addEventListener('click', () => approveAgent(isilda));
    document.getElementById('btn-isilda-deny')?.addEventListener('click', () => denyAgent(isilda));
    document.getElementById('btn-isilda-finish-shell')?.addEventListener('click', () => {
      isilda.status = 'working';
      isilda.calloutIcon = null;
      isilda.calloutText = '';
      isilda.activity = copyStr().engines.shellDoneActivity;
      isilda.reaction = 'sparkle';
      isilda.reactionUntil = state.timeMs + 1500;
      if (state.mode === 'office') {
        state.selectedId = isilda.id;
        goToFloorAndPoint(isilda.floor, isilda.x - 20);
      }
      renderEngineCards();
    });
    document.getElementById('btn-isilda-restart-shell')?.addEventListener('click', () => triggerAgentSimulation(isilda, 'shell'));
    document.getElementById('btn-isilda-sim-perm')?.addEventListener('click', () => triggerAgentSimulation(isilda, 'permission'));
  }
}

// ---------- Section 3: Central de Projetos (P2 — Illustrative Open Window Preview) ----------

function renderCentralHub() {
  const ce = copyStr().central;
  const selected = ce.projects[0];
  centralHubHost.innerHTML = `
    <figure class="shot-frame shot-frame--large central-mockup-figure">
      <div class="cp-mock-window" role="img" aria-label="${escapeHtml(ce.winTitle)}">
        <div class="cp-mock-bar">
          <div class="cp-mock-title">
            <img src="assets/brand/icon-32.png" alt="" width="20" height="20" class="pixel-art">
            <strong>${escapeHtml(ce.winTitle)}</strong>
          </div>
          <div class="cp-mock-bar-tools">
            <span class="cp-mock-root-pill">~/Projects</span>
            <span class="cp-mock-win-min" aria-hidden="true">−</span>
          </div>
        </div>

        <div class="cp-mock-body">
          <aside class="cp-mock-sidebar">
            <div class="cp-mock-side-head">
              <span>${escapeHtml(ce.sideHeading)}</span>
              <span class="cp-mock-count">3</span>
              <span class="cp-mock-filter">${escapeHtml(ce.filterAll)}</span>
            </div>
            <div class="cp-mock-search">
              <span class="cp-mock-search-dot" aria-hidden="true"></span>
              <span>${escapeHtml(ce.searchPlaceholder)}</span>
            </div>
            <div class="cp-mock-folders">
              ${ce.projects.map((proj, idx) => `
                <div class="cp-mock-folder ${idx === 0 ? 'is-active' : ''}">
                  <span class="cp-mock-folder-ico" style="--folder-col:${proj.swatch};" aria-hidden="true"></span>
                  <div class="cp-mock-folder-meta">
                    <strong>${escapeHtml(proj.name)}</strong>
                    <small>${escapeHtml(proj.path)}</small>
                  </div>
                  <span class="cp-mock-arrow" aria-hidden="true">›</span>
                </div>
              `).join('')}
            </div>
          </aside>

          <div class="cp-mock-chat">
            <div class="cp-mock-chat-head">
              <div class="cp-mock-chat-identity">
                <span class="cp-mock-folder-ico cp-mock-folder-ico--lg" style="--folder-col:${selected.swatch};" aria-hidden="true"></span>
                <div>
                  <small class="cp-mock-path">${escapeHtml(selected.path)}</small>
                  <strong>${escapeHtml(selected.name)}</strong>
                </div>
              </div>
              <span class="cp-mock-room-pill">${escapeHtml(ce.sessionsPill)}</span>
            </div>

            <div class="cp-mock-tabs">
              ${selected.tabs.map((tab, idx) => `
                <div class="cp-mock-tab ${idx === 0 ? 'is-active' : ''}">
                  <span class="engine-tag ${tab.tagClass}">${escapeHtml(tab.engine)}</span>
                  <span class="cp-mock-tab-agent">${escapeHtml(tab.agent)} · ${escapeHtml(tab.topic)}</span>
                </div>
              `).join('')}
            </div>

            <div class="cp-mock-transcript">
              <div class="cp-mock-ready-card">
                <div class="cp-mock-avatar">
                  <canvas class="js-agent-portrait" data-agent="crisostomo" data-cast="0" width="48" height="52"></canvas>
                </div>
                <div class="cp-mock-ready-copy">
                  <strong>${escapeHtml(selected.readyHeadline)}</strong>
                  <p>${escapeHtml(selected.readyPrompt)}</p>
                  <small>${escapeHtml(selected.readyNote)}</small>
                </div>
              </div>
            </div>

            <div class="cp-mock-compose">
              <span class="cp-mock-compose-placeholder">${escapeHtml(ce.composePlaceholder)}</span>
              <span class="cp-mock-send-pill">${escapeHtml(ce.sendBtn)}</span>
            </div>
          </div>
        </div>
      </div>

      <figcaption class="shot-caption">${ce.caption}</figcaption>
    </figure>

    <div class="three-col-grid">
      ${ce.cards.map((card) => `
        <div class="pixel-card">
          <h3>${card.title}</h3>
          <p>${card.body}</p>
        </div>
      `).join('')}
    </div>
  `;
}

// ---------- Section 4: O Meu Dia, Diário de Bordo & Telemóvel (P2) ----------

function renderDaySection() {
  const d = copyStr().day;
  dayHost.innerHTML = `
    <div class="shots-pair">
      <figure class="shot-frame">
        <img src="assets/shots/diario.png" alt="O meu dia panel">
        <figcaption class="shot-caption">${d.shotDay}</figcaption>
      </figure>

      <figure class="shot-frame">
        <img src="assets/shots/movel.png" alt="Mobile view">
        <figcaption class="shot-caption">${d.shotMobile}</figcaption>
      </figure>
    </div>

    <div class="three-col-grid">
      ${d.cards.map((card) => `
        <div class="pixel-card">
          <h3>${card.title}</h3>
          <p>${card.body}</p>
        </div>
      `).join('')}
    </div>
  `;
}

// ---------- Section 5: BitBuddies Circuit (P1 / Rua Partilhada) ----------

function updateCircuitStageUI() {
  const ci = copyStr().circuit;
  const btn = document.getElementById('btn-toggle-circuit');
  if (btn) {
    btn.textContent = state.mode === 'circuit' ? ci.btnBack : ci.btnEnter;
  }
  const stageIndicator = document.getElementById('circuit-live-state');
  if (stageIndicator) {
    stageIndicator.textContent = state.mode === 'circuit' ? ci.stateIn : ci.stateOut;
  }
  updateFloorHud();
}

function renderCircuitSection() {
  const ci = copyStr().circuit;
  const houses = ci.houses;
  const house = houses.find((h) => h.id === state.selectedHouseId) || houses[1];

  circuitHost.innerHTML = `
    <div class="circuit-hero-bar">
      <div style="display:flex;align-items:center;gap:12px;">
        <img src="assets/brand/animated.png" alt="BitBuddies Circuit" width="38" height="38" class="pixel-art" style="flex:none;">
        <div>
          <strong style="font-family:var(--bb-font-display);font-size:1.02rem;display:block;">${escapeHtml(ci.barTitle)}</strong>
          <span id="circuit-live-state" style="font-size:0.86rem;color:var(--bb-muted);">
            ${escapeHtml(state.mode === 'circuit' ? ci.stateIn : ci.stateOut)}
          </span>
        </div>
      </div>
      <button type="button" class="btn-ice" id="btn-toggle-circuit">
        ${escapeHtml(state.mode === 'circuit' ? ci.btnBack : ci.btnEnter)}
      </button>
    </div>

    <figure class="shot-frame">
      <img src="assets/shots/circuit.png" alt="BitBuddies Circuit street">
      <figcaption class="shot-caption">${ci.shotCaption}</figcaption>
    </figure>

    <div class="pixel-card">
      <h3>${escapeHtml(ci.exploreTitle)}</h3>
      <div class="house-cards-grid" style="margin-bottom:10px;">
        ${houses.map((h) => `
          <button type="button" class="house-btn ${h.id === house.id ? 'is-active' : ''}" data-house="${h.id}">
            <strong style="font-family:var(--bb-font-display);font-size:0.94rem;">${escapeHtml(h.handle)} · ${escapeHtml(h.status)}</strong>
            <span style="font-size:0.82rem;color:var(--bb-muted);">${escapeHtml(h.address)}</span>
          </button>
        `).join('')}
      </div>

      <div class="pixel-card" style="background:var(--bb-surface);border-color:var(--bb-action);">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;">
          <h3 style="margin:0;">${escapeHtml(house.handle)} — ${escapeHtml(house.address)}</h3>
          <span class="section-kicker">${escapeHtml(house.status)}</span>
        </div>
        <p style="margin-top:6px;">${escapeHtml(house.note)}</p>
        <p style="margin-top:6px;"><strong>${escapeHtml(ci.visibleRooms)}</strong> ${house.rooms.map((r) => `<code>${escapeHtml(r)}</code>`).join(' · ')}</p>
        ${house.agents && house.agents.length ? `
          <p style="margin-top:6px;"><strong>${escapeHtml(ci.livePresence)}</strong> ${house.agents.map((a) => `${escapeHtml(a.name)} (${escapeHtml(a.state)})`).join(' · ')}</p>
        ` : `<p style="margin-top:6px;"><em>${escapeHtml(ci.offlineNote)}</em></p>`}
      </div>
    </div>

    <div class="three-col-grid">
      ${ci.cards.map((card) => `
        <div class="pixel-card">
          <h3>${card.title}</h3>
          <p>${card.body}</p>
        </div>
      `).join('')}
    </div>
  `;

  document.getElementById('btn-toggle-circuit')?.addEventListener('click', () => {
    const dir = state.mode === 'circuit' ? 'out' : 'in';
    switchDioramaMode(dir, () => {
      if (dir === 'out') {
        goToFloorAndPoint(1, 180);
      }
    });
  });

  circuitHost.querySelectorAll('[data-house]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.house;
      state.selectedHouseId = id;
      const targetHouse = getCircuitHouses().find((h) => h.id === id);
      if (state.mode !== 'circuit') {
        switchDioramaMode('in', () => {
          if (targetHouse) {
            state.visitor.circuitTargetX = targetHouse.x;
            state.visitor.circuitTargetY = 194;
          }
        });
      } else if (targetHouse) {
        state.visitor.circuitTargetX = targetHouse.x;
        state.visitor.circuitTargetY = 194;
      }
      renderCircuitSection();
    });
  });
}

// ---------- Section 6: Arranque Rápido ----------

function renderArranque() {
  const st = copyStr().start;
  const mode = st.modes[state.installTab] || st.modes.mock;
  const installHref = `instalar.html?theme=${encodeURIComponent(state.theme)}&lang=${encodeURIComponent(state.lang)}`;
  arranqueHost.innerHTML = `
    <div class="pixel-tabs" role="tablist">
      ${Object.values(st.modes).map((m) => `
        <button type="button" class="pixel-tab ${m.id === state.installTab ? 'is-active' : ''}" data-inst="${m.id}">
          ${escapeHtml(m.label)}
        </button>
      `).join('')}
    </div>

    <div class="pixel-card">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:6px;">
        <h3 style="margin:0;">${escapeHtml(mode.label)}</h3>
        <span class="section-kicker">${escapeHtml(mode.badge)}</span>
      </div>
      <p>${escapeHtml(mode.summary)}</p>
      <div class="cmd-box">
        <pre>${escapeHtml(mode.code)}</pre>
        <button type="button" class="copy-btn" id="btn-copy-install">${escapeHtml(st.copyBtn)}</button>
      </div>
      <p style="margin-top:8px;font-size:0.84rem;">${escapeHtml(mode.note)}</p>
      <div class="btn-row" style="margin-top:10px;">
        <a href="${installHref}" target="_blank" rel="noreferrer" class="btn-ice js-install-link">${escapeHtml(st.guideBtn)}</a>
      </div>
    </div>

    <div class="two-col-grid">
      <div class="pixel-card">
        <h3>${st.cardLeftTitle}</h3>
        <p>${st.cardLeftBody}</p>
      </div>
      <div class="pixel-card">
        <h3>${st.cardRightTitle}</h3>
        <p>${st.cardRightBody}</p>
      </div>
    </div>
  `;

  arranqueHost.querySelectorAll('[data-inst]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.installTab = btn.dataset.inst;
      renderArranque();
    });
  });

  const copyBtn = document.getElementById('btn-copy-install');
  copyBtn?.addEventListener('click', () => copyTextWithFeedback(mode.code, copyBtn));
}

// ---------- Section 7: Dúvidas Frequentes (FAQ) ----------

function renderFaq() {
  const items = copyStr().faq.items;
  faqHost.innerHTML = items.map((f, i) => `
    <details class="faq-item" ${i === 0 ? 'open' : ''}>
      <summary>${escapeHtml(f.q)}</summary>
      <p>${escapeHtml(f.a)}</p>
    </details>
  `).join('');
}

// ---------- Canvas Input (Click, Hover, Wheel Scroll) ----------

worldCanvas.addEventListener('mousemove', (e) => {
  const rect = worldCanvas.getBoundingClientRect();
  const pt = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);

  if (state.mode === 'circuit') {
    let found = null;
    for (const h of getCircuitHouses()) {
      if (Math.abs(pt.x - h.x) < 36 && pt.y > 88 && pt.y < 185) found = h.id;
    }
    state.hoveredHouseId = found;
    worldCanvas.style.cursor = found ? 'pointer' : 'crosshair';
    return;
  }

  let foundAgent = null;
  for (const ag of state.agents) {
    const fy = FLOOR_BASE_Y[ag.floor];
    if (Math.abs(pt.x - ag.x) < 16 && pt.y >= fy - 36 && pt.y <= fy + 8) {
      foundAgent = ag.id;
    }
  }
  if (foundAgent !== state.hoveredId) {
    state.hoveredId = foundAgent;
    state.hoverElapsed = 0;
  }
  const foundStation = STATIONS.find((st) => {
    const fy = FLOOR_BASE_Y[st.floor];
    return Math.abs(pt.x - st.x) < (st.hitHalfW || 26) && pt.y >= fy - 62 && pt.y <= fy + 6;
  });
  worldCanvas.style.cursor = (foundAgent || foundStation) ? 'pointer' : 'crosshair';
});

worldCanvas.addEventListener('click', (e) => {
  const rect = worldCanvas.getBoundingClientRect();
  const pt = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);

  if (state.mode === 'circuit') {
    for (const h of getCircuitHouses()) {
      if (Math.abs(pt.x - h.x) < 36 && pt.y > 88 && pt.y < 185) {
        handleCircuitHouseSelect(h.id, true);
        return;
      }
    }
    state.visitor.circuitTargetX = Math.max(18, Math.min(502, pt.x));
    state.visitor.circuitTargetY = Math.max(178, Math.min(212, pt.y));
    return;
  }

  for (const ag of state.agents) {
    const fy = FLOOR_BASE_Y[ag.floor];
    if (Math.abs(pt.x - ag.x) < 18 && pt.y >= fy - 38 && pt.y <= fy + 10) {
      focusAgentFromStage(ag.id);
      return;
    }
  }

  for (const st of STATIONS) {
    const fy = FLOOR_BASE_Y[st.floor];
    if (Math.abs(pt.x - st.x) < (st.hitHalfW || 26) && pt.y >= fy - 62 && pt.y <= fy + 6) {
      handleStationClickFromStage(st.id);
      return;
    }
  }

  let clickedFloor = 1;
  for (const fl of [4, 3, 2, 1]) {
    const fy = FLOOR_BASE_Y[fl];
    if (pt.y <= fy + 14) { clickedFloor = fl; break; }
  }
  if (pt.x >= 56 && pt.x <= 422) {
    goToFloorAndPoint(clickedFloor, pt.x);
    const floorSectionMap = {
      4: pt.x >= 228 ? 'sec-p4-rooms' : 'sec-hero',
      3: 'sec-engines',
      2: 'sec-central',
      1: 'sec-circuit',
    };
    if (floorSectionMap[clickedFloor]) {
      scrollToRightTarget(floorSectionMap[clickedFloor]);
    }
  }
});

stageEl.addEventListener('wheel', (e) => {
  if (state.mode !== 'office') return;
  e.preventDefault();
  setOverview(false);
  state.manualPanUntil = state.timeMs + 2400;
  state.camY += e.deltaY * 0.38;
}, { passive: false });

// ---------- Keyboard Shortcuts ----------

window.addEventListener('keydown', (e) => {
  if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;

  if (e.code === 'KeyO') {
    setOverview(!state.overview);
    return;
  }
  if (e.code === 'KeyT') {
    setTheme(state.theme === 'noite' ? 'dia' : 'noite');
    return;
  }
  if (e.code === 'KeyM') {
    if (state.mode === 'circuit') {
      switchDioramaMode('out', () => goToFloorAndPoint(2, 290));
    } else {
      goToFloorAndPoint(2, 290);
    }
    scrollToRightTarget('sec-day');
    return;
  }
  if (e.code === 'KeyE') {
    if (state.mode === 'circuit' && state.nearHouseId) {
      handleCircuitHouseSelect(state.nearHouseId, true);
    } else if (state.mode === 'office' && state.nearStationId) {
      handleStationClickFromStage(state.nearStationId);
    }
    return;
  }

  if (['Digit1', 'Digit2', 'Digit3', 'Digit4'].includes(e.code)) {
    const fl = Number(e.code.replace('Digit', ''));
    const floorSectionMap = { 4: 'sec-hero', 3: 'sec-engines', 2: 'sec-central', 1: 'sec-circuit' };
    if (state.mode === 'circuit') {
      switchDioramaMode('out', () => goToFloorAndPoint(fl, 180));
    } else {
      goToFloorAndPoint(fl, 180);
    }
    scrollToRightTarget(floorSectionMap[fl]);
    return;
  }

  if (state.mode === 'office' && !e.repeat && (e.code === 'ArrowUp' || e.code === 'KeyW')) {
    if (state.visitor.floor < 4) goToFloorAndPoint(state.visitor.floor + 1, state.visitor.x);
  }
  if (state.mode === 'office' && !e.repeat && (e.code === 'ArrowDown' || e.code === 'KeyS')) {
    if (state.visitor.floor > 1) goToFloorAndPoint(state.visitor.floor - 1, state.visitor.x);
  }

  keysDown.add(e.code);
});

window.addEventListener('keyup', (e) => {
  keysDown.delete(e.code);
});

// ---------- Topbar, Page CTAs & Mobile Controls ----------

document.querySelectorAll('.theme-btn').forEach((btn) => {
  btn.addEventListener('click', () => setTheme(btn.dataset.theme));
});

document.querySelectorAll('.lang-btn').forEach((btn) => {
  btn.addEventListener('click', () => setLanguage(btn.dataset.lang));
});

document.getElementById('btn-copy-hero-prompt')?.addEventListener('click', (e) => {
  copyTextWithFeedback(copyStr().hero.promptText, e.currentTarget);
});

document.querySelectorAll('[data-action="toggle-overview"]').forEach((btn) => {
  btn.addEventListener('click', () => setOverview(!state.overview));
});

document.querySelectorAll('[data-jump]').forEach((btn) => {
  btn.addEventListener('click', (e) => {
    if (btn.tagName === 'A') e.preventDefault();
    const targetId = btn.dataset.jump;
    if (btn.dataset.install) {
      state.installTab = btn.dataset.install;
      renderArranque();
    }
    let customX = null;
    if (btn.dataset.agentFocus) {
      state.selectedId = btn.dataset.agentFocus;
      highlightAgentSelectionInDom();
      const focusedAg = state.agents.find((a) => a.id === btn.dataset.agentFocus);
      if (focusedAg) customX = focusedAg.x - 20;
    }

    const parentSecId = document.getElementById(targetId)?.closest('.page-section')?.id || targetId;
    const stageTarget = SECTION_STAGE_TARGETS[parentSecId];
    syncStageToTarget(stageTarget, customX);
    scrollToRightTarget(targetId);
  });
});

document.querySelectorAll('#engine-filter-tabs [data-engine-filter]').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.engineFilter = btn.dataset.engineFilter;
    updateEngineFilterTabs();
    if (state.engineFilter !== 'all') {
      state.selectedId = state.engineFilter;
      const ag = state.agents.find((a) => a.id === state.engineFilter);
      if (ag && state.mode === 'office') {
        goToFloorAndPoint(ag.floor, ag.x - 20);
      }
    }
    renderEngineCards();
  });
});

// Mobile Touch D-Pad
document.querySelectorAll('.dpad-btn').forEach((btn) => {
  const dir = `dpad-${btn.dataset.dir}`;
  const press = (ev) => {
    ev.preventDefault();
    keysDown.add(dir);
    if (state.mode === 'office') {
      if (btn.dataset.dir === 'up' && state.visitor.floor < 4) goToFloorAndPoint(state.visitor.floor + 1, state.visitor.x);
      if (btn.dataset.dir === 'down' && state.visitor.floor > 1) goToFloorAndPoint(state.visitor.floor - 1, state.visitor.x);
    }
  };
  const release = () => keysDown.delete(dir);
  btn.addEventListener('pointerdown', press);
  btn.addEventListener('pointerup', release);
  btn.addEventListener('pointercancel', release);
  btn.addEventListener('pointerleave', release);
});

// ---------- Main Render Loop ----------

function renderLoop(now) {
  if (!state.lastFrameTime) state.lastFrameTime = now;
  const dtMs = Math.min(50, Math.max(0, now - state.lastFrameTime));
  state.lastFrameTime = now;
  state.timeMs += dtMs;

  if (state.hoveredId) state.hoverElapsed += dtMs;

  // Live shell second counter for Isilda
  const isilda = state.agents.find((a) => a.id === 'isilda');
  if (isilda && isilda.status === 'shell') {
    state.shellSecondAccum += dtMs;
    if (state.shellSecondAccum >= 1000) {
      state.shellSecondAccum -= 1000;
      isilda.shellSeconds = (isilda.shellSeconds || 14) + 1;
      isilda.calloutText = `cargo check · ${isilda.shellSeconds} s`;
      const timerEl = document.getElementById('isilda-shell-timer');
      if (timerEl) timerEl.textContent = `${isilda.shellSeconds} ${copyStr().engines.secRunningSuffix}`;
    }
  }

  // 1.2s Dia <-> Noite lighting transition
  const lightDelta = state.nightTarget - state.nightCurrent;
  if (Math.abs(lightDelta) > 0.005) {
    const step = dtMs / 1200;
    state.nightCurrent += Math.sign(lightDelta) * Math.min(Math.abs(lightDelta), step);
  } else {
    state.nightCurrent = state.nightTarget;
  }

  stepVisitorAndElevator(dtMs);
  updateCamera(dtMs);

  const isCircuit = state.mode === 'circuit';
  const { sw, sh } = getStageMetrics();
  if (worldCanvas.width !== sw || worldCanvas.height !== sh) {
    worldCanvas.width = sw;
    worldCanvas.height = sh;
  }

  const halfVisW = sw / (2 * state.camScale);
  const halfVisH = sh / (2 * state.camScale);
  const viewBounds = {
    left: Math.floor(state.camX - halfVisW) - 2,
    right: Math.ceil(state.camX + halfVisW) + 2,
    top: Math.floor(state.camY - halfVisH) - 2,
    bottom: Math.ceil(state.camY + halfVisH) + 2,
  };
  const bufW = Math.max(1, viewBounds.right - viewBounds.left);
  const bufH = Math.max(1, viewBounds.bottom - viewBounds.top);

  if (bufferCanvas.width !== bufW || bufferCanvas.height !== bufH) {
    bufferCanvas.width = bufW;
    bufferCanvas.height = bufH;
  }

  bufferCtx.clearRect(0, 0, bufW, bufH);
  bufferCtx.save();
  bufferCtx.imageSmoothingEnabled = false;
  bufferCtx.translate(-viewBounds.left, -viewBounds.top);

  const renderPayload = {
    timeMs: state.timeMs,
    night: state.nightCurrent,
    agents: state.agents,
    visitor: state.visitor,
    elevator: state.elevator,
    selectedId: state.selectedId,
    hoveredId: state.hoveredId,
    hoverElapsed: state.hoverElapsed,
    nearStationId: state.nearStationId,
    hoveredHouseId: state.hoveredHouseId,
    nearHouseId: state.nearHouseId,
    selectedHouseId: state.selectedHouseId,
    reviewMarked: state.reviewMarked,
    stations: STATIONS,
  };

  if (isCircuit) {
    renderCircuitFrame(bufferCtx, renderPayload, assets, viewBounds);
  } else {
    renderBuildingFrame(bufferCtx, renderPayload, assets, viewBounds);
  }
  bufferCtx.restore();

  worldCtx.imageSmoothingEnabled = false;
  worldCtx.fillStyle = mixColor('#a5cadc', '#15202b', state.nightCurrent);
  worldCtx.fillRect(0, 0, sw, sh);

  const destX = (viewBounds.left - state.camX) * state.camScale + sw / 2;
  const destY = (viewBounds.top - state.camY) * state.camScale + sh / 2;
  const destW = bufW * state.camScale;
  const destH = bufH * state.camScale;

  worldCtx.drawImage(bufferCanvas, 0, 0, bufW, bufH, destX, destY, destW, destH);

  syncOverlays();
  tickInlinePixelCanvases(state.timeMs);
  requestAnimationFrame(renderLoop);
}

// ---------- Bootstrap ----------

async function init() {
  setTheme(state.theme);
  setLanguage(state.lang);
  markActiveSection(state.activeSectionId);
  pageScrollbar.sync();

  const [cast, frames, icon] = await Promise.all([
    loadImg('assets/agents/cast.png'),
    loadImg('assets/brand/frames.png'),
    loadImg('assets/brand/icon-16.png'),
  ]);
  assets.castAtlas = cast;
  assets.brandFrames = frames;
  assets.brandIcon = icon;

  state.lastInlineAnimMs = -999;
  tickInlinePixelCanvases(state.timeMs);
  requestAnimationFrame(renderLoop);
}

init();
