'use strict';

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const inputs = { seek: $('#seek'), scene: $('#viewport'), baseline: $('#baseline'), sprite: $('#sprite') };
const variants = {
  touch: { number: '01', title: 'Toque 01', description: 'Os dois bits batem os punhos.', transition: 150, sprite: 'Dupla 01' },
  console: { number: '02', title: 'Ligar o escritório', description: 'Um agente liga o terminal.', transition: 310, sprite: 'Agente de perfil' },
  direct: { number: '03', title: 'Entrada direta', description: 'O mapa aparece logo de início.', transition: 200, sprite: 'Agente de frente' },
  original: { number: '00', title: 'Ecrã atual', description: 'Marca em ciclo e barra de espera.', transition: 500, sprite: 'Dupla 01' }
};
const scenarios = {
  fast: { ready: 80, label: '80 ms' },
  normal: { ready: 650, label: '650 ms' },
  slow: { ready: 2400, label: '2,4 s' },
  offline: { ready: Infinity, label: '8 s' }
};
const brandDurations = [900, 210, 110, 135, 100, 105, 900, 210, 110, 135, 100, 105];
const wordmarkBeat = { bitEnd: 54, buddiesEnd: 114, exit: 228, fadeStart: 48 };
const spriteImages = {};
const state = { variant: 'touch', case: 'normal', zoom: 2, t: 0, compared: false, playing: false, frame: 0, last: 0, wordmarkBeat: true };
const readyTime = () => scenarios[state.case].ready;
const limit = () => state.case === 'offline' ? 10600 : readyTime() + 700;
const clamp = (n, low = 0, high = 1) => Math.min(high, Math.max(low, n));
const hasWordmarkBeat = (kind) => kind === 'touch' && state.wordmarkBeat;
const transitionFor = (kind) => hasWordmarkBeat(kind) ? wordmarkBeat.exit : variants[kind].transition;
const beatAt = (kind, after) => !hasWordmarkBeat(kind) || after < 0 ? 'rest' :
  after < wordmarkBeat.bitEnd ? 'bit' : after < wordmarkBeat.buddiesEnd ? 'buddies' : 'rest';
const text = (node, value) => { if (node.textContent !== value) node.textContent = value; };
const canvasContext = (canvas) => {
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  return ctx;
};

function brandFrame(t) {
  let remainder = t % 3120;
  for (let i = 0; i < brandDurations.length; i++) {
    if (remainder < brandDurations[i]) return i;
    remainder -= brandDurations[i];
  }
  return 0;
}

function frameFor(kind, t, ready) {
  const isReady = t >= ready;
  const after = t - ready;
  if (kind === 'original') return brandFrame(t);
  if (kind === 'touch') return isReady && after < 120 ? 1 : 0;
  if (kind === 'console') {
    if (!isReady) return t % 1900 >= 1690 ? 1 : 2;
    return after < 60 ? 3 : after < 155 ? 4 : after < 215 ? 3 : after < 255 ? 2 : 0;
  }
  return !isReady && t % 1600 >= 1410 ? 1 : 0;
}

function nativeSprite(kind, frame, ctx, x = 0, y = 0) {
  if (kind === 'touch' || kind === 'original') {
    ctx.drawImage(spriteImages.brand, frame * 32, 0, 32, 32, x, y, 32, 32);
  } else if (kind === 'console') {
    ctx.drawImage(spriteImages.console, frame * 24, 0, 24, 34, x, y, 24, 34);
  } else {
    ctx.drawImage(spriteImages.cast, frame * 24, 4 * 34, 24, 34, x, y, 24, 34);
  }
}

