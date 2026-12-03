(() => {
  'use strict';
  const W = 640, H = 320;
  const $ = id => document.getElementById(id);
  const canvas = $('map');
  const ctx = canvas.getContext('2d');
  const scene = document.querySelector('.scene');
  const stage = document.querySelector('.stage');
  const mini = $('mini');
  const miniCtx = mini.getContext('2d');
  const markerButtons = new Map();
  const placeButtons = new Map();
  const kitButtons = new Map(), blockPins = new Map();
  let mode = 'day', showPlan = false, interior = null, switching = false;
  let targetPlace = null, focusPlace = null;
  let statusKey = null, last = 0, lightLevel = 0;
  let signal = '01', signalUntil = 0, firstDeparture = true;
  let miniProjection = null, miniSignature = '', lastZoomLabel = '';
  const query = new URLSearchParams(location.search);
  let openingView = query.get('view') ?? 'map';

  function showLoadError() {
    $('status').textContent = 'Não foi possível carregar a prévia. Reabre-a com todos os ficheiros na mesma pasta.';
  }
  if (!window.CircuitMap || !window.CircuitActors || !window.CircuitMotion || !window.CircuitNetwork || !window.CircuitGrowth || !window.CircuitExtension || !window.CircuitStreetArt || !window.CircuitBlockArt || !window.CircuitBlockWorld || !window.CircuitLandscapeArt || !window.CircuitAmbience) {
    showLoadError();
    return;
  }

  const network = window.CircuitNetwork, { layout, base } = network;
  const { blocks } = network.all, { doors, places } = network.all.layout, { start } = layout;
  const script = network.growth, growthApi = window.CircuitGrowth;
  const growth = growthApi.create({
    total: script.length,
    initial: query.get('troco') === 'entroncamento' ? 1 : 0,
    canRewind(step) {
      return interior?.section !== script[step - 1].block.id && motion.routeFits(network.at(step - 1).layout.surfaces);
    },
    onCommit(level) {
      motion.refreshWalkable(network.at(level).layout.surfaces);
      statusKey = null;
      miniSignature = '';
    },
  });

  let growthFrame = growth.state();
  const activeModel = () => network.at(growthFrame.level);
  const isReady = id => script.findIndex(e => e.block.id === id) < growthFrame.level;
  const world = window.CircuitBlockWorld;
  const landscape = window.CircuitLandscape, effects = window.CircuitAmbience, clock = effects.clock();
  const daylight = window.CircuitMotion.daylight();
  const effectLayers = { water: true, birds: true, lights: true, life: true };
  const newDoor = layout.south.doors[0];

  const motion = window.CircuitMotion.create(canvas, {
    width: layout.width, height: layout.height, start, firstFrame: layout.west.art, surfaces: activeModel().layout.surfaces,
    active: () => !interior && !switching,
    use: () => interact(false),
    click(point, run) {
      if (isOverview()) {
        if (point.x >= 0 && point.x < layout.width && point.y >= 0 && point.y < layout.height) motion.focus(point, true);
        return;
      }
      const active = activeModel().layout;
      const door = active.doors.find(d => layout.contains(d.front, point.x, point.y));
      if (door) goTo(door, run);
      else if (active.canStep(point.x, point.y)) goTo(point, run);
    },
  });

  let player = motion.player;
  const isOverview = () => motion.zoomLevel <= motion.fitZoom * 1.15;

  window.CircuitR09 = {
    inspect: () => ({
      player: motion.player, route: motion.route.slice(), zoom: motion.zoomLevel,
      fitZoom: motion.fitZoom, signal, overview: isOverview(), zone: activeModel().layout.zone(motion.player).title,
      view: motion.view, mini: miniProjection, blocks: activeModel().blocks.length, doors: activeModel().layout.doors.length,
      growth: growth.state(), walkable: activeModel().layout.canStep(motion.player.x, motion.player.y),
      environment: { ...clock.state(), lightLevel, layers: { ...effectLayers } }
    }),
    screen: (x, y) => motion.screen(x, y),
  };

  /* ===== Inspector Drawer & Tabs ===== */
  const drawer = $('inspector-drawer');
  const drawerToggle = $('drawer-toggle');
  const setDrawer = open => {
    drawer.hidden = !open;
    drawerToggle.setAttribute('aria-expanded', String(open));
  };
  drawerToggle.addEventListener('click', () => setDrawer(drawer.hidden));
  $('drawer-close').addEventListener('click', () => setDrawer(false));

  const drawerTabs = [...document.querySelectorAll('.drawer-tab')];
  const drawerPanels = [...document.querySelectorAll('.drawer-panel')];
  for (const tab of drawerTabs) {
    tab.addEventListener('click', () => {
      const targetId = tab.getAttribute('aria-controls');
      for (const t of drawerTabs) t.setAttribute('aria-selected', String(t === tab));
      for (const p of drawerPanels) p.hidden = p.id !== targetId;
      if (targetId === 'panel-ambience') clockUi();
    });
  }

  /* ===== Collapsible Growth Dock & Dismissible Hint ===== */
  const growthDock = $('growth-dock');
  const growthCollapse = $('growth-collapse');
  growthCollapse.addEventListener('click', () => {
    const collapsed = growthDock.classList.toggle('is-collapsed');
    growthCollapse.setAttribute('aria-expanded', String(!collapsed));
    growthCollapse.textContent = collapsed ? '▴' : '▾';
    growthCollapse.title = collapsed ? 'Expandir simulação' : 'Recolher simulação';
  });

  $('hint-close').addEventListener('click', () => {
    $('hint-pill').hidden = true;
  });

  /* ===== Places & Blocks Setup ===== */
  for (const place of places) {
    const marker = document.createElement('button');
    marker.type = 'button';
    marker.className = 'marker';
    marker.dataset.id = place.id;
    marker.textContent = place.pin;
    marker.setAttribute('aria-label', 'Ir para ' + place.title);
    marker.title = 'Ir a pé até ' + place.title;
    marker.addEventListener('click', event => goTo(place, event.shiftKey));
    $('markers').append(marker);
    markerButtons.set(place.id, marker);

    if (!base.places.includes(place) && place.id !== 'bank') continue;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'place';
    button.dataset.id = place.id;
    const title = document.createElement('strong');
    title.textContent = place.title;
    const label = document.createElement('span');
    label.textContent = place.label;
    button.append(title, label);
    button.addEventListener('click', event => goTo(place, event.shiftKey));
    $('places').append(button);
    placeButtons.set(place.id, button);
  }

  function showBlock(block, instant = false) {
    if (interior || switching || !isReady(block.id)) return;
    for (const b of blocks) {
      kitButtons.get(b.id).setAttribute('aria-current', b === block);
      blockPins.get(b.id).setAttribute('aria-current', b === block);
    }
    $('kit-status').textContent = block.id.toUpperCase() + ' · ' + block.title + ' · ' + block.doors.length + ' escritórios. Escolhe uma porta no mapa para ir a pé.';
    motion.focus({ x: block.ox + block.width / 2, y: block.oy + block.height * .58 }, true, instant);
  }

  for (const b of blocks) {
    const key = b.id.toUpperCase(), button = document.createElement('button'), badge = document.createElement('span');
    const copy = document.createElement('span'), name = document.createElement('strong'), detail = document.createElement('small');
    button.type = 'button'; button.className = 'kit-card'; button.dataset.block = b.id;
    badge.textContent = key; badge.setAttribute('aria-hidden', 'true');
    name.textContent = b.title; detail.textContent = b.type + ' · ' + b.doors.length + ' escritórios';
    copy.append(name, detail); button.append(badge, copy);
    button.addEventListener('click', () => showBlock(b));
    $('kit-grid').append(button); kitButtons.set(b.id, button);

    const pin = document.createElement('button');
    pin.type = 'button'; pin.className = 'block-pin'; pin.dataset.block = b.id; pin.textContent = key;
    pin.setAttribute('aria-label', 'Aproximar bloco ' + key + ', ' + b.title);
    pin.title = b.title + ' · ' + b.doors.length + ' escritórios';
    pin.addEventListener('click', () => showBlock(b));
    $('block-pins').append(pin); blockPins.set(b.id, pin);
  }

  /* ===== Growth Simulation Dock Controls ===== */
  const growRoad = $('growth-road'), growJunction = $('growth-junction'), growFocus = $('growth-focus');
  const growTransport = $('growth-transport'), growTransportIcon = $('growth-transport-icon'), growTransportLabel = $('growth-transport-label');
  const growSeek = $('growth-seek'), growTime = $('growth-time');
  let growthKey = '', shownMs = -1;

  function setStepVisual(btn, stepNumber, state) {
    btn.dataset.state = state;
    const idx = btn.querySelector('.step-idx');
    if (idx) idx.textContent = state === 'done' ? '✓' : String(stepNumber);
  }

  function updateGrowthUi() {
    const s = growthFrame, event = script[s.step - 1];
    const phase = !event ? 'waiting' : !s.animating ? 'ready' : s.ms < 160 ? 'signal' : s.ms < 570 ? 'stone' : s.ms < 1275 ? 'buildings' : 'settle';
    const key = [s.level, s.step, s.playing, s.canReplay, phase, !!interior, switching].join(':');
    const controlLock = !!interior || switching, ready = !controlLock && !s.animating;

    if (key !== growthKey) {
      growthKey = key;

      // Clear stepper states instead of ambiguous grayed buttons
      const roadState = s.animating && s.step === 1 ? 'active' : s.level >= 1 ? 'done' : 'ready';
      const junctionState = s.animating && s.step === 2 ? 'active' : s.level >= 2 ? 'done' : s.level === 1 ? 'ready' : 'locked';

      growRoad.disabled = !ready || s.level !== 0;
      growJunction.disabled = !ready || s.level !== 1;
      setStepVisual(growRoad, 1, roadState);
      setStepVisual(growJunction, 2, junctionState);

      growFocus.disabled = controlLock;
      growSeek.disabled = controlLock || !s.canReplay;

      // Unified Play / Pause / Replay button
      if (s.animating) {
        growTransport.disabled = controlLock;
        growTransportIcon.textContent = s.playing ? '⏸' : '▶';
        growTransportLabel.textContent = s.playing ? 'Pausar' : 'Reproduzir';
        growTransport.dataset.mode = 'toggle';
      } else if (s.canReplay) {
        growTransport.disabled = controlLock;
        growTransportIcon.textContent = '↺';
        growTransportLabel.textContent = 'Rever';
        growTransport.dataset.mode = 'replay';
      } else {
        growTransport.disabled = true;
        growTransportIcon.textContent = '▶';
        growTransportLabel.textContent = 'Reproduzir';
        growTransport.dataset.mode = 'idle';
      }

      const label = {
        waiting: s.level === 1 ? 'O entroncamento liga-se à rua das Forjas.' : 'A rua das Forjas liga-se ao pátio das Bobinas.',
        signal: 'A marcar o ponto de encaixe…',
        stone: 'O pavimento avança a partir da rua existente…',
        buildings: 'As fachadas ganham forma junto às novas portas…',
        settle: 'A concluir a ligação…',
        ready: event?.block.title + ' · ' + event?.block.doors.length + ' escritórios acessíveis.' + (!s.canReplay ? ' Sai do troço para rever.' : ''),
      };
      $('growth-status').textContent = label[phase];

      for (const b of blocks) {
        kitButtons.get(b.id).disabled = !isReady(b.id);
        blockPins.get(b.id).classList.toggle('is-growth-highlight', Boolean(event && b.id === event.block.id));
      }
      $('drawer-count').textContent = String(activeModel().blocks.length);
    }

    const tick = Math.round(s.ms / 10) * 10;
    if (tick !== shownMs) {
      shownMs = tick;
      growSeek.value = String(tick);
      const cur = (tick / 1000).toFixed(2).replace('.', ',');
      const text = cur + ' s / 1,50 s';
      growTime.textContent = text;
      growSeek.setAttribute('aria-valuetext', cur + ' segundos de 1,50');
    }
  }

  function changeGrowth(action) {
    if (interior || switching) return;
    action();
    growthFrame = growth.state();
    updateGrowthUi();
  }

  growRoad.addEventListener('click', () => changeGrowth(() => growth.begin(1)));
  growJunction.addEventListener('click', () => changeGrowth(() => growth.begin(2)));
  growTransport.addEventListener('click', () => {
    if (growTransport.dataset.mode === 'toggle') changeGrowth(() => growth.toggle());
    else if (growTransport.dataset.mode === 'replay') changeGrowth(() => growth.seek(0, true));
  });
  growSeek.addEventListener('input', () => changeGrowth(() => growth.seek(growSeek.valueAsNumber)));

  // Segmented speed chips for growth
  const growthSpeedButtons = [...$('growth-speed-chips').querySelectorAll('.speed-chip')];
  for (const btn of growthSpeedButtons) {
    btn.addEventListener('click', () => {
      for (const b of growthSpeedButtons) b.setAttribute('aria-pressed', String(b === btn));
      growth.rate(Number(btn.dataset.rate));
    });
  }

  growFocus.addEventListener('click', () => {
    const event = script[(growthFrame.animating ? growthFrame.step : Math.min(growthFrame.level + 1, script.length)) - 1];
    motion.focus({ x: event.port.x + (event.direction === 'east' ? 48 : 0), y: event.port.y - (event.direction === 'east' ? 4 : 150) }, true);
  });

  /* ===== Labels, Theme & Ambience ===== */
  const labels = [
    { id: 'core', text: 'Núcleo', x: 395, y: 117 },
  ].map(item => {
    const node = document.createElement('span');
    node.className = 'map-label';
    node.dataset.id = item.id;
    node.textContent = item.text;
    $('map-labels').append(node);
    return { ...item, node };
  });

  for (const button of [$('day'), $('night')]) {
    button.addEventListener('click', () => {
      mode = button.dataset.mode;
      document.documentElement.dataset.mode = mode;
      $('day').setAttribute('aria-pressed', String(mode === 'day'));
      $('night').setAttribute('aria-pressed', String(mode === 'night'));
    });
  }
  if (query.get('theme') === 'night') $('night').click();

  let displayedTime = -1;
  function clockUi() {
    const state = clock.state(), tenth = Math.floor(state.ms / 100);
    $('amb-play').textContent = state.playing ? 'Pausar' : 'Reproduzir';
    if (tenth === displayedTime) return;
    displayedTime = tenth;
    $('amb-seek').value = String(tenth / 10);
    $('amb-time').textContent = (tenth / 10).toFixed(1).replace('.', ',') + ' s';
  }
  $('amb-play').addEventListener('click', () => { clock.toggle(); clockUi(); });
  $('amb-replay').addEventListener('click', () => { clock.replay(); clockUi(); });
  $('amb-seek').addEventListener('input', () => {
    const instant = $('amb-seek').valueAsNumber;
    if (clock.state().playing) clock.toggle();
    clock.seek(instant); clockUi();
  });

  const ambSpeedButtons = [...$('amb-speed-chips').querySelectorAll('.speed-chip')];
  for (const btn of ambSpeedButtons) {
    btn.addEventListener('click', () => {
      for (const b of ambSpeedButtons) b.setAttribute('aria-pressed', String(b === btn));
      clock.rate(Number(btn.dataset.rate));
    });
  }

  $('amb-bank').addEventListener('click', () => { if (!interior && !switching) motion.focus({ x: 523, y: 806 }, true); });
  for (const name of Object.keys(effectLayers)) {
    const input = $('amb-' + name);
    input.addEventListener('change', () => { effectLayers[name] = input.checked; });
  }

  /* ===== Map Viewport Controls ===== */
  $('plan').addEventListener('click', () => {
    showPlan = !showPlan;
    $('plan').setAttribute('aria-pressed', String(showPlan));
  });
  $('action').addEventListener('click', () => interact(true));
  $('zoom-out').addEventListener('click', () => motion.zoom(-1));
  $('zoom-in').addEventListener('click', () => motion.zoom(1));
  $('zoom-fit').addEventListener('click', () => motion.fit());
  $('locate').addEventListener('click', () => motion.recenter());
  $('locate-chip').addEventListener('click', () => {
    if (interior || switching) return;
    if (isOverview()) motion.focus(player, true);
    else motion.recenter();
  });

  $('quick-map').addEventListener('click', event => {
    if (interior || switching || !miniProjection) return;
    if (event.detail === 0) { motion.fit(); return; }
    const r = mini.getBoundingClientRect(), m = miniProjection;
    const x = ((event.clientX - r.left) * mini.width / r.width - m.x) / m.k;
    const y = ((event.clientY - r.top) * mini.height / r.height - m.y) / m.k;
    if (x >= 0 && x < layout.width && y >= 0 && y < layout.height) motion.focus({ x, y });
  });

  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  function goTo(point, run = false) {
    if (interior || switching || (point.id && !isReady(point.section))) return;
    if (!motion.walk(point, run)) return;
    firstDeparture = false;
    $('entry-call').hidden = true;
    targetPlace = point.id ? point : null;
  }

  window.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !event.repeat) {
      if (interior) {
        event.preventDefault();
        interact(false);
      } else if (!drawer.hidden) {
        event.preventDefault();
        setDrawer(false);
      }
    }
  });

  function nearby() {
    return activeModel().layout.places.find(p => distance(p, player) <= (p.kind === 'meeting' ? 16 : 32)) ?? null;
  }

  function updateUi() {
    focusPlace = interior ? null : nearby();
    const highlighted = focusPlace ?? targetPlace;
    const active = activeModel(), zone = active.layout.zone(player);
    const overview = !interior && isOverview();
    const v = motion.view;
    const cameraBlock = overview || interior ? null : active.blockAt(v.x + v.w / 2, v.y + v.h / 2);
    const cameraBank = !overview && !interior && !cameraBlock && v.x + v.w / 2 < 680 && v.y + v.h / 2 >= 628;
    const frontier = !overview && !interior && !cameraBlock && v.x + v.w * .72 >= script[0].port.x;

    // Live zoom readout
    const zoomLabel = interior ? 'Int.' : overview ? 'Geral' : Math.round(motion.zoomLevel * 100) + '%';
    if (zoomLabel !== lastZoomLabel) {
      lastZoomLabel = zoomLabel;
      $('zoom-readout').textContent = zoomLabel;
    }

    const next = [interior?.id, highlighted?.id, focusPlace?.id, firstDeparture ? 'first' : '', switching ? 'pending' : '', zone.title, overview, cameraBlock?.id, cameraBank, frontier, active.level].join('|');
    if (statusKey === next) return;
    statusKey = next;

    for (const p of places) {
      markerButtons.get(p.id).setAttribute('aria-current', p === highlighted);
      placeButtons.get(p.id)?.setAttribute('aria-current', p === highlighted);
    }

    scene.dataset.scene = interior ? 'interior' : 'street';
    scene.dataset.growthView = String(Boolean(frontier || cameraBlock && script.some(e => e.block.id === cameraBlock.id)));
    $('places').hidden = Boolean(interior);
    $('street-hints').hidden = Boolean(interior) || overview;
    $('overview-hints').hidden = !overview;
    $('interior-hints').hidden = !interior;
    $('plan').disabled = Boolean(interior);
    $('locate-chip').disabled = Boolean(interior);
    for (const id of ['zoom-out', 'zoom-in', 'zoom-fit']) $(id).disabled = Boolean(interior);
    $('zoom-fit').setAttribute('aria-pressed', String(overview));

    $('scene-title').textContent = interior?.title ?? (overview ? 'Vista geral do Circuit' : cameraBank ? landscape.bank.title :
      frontier ? 'Frente de expansão' : cameraBlock?.title ?? zone.title);
    $('scene-tag').textContent = interior?.kind === 'open' ? 'Visita · só de leitura' : interior ? 'Vista de demonstração'
      : overview ? active.blocks.length + ' blocos · ' + active.layout.doors.length + ' escritórios'
        : cameraBank ? 'Passeio ribeirinho' : cameraBlock ? 'Bloco ' + cameraBlock.id.toUpperCase() + ' · ' + cameraBlock.doors.length + ' escritórios' :
          frontier ? 'Pátio das Bobinas · limite leste' : 'Mapa de demonstração';
    $('status-caption').textContent = interior ? 'No interior' : 'Agora';

    const button = $('action');
    button.disabled = switching;
    if (interior) {
      $('map').setAttribute('aria-label', interior.title + '. Usa Esc ou o botão Voltar à rua para sair.');
      $('status').textContent = interior.kind === 'open' ? 'Podes ver os agentes de demonstração. O escritório é só de leitura.' : 'Este é o teu escritório de demonstração. Sai para voltar ao Circuit.';
      button.textContent = 'Voltar à rua';
      return;
    }
    $('map').setAttribute('aria-label', overview
      ? 'Vista geral. Toca no mapa para aproximar a câmara. Seleciona uma porta para ir até lá a pé.'
      : 'BitBuddies Circuit. Usa as setas para andar e E para interagir junto de uma porta.');
    if (focusPlace?.kind === 'closed') {
      $('status').textContent = focusPlace.title + ' está fechada a visitas. Podes continuar a passear.';
      button.textContent = 'Fechado';
      button.disabled = true;
    } else if (focusPlace?.kind === 'meeting') {
      $('status').textContent = focusPlace.id === 'bank' ? 'Miradouro. A corrente passa abaixo do passeio.' : 'Ponto de encontro. Há espaço para parar sem bloquear o passeio.';
      button.textContent = 'Na rua';
      button.disabled = true;
    } else if (focusPlace) {
      $('status').textContent = focusPlace.kind === 'home' ? 'Estás à porta do teu escritório.' : focusPlace.title + ' aceita visitas.';
      button.textContent = focusPlace.kind === 'open' ? 'Visitar' : 'Entrar';
    } else if (highlighted) {
      $('status').textContent = 'A caminho · ' + highlighted.title;
      button.textContent = 'A andar';
      button.disabled = true;
    } else {
      $('status').textContent = firstDeparture ? 'Chegaste à Rua-oficina. Os blocos ligam-se depois da rua do Rui.'
        : zone === layout.passage ? 'A passagem liga o núcleo aos novos troços.'
          : 'Escolhe uma porta ou continua a explorar o Circuit.';
      button.textContent = zone === layout.south || zone.doors?.some(door => door.owner) ? 'Ir à Rua-oficina' : 'Ir à rua do Rui';
    }
  }

  function interact(allowShortcut) {
    if (switching) return;
    if (interior) {
      const previous = interior;
      transition(null, previous);
    } else if (focusPlace && (focusPlace.kind === 'open' || focusPlace.kind === 'home')) {
      transition(focusPlace, focusPlace);
    } else if (allowShortcut && !focusPlace) {
      const zone = activeModel().layout.zone(player);
      goTo(zone === layout.south || zone.doors?.some(door => door.owner) ? doors[0] : newDoor);
    }
  }

  function transition(next, threshold) {
    switching = true;
    targetPlace = null;
    motion.stop();
    scene.classList.add('is-switching');
    updateUi();
    setTimeout(() => {
      interior = next;
      motion.correct({ x: threshold.x, y: threshold.y + (next ? 0 : 7) }, next ? 'up' : 'down');
      player = motion.player;
      if (!next) {
        signal = '10';
        signalUntil = performance.now() + 1800;
      }
      updateUi();
      scene.classList.remove('is-switching');
      setTimeout(() => { switching = false; updateUi(); canvas.focus({ preventScroll: true }); }, 145);
    }, 140);
  }

  function rect(x, y, w, h, color) {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x), Math.round(y), w, h);
  }

  function pixelLabel(text, x, y, color, size = 10) {
    ctx.font = size + 'px Jersey, monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  function drawPlan() {
    ctx.save();
    ctx.fillStyle = '#14252fc9';
    ctx.fillRect(0, 0, layout.width, layout.height);
    ctx.strokeStyle = '#a9e9e9';
    ctx.lineWidth = 1;
    const active = activeModel().layout;
    for (const surface of active.surfaces) {
      rect(surface.x, surface.y, surface.w, surface.h, '#4b6879');
      ctx.strokeRect(surface.x + .5, surface.y + .5, surface.w - 1, surface.h - 1);
    }
    ctx.setLineDash([3, 3]);
    const line = (x, y, xx, yy) => {
      ctx.beginPath();
      ctx.moveTo(x + .5, y + .5);
      ctx.lineTo(xx + .5, yy + .5);
      ctx.stroke();
    };
    line(38, 248, 624, 248);
    const spine = layout.passage.spine;
    for (let i = 1; i < spine.length; i++) line(spine[i - 1].x, spine[i - 1].y, spine[i].x, spine[i].y);
    for (const door of base.doors) line(door.x, door.section === 'west' ? 248 : 488, door.x, door.y);
    ctx.setLineDash([]);
    for (const door of active.doors) {
      rect(door.x - 3, door.y - 3, 7, 7, '#a9e9e9');
      if (!isOverview() || !door.owner) pixelLabel('PORTA', door.x, door.y + 24, '#f2fbff');
    }
    rect(394, 241, 7, 7, '#a9e9e9');
    pixelLabel('ENCONTRO', 397, 264, '#f2fbff');
    pixelLabel('PASSEIO DA RUA-OFICINA', 250, 276, '#a9e9e9', 12);
    pixelLabel('PASSAGEM PEDONAL', 712, 370, '#a9e9e9', 12);
    pixelLabel('PASSEIO DO NOVO TROÇO', 530, 516, '#a9e9e9', 12);
    ctx.restore();
  }

  function drawRoute() {
    const goal = motion.route.at(-1);
    if (!goal) return;
    if (showPlan || isOverview()) {
      const path = motion.route;
      const from = path.reduce((best, point, index) => distance(player, point) < distance(player, path[best]) ? index : best, 0);
      ctx.save();
      ctx.strokeStyle = showPlan ? '#e5fbfb' : mode === 'night' ? '#a9e9e9' : '#287783';
      const zoom = motion.zoomLevel;
      ctx.lineWidth = isOverview() ? 2 / zoom : 1;
      ctx.setLineDash(isOverview() ? [4 / zoom, 5 / zoom] : [4, 5]);
      ctx.beginPath(); ctx.moveTo(player.x, player.y);
      for (let i = from; i < path.length; i++) ctx.lineTo(path[i].x, path[i].y);
      ctx.stroke();
      ctx.restore();
    }
    rect(goal.x - 4, goal.y - 1, 9, 3, '#151c1f');
    rect(goal.x - 3, goal.y, 7, 1, '#a9e9e9');
  }

  function drawOverviewHighlights(time) {
    const zoom = motion.zoomLevel;
    const pulse = 0.5 + 0.5 * Math.sin(time / 420);

    // Highlight active/latest growth block on the overview map so status text connects visually
    if (growthFrame.step > 0) {
      const event = script[growthFrame.step - 1];
      const b = event?.block;
      if (b) {
        const pad = 10 / zoom;
        const x = b.ox - pad, y = b.oy - pad, w = b.width + pad * 2, h = b.height + pad * 2;
        ctx.save();
        ctx.strokeStyle = mode === 'night'
          ? `rgba(169,233,233,${0.55 + pulse * 0.35})`
          : `rgba(21,96,108,${0.55 + pulse * 0.35})`;
        ctx.lineWidth = 2.2 / zoom;
        ctx.setLineDash([7 / zoom, 5 / zoom]);
        ctx.strokeRect(x, y, w, h);

        // Crisp Gelo corner brackets
        const c = 14 / zoom;
        ctx.setLineDash([]);
        ctx.strokeStyle = '#A9E9E9';
        ctx.lineWidth = 2.8 / zoom;
        ctx.beginPath();
        ctx.moveTo(x, y + c); ctx.lineTo(x, y); ctx.lineTo(x + c, y);
        ctx.moveTo(x + w - c, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + c);
        ctx.moveTo(x, y + h - c); ctx.lineTo(x, y + h); ctx.lineTo(x + c, y + h);
        ctx.moveTo(x + w - c, y + h); ctx.lineTo(x + w, y + h); ctx.lineTo(x + w, y + h - c);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Pulsing radar ring around player ("Ponto Gelo · tu")
    const ringPhase = (time % 1800) / 1800;
    const ringRadius = (5 + ringPhase * 13) / zoom;
    ctx.save();
    ctx.beginPath();
    ctx.arc(player.x, player.y, ringRadius, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(169,233,233,${(1 - ringPhase) * 0.85})`;
    ctx.lineWidth = 2.2 / zoom;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(player.x, player.y, 4.5 / zoom, 0, Math.PI * 2);
    ctx.fillStyle = '#a9e9e9';
    ctx.fill();
    ctx.strokeStyle = '#172d38';
    ctx.lineWidth = 2 / zoom;
    ctx.stroke();
    ctx.restore();
  }

  function drawStreet(time) {
    const overview = isOverview();
    const view = overview ? 'overview' : 'detail';
    if (stage.dataset.view !== view) { stage.dataset.view = view; scene.dataset.view = view; }
    if (signal === '10' && time >= signalUntil) signal = '01';
    ctx.imageSmoothingEnabled = false;
    const vista = motion.view;
    function paintTheme(theme, alpha) {
      ctx.globalAlpha = alpha;
      if (overview) world.drawOverview(ctx, theme, growthFrame);
      else world.drawTown(ctx, theme, signal, vista, growthFrame);
      ctx.globalAlpha = 1;
    }
    if (lightLevel < 1) paintTheme('day', 1);
    if (lightLevel > 0) paintTheme('night', lightLevel);
    const ambient = { time: clock.state().ms, night: lightLevel, width: layout.width, view: vista, overview, fixtures: activeModel().fixtures };
    if (effectLayers.water) effects.water(ctx, ambient);
    if (effectLayers.lights) effects.lights(ctx, ambient);
    if (effectLayers.life && window.CircuitBlockArt?.drawLife) {
      const lifeTheme = lightLevel > 0.5 ? 'night' : 'day';
      const seen = motion.view;
      for (const b of activeModel().blocks) {
        if (!overview && (b.ox > seen.x + seen.w || b.ox + b.width < seen.x || b.oy > seen.y + seen.h || b.oy + b.height < seen.y)) continue;
        ctx.save();
        ctx.translate(b.ox, b.oy);
        window.CircuitBlockArt.drawLife(ctx, b, lifeTheme, time, overview);
        ctx.restore();
      }
    }
    if (showPlan) drawPlan();
    drawRoute();
    if (overview) {
      if (effectLayers.birds) effects.birds(ctx, ambient);
      drawOverviewHighlights(time);
      return;
    }
    const companion = window.CircuitMotion.demoPeer(time);
    const figures = [
      { ...player, avatar: 0, phase: player.animT, pose: player.moving ? (player.running ? 'run' : 'walk') : 'stand', own: true },
      { ...companion, avatar: 1, phase: time, pose: 'walk' },
      { x: 420, y: 249, dir: 'left', avatar: 2, phase: time, pose: 'stand' },
    ];
    for (const id of ['a', 'b', 'd', 'f', 'g', 'i', 'k', 'l']) {
      const b = activeModel().blocks.find(item => item.id === id);
      if (!b) continue;
      const seen = motion.view;
      if (b.ox > seen.x + seen.w || b.ox + b.width < seen.x || b.oy > seen.y + seen.h || b.oy + b.height < seen.y) continue;
      const peer = window.CircuitMotion.demoPeer(time + b.index * 1750);
      const strollX = b.ox + 54 + (peer.x - 176) * .52;
      figures.push({ x: strollX, y: b.oy + 166 + (b.index % 2) * 8, dir: peer.dir, avatar: b.index % 3 + 1, phase: time + b.index * 300, pose: 'walk' });
      if (b.index % 2 === 1 && b.doors[0]) {
        const door = b.doors[0];
        figures.push({ x: door.x + 18, y: b.oy + 148, dir: 'left', avatar: (b.index + 1) % 3 + 1, phase: time, pose: 'stand' });
      }
    }
    figures.sort((a, b) => a.y - b.y);
    for (const figure of figures) {
      const { x, y } = figure;
      rect(x - 7, y - 2, 14, 3, '#0f1b2666');
      if (figure.own) {
        rect(x - 6, y + 1, 13, 1, '#151c1f');
        rect(x - 6, y + 2, 13, 2, '#a9e9e9');
      }
      window.CircuitActors.draw(ctx, figure.avatar, x, y, figure.dir, figure.pose, figure.phase);
    }
    if (effectLayers.birds) effects.birds(ctx, ambient);
  }

  function drawMini() {
    if (isOverview()) return;
    const v = motion.view;
    const s = growthFrame;
    const signature = [mode, Math.round(v.x), Math.round(v.y), Math.round(v.w), Math.round(v.h), Math.round(player.x), Math.round(player.y),
      s.level, s.step, Math.round(s.ms / 30), Math.round(s.after / 40)].join(':');
    if (signature === miniSignature) return;
    miniSignature = signature;
    miniProjection = world.mini(miniCtx, mode, v, player, s);
  }

  function drawOffice(time) {
    const day = mode === 'day';
    const wall = interior === newDoor ? (day ? '#adc9bb' : '#38574f') : (day ? '#adc1c9' : '#3a505e');
    const edge = day ? '#6d8693' : '#223541';
    rect(0, 0, W, H, day ? '#8ba5b2' : '#263944');
    rect(60, 35, 520, 262, '#182733');
    rect(63, 38, 514, 256, edge);
    rect(72, 48, 496, 230, day ? '#bdac91' : '#695b54');
    for (let row = 0; row < 17; row++) {
      for (let col = 0; col < 25; col++) {
        const x = 74 + col * 19;
        const y = 124 + row * 9;
        const textures = day ? ['#c5b196', '#d2bda0', '#cbb89c'] : ['#6b5b51', '#755f51', '#816d5f'];
        rect(x, y, 18, 8, textures[(row * 17 + col * 53 + row * col) % 3]);
      }
    }
    rect(72, 48, 496, 75, wall);
    rect(72, 116, 496, 6, edge);
    rect(72, 48, 496, 2, '#e1edf080');
    for (const x of [105, 238, 371]) {
      rect(x, 57, 105, 43, edge);
      rect(x + 3, 59, 99, 38, day ? '#739da8' : '#162833');
      rect(x + 7, 63, 90, 29, day ? '#c1e3e3' : '#345260');
      rect(x + 49, 59, 4, 38, edge);
      rect(x, 97, 105, 4, day ? '#e2e8e4' : '#587178');
      rect(x + 10, 78, 35, 14, day ? '#a4c5c6' : '#293f47');
      rect(x + 69, 82, 16, 10, day ? '#9eb6b5' : '#304e59');
    }
    const desk = (x, y, member, sitting) => {
      rect(x - 6, y + 17, 103, 9, '#1b283348');
      rect(x + 3, y + 4, 5, 23, '#33454c');
      rect(x + 83, y + 4, 6, 23, '#33454c');
      window.CircuitActors.draw(ctx, member, x + 47, y + 1, 'down', sitting ? 'type' : 'stand', time);
      rect(x, y, 92, 12, day ? '#60818a' : '#47616a');
      rect(x, y - 2, 92, 10, day ? '#b9cbc6' : '#779294');
      rect(x + 26, y - 7, 19, 10, '#293a45');
      rect(x + 28, y - 5, 14, 6, '#a9e9e9');
      rect(x + 62, y, 8, 5, '#d7aa69');
    };
    desk(111, 158, 1, true);
    desk(415, 158, 3, false);
    rect(250, 220, 141, 45, day ? '#7f9da3' : '#425e6a');
    rect(257, 226, 127, 33, day ? '#8fadb4' : '#506c79');
    rect(70, 273, 499, 7, edge);
    rect(302, 269, 37, 12, '#a9e9e9');
    rect(306, 281, 29, 6, '#456470');
    window.CircuitActors.draw(ctx, 0, 321, 258, 'up', 'stand', time);
    rect(302, 294, 37, 15, '#293e49');
    pixelLabel('SAÍDA', 321, 305, '#f2fbff', 14);
  }

  function positionMarkers() {
    const overview = isOverview();
    const position = (node, x, y) => {
      const point = motion.screen(x, y);
      node.style.setProperty('--x', Math.round(point.x) + 'px');
      node.style.setProperty('--y', Math.round(point.y) + 'px');
      return point;
    };
    for (const place of places) {
      const marker = markerButtons.get(place.id);
      const y = overview
        ? (place.id === 'rui' ? place.y - 48 : place.y - 34)
        : place.y - (place.kind === 'meeting' ? 27 : place.owner ? 39 : 59);
      const point = position(marker, place.x, y);
      const hideInOverview = overview && !['home', 'rui'].includes(place.id);
      if (overview && !hideInOverview) marker.textContent = place.id === 'home' ? 'Casa' : 'Rui';
      else if (marker.textContent !== place.pin) marker.textContent = place.pin;
      marker.hidden = !isReady(place.section) || hideInOverview || point.x < 32 || point.y < 14 || point.x > canvas.clientWidth - 32 || point.y > canvas.clientHeight - 14;
    }
    if (overview) {
      for (const item of labels) position(item.node, item.x, item.y);
      for (const b of blocks) {
        const pin = blockPins.get(b.id);
        const point = position(pin, b.ox + b.width / 2, b.oy + b.height * .53);
        pin.hidden = !isReady(b.id) || point.x < 15 || point.x > canvas.clientWidth - 15 || point.y < 15 || point.y > canvas.clientHeight - 15;
      }
    }
    const entry = motion.screen(23, 256);
    $('entry-call').style.left = Math.round(entry.x) + 'px';
    $('entry-call').style.top = Math.round(entry.y) + 'px';
  }

  function frame(time) {
    const delta = last ? Math.min(.1, Math.max(0, (time - last) / 1000)) : 1 / 60;
    last = time;
    const byKey = motion.update(delta);
    growth.tick(delta * 1000);
    growthFrame = growth.state();
    updateGrowthUi();

    if (openingView === 'map') motion.fit(true);
    if (openingView === 'crescimento') {
      if (canvas.clientWidth < 600) motion.focus({ x: 2520, y: growthFrame.level ? 280 : 480 }, true, true);
      else { motion.focus({ x: 2480, y: 347 }, true, true); motion.zoom(-1); }
    }
    if (openingView === 'nucleo') motion.focus({ x: 510, y: 256 }, true, true);
    if (openingView === 'rui') motion.focus({ x: 620, y: 465 }, true, true);
    if (openingView === 'rio') motion.focus({ x: 523, y: 806 }, true, true);
    if (openingView === 'ligacao') {
      motion.focus({ x: 816, y: 487 }, true, true);
      motion.zoom(-1);
    }
    if (openingView === 'transicao') {
      motion.focus({ x: 853, y: 318 }, true, true);
      motion.zoom(-1);
    }
    if (openingView && blocks.some(b => b.id === openingView)) showBlock(blocks.find(b => b.id === openingView), true);
    openingView = null;

    player = motion.player;
    clock.tick(delta * 1000);
    lightLevel = daylight(time, mode);
    if (!drawer.hidden && !$('panel-ambience').hidden) clockUi();
    if (!motion.hasPath) targetPlace = null;
    if (byKey) { firstDeparture = false; $('entry-call').hidden = true; }

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const { scale, ox, oy } = motion.transform(Boolean(interior));
    ctx.setTransform(scale, 0, 0, scale, ox, oy);
    ctx.imageSmoothingEnabled = false;
    if (interior) drawOffice(time);
    else { drawStreet(time); positionMarkers(); drawMini(); }
    updateUi();
    requestAnimationFrame(frame);
  }
  window.CircuitActors.ready.then(() => requestAnimationFrame(frame), showLoadError);
})();