function consoleScene(canvas, frame, power, signal, warning) {
  const ctx = canvasContext(canvas);
  const day = document.documentElement.dataset.theme === 'dia';
  const paint = (color, x, y, w, h) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); };
  const colors = day
    ? { wall: '#cfdee5', wall2: '#bcced9', ground: '#b0bfc9', beam: '#899dad', joint: '#9eafbc', glow: '#e5f5f7', shadow: '#91a5b1' }
    : { wall: '#293843', wall2: '#26343d', ground: '#304554', beam: '#151c1f', joint: '#293843', glow: '#34565c', shadow: '#223341' };
  const c = colors;
  paint(c.wall, 0, 0, 112, 64);
  paint(c.wall2, 0, 40, 112, 13);
  paint(c.ground, 0, 52, 112, 12);
  paint(c.beam, 0, 51, 112, 1);
  paint(c.beam, 0, 0, 112, 2);
  paint(c.joint, 26, 2, 1, 49);
  paint(c.joint, 91, 2, 1, 49);
  paint(c.joint, 0, 57, 112, 1);
  for (let x = 8; x < 111; x += 18) { paint(c.joint, x, 52, 1, 5); paint(c.joint, x + 7, 58, 1, 6); }
  paint(c.shadow, 24, 53, 65, 2);
  paint(c.shadow, 30, 55, 55, 1);
  // The wall clock and plant establish scale without moving the figure's foot anchor.
  paint(c.beam, 11, 12, 12, 12);
  paint('#4b6071', 12, 13, 10, 10);
  paint('#cfdee5', 13, 14, 8, 8);
  paint('#25333d', 16, 15, 1, 4);
  paint('#25333d', 16, 18, 3, 1);
  paint('#244740', 12, 36, 1, 9);
  paint('#507b62', 8, 37, 5, 2);
  paint('#6e9675', 13, 33, 3, 4);
  paint('#507b62', 14, 38, 4, 2);
  paint('#704b3b', 8, 44, 9, 6);
  paint('#ae785c', 8, 44, 9, 2);
  paint('#89664d', 10, 47, 5, 4);
  // Left edge is the real hand contact at x=57, y=40, not a floating cue.
  if (power) {
    paint(c.glow, 61, 12, 23, 3);
    paint(c.glow, 57, 15, 30, 19);
    paint(c.glow, 65, 34, 19, 3);
  }
  paint('#202a32', 55, 42, 33, 3);
  paint('#82949d', 55, 41, 32, 1);
  paint('#4b6071', 57, 45, 28, 8);
  paint('#25333d', 57, 45, 4, 9);
  paint('#25333d', 81, 45, 4, 9);
  paint('#6c8594', 62, 46, 18, 1);
  paint('#25333d', 69, 34, 5, 6);
  paint('#3b4d58', 65, 39, 12, 2);
  paint('#202a32', 57, 18, 29, 17);
  paint('#687eaa', 58, 19, 27, 15);
  paint('#25333d', 59, 20, 25, 13);
  paint(power ? '#31515a' : '#151c1f', 60, 21, 23, 11);
  if (power) {
    paint('#a9e9e9', 66, 23, 5, 7);
    paint('#31515a', 67, 24, 3, 5);
    paint('#a9e9e9', 74, 24, 2, 1);
    paint('#a9e9e9', 75, 23, 1, 7);
    paint('#a9e9e9', 74, 29, 3, 1);
  } else {
    paint('#4b6071', 65, 26, 12, 1);
    paint(warning ? '#e08b8c' : '#57929c', 65 + signal * 4, 26, 3, 1);
  }
  paint('#202a32', 56, 38, 5, 3);
  paint(power ? '#a9e9e9' : warning ? '#e08b8c' : '#857147', 57, 39, 3, 1);
  paint('#4b6071', 94, 19, 9, 13);
  paint('#25333d', 95, 20, 7, 11);
  paint('#a9e9e9', 97, 22, 3, 1);
  paint('#687eaa', 97, 25, 3, 1);
  paint('#687eaa', 97, 28, 3, 1);
  nativeSprite('console', frame, ctx, 34, 22);
}

const signals = '<span class="bit-signals" aria-hidden="true"><i></i><i></i><i></i></span>';
const spriteCanvas = '<canvas width="32" height="32" aria-hidden="true"></canvas>';
const office = '<div class="office" data-ready="false"><div class="office-map"></div><div class="office-header"><img src="assets/icon-32.png" width="22" height="22" alt=""> BitBuddies</div><div class="office-label"><i></i> Escritório ligado</div></div>';

function mount(pane, kind) {
  const original = '<div class="cover original"><div class="splash-content">' + spriteCanvas + '<div class="splash-title">BitBuddies</div><div class="slogan">Dois bits, um beat.</div><p class="status"></p><p class="status-detail" hidden></p><span class="bar" aria-hidden="true"><i></i></span></div></div>';
  const touch = '<div class="cover signature"><div class="splash-content"><div class="pixel-stage">' + spriteCanvas + '</div><div class="splash-title wordmark" role="img" aria-label="BitBuddies" data-beat="rest"><span class="wordmark-bit" aria-hidden="true">Bit</span><span class="wordmark-buddies" aria-hidden="true">Buddies</span></div><div class="slogan">Dois bits, um beat.</div><p class="status"></p><p class="status-detail" hidden></p>' + signals + '</div></div>';
  const console = '<div class="cover console"><div class="splash-content"><div class="scene-tag">BITBUDDIES / POSTO 01</div><canvas class="console-scene" width="112" height="64" aria-hidden="true"></canvas><div class="splash-title">Ligar o escritório</div><p class="status"></p><p class="status-detail" hidden></p>' + signals + '</div></div>';
  const direct = '<div class="connection-dock"><canvas width="24" height="34" aria-hidden="true"></canvas><div><b class="connecting-note">Ligação ao escritório</b><p class="status"></p><p class="status-detail" hidden></p></div>' + signals + '</div>';
  pane.innerHTML = office + '<span class="pane-chip">' + variants[kind].number + ' / ' + variants[kind].title + '</span>' + ({ original, touch, console, direct }[kind]);
  const canvas = $('canvas', pane);
  if (kind === 'original') { canvas.style.width = '64px'; canvas.style.height = '64px'; }
  return {
    kind, canvas, ctx: canvasContext(canvas), artKey: null, overlay: $('.cover, .connection-dock', pane),
    office: $('.office', pane), officeLabel: $('.office-label', pane), wordmark: $('.wordmark', pane),
    status: $('.status', pane), detail: $('.status-detail', pane), signals: $$('.bit-signals i', pane), bar: $('.bar i', pane)
  };
}

function renderPane(view, t, ready) {
  const { kind, office, officeLabel, overlay, canvas, ctx, status, detail, signals, bar } = view;
  const isReady = t >= ready;
  const after = t - ready;
  const warning = !isReady && t >= 8000;
  const split = transitionFor(kind);
  const frame = frameFor(kind, t, ready);
  const light = isReady && after >= 60;
  const signal = Math.floor(t / 250) % 3;
  const artKey = kind === 'console' ? [frame, light, signal, warning, document.documentElement.dataset.theme].join() : frame;
  if (view.artKey !== artKey) {
    view.artKey = artKey;
    if (kind === 'console') consoleScene(canvas, frame, light, signal, warning);
    else {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      nativeSprite(kind, frame, ctx);
    }
  }
  if (bar) bar.style.transform = 'translateX(' + (-30 + 126 * Math.floor((t % 1200) / (1200 / 11)) / 11) + 'px)';
  office.dataset.ready = String(isReady);
  officeLabel.hidden = !isReady;
  overlay.dataset.handoff = String(isReady);
  overlay.dataset.warning = String(warning);
  overlay.hidden = isReady && after >= split;
  let fade = !isReady ? 0 : clamp(after / split);
  if (kind === 'console' && isReady) fade = clamp((after - 92) / (split - 92));
  if (view.wordmark) {
    view.wordmark.dataset.beat = beatAt(kind, after);
    if (hasWordmarkBeat(kind) && isReady) fade = clamp((after - wordmarkBeat.fadeStart) / (split - wordmarkBeat.fadeStart));
  }
  overlay.style.opacity = String(1 - fade);
  if (kind === 'direct') overlay.style.transform = 'translate(-50%, ' + Math.round(14 * fade) + 'px)';
  text(status, isReady && kind !== 'original' ? 'Escritório ligado' : warning ? 'O servidor não respondeu.' : kind === 'direct' ? 'A ligar…' : 'A ligar ao escritório…');
  text(detail, 'A ligação continua a ser tentada.');
  detail.hidden = !warning;
  signals.forEach((lamp, i) => lamp.classList.toggle('on', isReady || (!warning && i === signal)));
}

let selection, baseline;

function render() {
  const { t, variant, zoom, playing } = state;
  const ready = readyTime();
  renderPane(selection, t, ready);
  if (state.compared) renderPane(baseline, t, ready);
  const frame = frameFor(variant, t, ready);
  const size = variant === 'original' || variant === 'touch' ? [32, 32] : [24, 34];
  const sample = inputs.sprite;
  const spriteKey = [variant, frame, zoom].join();
  if (sample.dataset.key !== spriteKey) {
    sample.dataset.key = spriteKey;
    [sample.width, sample.height] = size;
    sample.style.width = size[0] * zoom + 'px';
    sample.style.height = size[1] * zoom + 'px';
    nativeSprite(variant, frame, canvasContext(sample));
  }
  text($('#sprite-name'), variants[variant].sprite);
  text($('#sprite-size'), size.join(' × ') + ' px · ' + zoom + '×');
  text($('#sprite-pose'), (
    variant === 'console' ? ['Repouso', 'Piscar', 'A postos', 'Estender a mão', 'Premir'][frame] :
    variant === 'direct' ? ['Repouso', 'Piscar'][frame] :
    variant === 'original' ? 'Fotograma ' + (frame + 1) + '/12' : frame === 1 ? 'Contacto' : 'Repouso'
  ));
  const warning = state.case === 'offline' && t >= 8000;
  const transition = t >= ready && t - ready < transitionFor(variant);
  const beat = beatAt(variant, t - ready);
  text($('#phase'), warning ? 'Sem resposta' : beat === 'bit' ? 'Beat · Bit' : beat === 'buddies' ? 'Beat · Buddies' : transition ? 'Transição' : t >= ready ? 'Ligado' : 'A ligar');
  text($('#time'), (t / 1000).toFixed(2).replace('.', ',') + ' s');
  inputs.seek.value = String(Math.round(t));
  inputs.seek.setAttribute('aria-valuetext', $('#time').textContent);
  const play = $('#play');
  text(play, playing ? 'Ⅱ' : '▶');
  play.setAttribute('aria-label', playing ? 'Pausar' : 'Reproduzir');
  $('#prev').disabled = t <= 0;
  $('#next').disabled = t >= limit();
}

function syncControls() {
  const variant = variants[state.variant];
  const mark = state.case === 'offline' ? 8000 : readyTime();
  text($('#stage-title'), variant.number + ' / ' + variant.title);
  $('#compare').disabled = state.variant === 'original';
  $('.wordmark-option').hidden = state.variant !== 'touch';
  $('#compare').setAttribute('aria-pressed', String(state.compared));
  inputs.baseline.hidden = !state.compared;
  $('#viewports').classList.toggle('is-comparing', state.compared);
  inputs.seek.max = String(limit());
  $('#snapshot-tick').style.setProperty('--event', (100 * mark / limit()).toFixed(2) + '%');
  text($('#event-key'), state.case === 'offline' ? '▴ Aviso aos 8 s' : '▴ Primeiro estado aos ' + scenarios[state.case].label);
  for (const [selector, prop, key] of [['data-theme-button', 'themeButton', document.documentElement.dataset.theme], ['data-case', 'case', state.case], ['data-variant', 'variant', state.variant], ['data-zoom', 'zoom', String(state.zoom)]]) {
    $$('[' + selector + ']').forEach((btn) => btn.setAttribute('aria-pressed', String(btn.dataset[prop] === key)));
  }
}

function stop() {
  state.playing = false;
  cancelAnimationFrame(state.frame);
  state.last = 0;
}

function tick(now) {
  if (!state.playing) return;
  if (state.last) state.t = Math.min(limit(), state.t + now - state.last);
  state.last = now;
  if (state.t >= limit()) stop();
  else state.frame = requestAnimationFrame(tick);
  render();
}

function start(replay = false) {
  stop();
  if (replay || state.t >= limit()) state.t = 0;
  state.playing = true;
  state.frame = requestAnimationFrame(tick);
  render();
}

function phaseTimes(kind, ready, end) {
  const times = [];
  if (kind === 'original') {
    let t = 0, i = 0;
    while (t < end) { t += brandDurations[i++ % brandDurations.length]; times.push(t); }
  } else {
    for (let t = 0; t < Math.min(ready, end); t += 250) times.push(t);
    if (kind !== 'touch') {
      const blink = kind === 'console' ? 1690 : 1410, period = kind === 'console' ? 1900 : 1600;
      for (let t = blink; t < Math.min(ready, end); t += period) times.push(t, Math.min(ready, t + period - blink));
    }
  }
  const arrivals = kind === 'console' ? [0, 60, 92, 155, 215, 255, 310] :
    kind === 'touch' ? hasWordmarkBeat(kind) ? [0, wordmarkBeat.bitEnd, wordmarkBeat.buddiesEnd, 120, wordmarkBeat.exit] : [0, 60, 120, 150] :
    [0, variants[kind].transition / 2, variants[kind].transition];
  if (Number.isFinite(ready)) times.push(...arrivals.map((ms) => ready + ms));
  return times;
}

function step(direction) {
  stop();
  const ready = readyTime(), end = limit();
  const markers = [0, end, ...phaseTimes(state.variant, ready, end)];
  if (state.compared) markers.push(...phaseTimes('original', ready, end));
  if (!Number.isFinite(ready)) markers.push(8000);
  const steps = [...new Set(markers)].filter((t) => t <= end).sort((a, b) => a - b);
  state.t = direction > 0 ? (steps.find((t) => t > state.t + .5) ?? end) : (steps.findLast((t) => t < state.t - .5) ?? 0);
  render();
}

async function setup() {
  const sources = { brand: 'frames.png', console: 'console-gesture.png', cast: 'cast.png' };
  await Promise.all(Object.entries(sources).map(async ([name, file]) => {
    const img = new Image();
    img.src = 'assets/' + file;
    await img.decode();
    spriteImages[name] = img;
  }));
  for (const [key, variant] of Object.entries(variants)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'variant';
    button.dataset.variant = key;
    button.innerHTML = '<span class="variant-icon" aria-hidden="true">' + variant.number + '</span><span><b>' + variant.title + '</b><small>' + variant.description + '</small></span>';
    $('#variants').append(button);
    button.onclick = () => {
      if (state.variant === key) return;
      stop();
      state.t = 0;
      state.variant = key;
      if (key === 'original') state.compared = false;
      selection = mount(inputs.scene, key);
      syncControls();
      render();
    };
  }
  selection = mount(inputs.scene, state.variant);
  baseline = mount(inputs.baseline, 'original');
  $$('[data-theme-button]').forEach((btn) => btn.onclick = () => {
    document.documentElement.dataset.theme = btn.dataset.themeButton;
    syncControls();
    render();
  });
  $$('[data-case]').forEach((btn) => btn.onclick = () => {
    stop();
    state.case = btn.dataset.case;
    state.t = 0;
    syncControls();
    render();
  });
  $$('[data-zoom]').forEach((btn) => btn.onclick = () => {
    state.zoom = Number(btn.dataset.zoom);
    syncControls();
    render();
  });
  $('#compare').onclick = () => {
    state.compared = !state.compared;
    syncControls();
    render();
  };
  $('#wordmark-beat').onchange = (event) => {
    state.wordmarkBeat = event.currentTarget.checked;
    render();
  };
  $('#replay').onclick = () => start(true);
  $('#play').onclick = () => {
    if (state.playing) { stop(); render(); }
    else start();
  };
  $('#prev').onclick = () => step(-1);
  $('#next').onclick = () => step(1);
  inputs.seek.oninput = () => {
    stop();
    state.t = Number(inputs.seek.value);
    render();
  };
  syncControls();
  render();
}

setup().catch((error) => {
  console.error(error);
  inputs.scene.textContent = 'Não foi possível carregar os recursos locais da prévia.';
});
