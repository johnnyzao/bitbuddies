'use strict';
const CIRCUIT_FRAME_VERSION = 1;
const CIRCUIT_POLL_MS = 200;
const CIRCUIT_HOSTED_SNAPSHOT_GRACE_MS = 2000;

window.CircuitScene = { timing(hostedStreet) {
  // At 96 px/s, 320 ms stays below the authority's 32 px per-frame limit.
  return {
    movementWindow: hostedStreet ? .32 : .23,
    pollDelay: (connected, elapsed) => Math.max(connected && hostedStreet ? 20 : 80,
      (connected ? CIRCUIT_POLL_MS : 600) - elapsed),
    peerDuration: interval => hostedStreet ? Math.min(320, Math.max(CIRCUIT_POLL_MS, interval)) : CIRCUIT_POLL_MS,
    retainSnapshot: (connected, age) => hostedStreet && connected && age < CIRCUIT_HOSTED_SNAPSHOT_GRACE_MS,
  };
}, validSnapshot(data, knownAddresses, initialOffices) {
  if (data?.v !== CIRCUIT_FRAME_VERSION || initialOffices !== 11 || knownAddresses.size !== 100 ||
      !Array.isArray(data.offices) || data.offices.length > knownAddresses.size ||
      !Array.isArray(data.peers) || typeof data.corrected !== 'boolean') return false;
  const interiorPeers = data.interiorPeers ?? [];
  if (!Array.isArray(interiorPeers) || data.peers.length + interiorPeers.length >= knownAddresses.size) return false;
  const positionsMatch = p => Number.isFinite(p?.x) && Number.isFinite(p.y) &&
    ['up', 'down', 'left', 'right'].includes(p.dir) && typeof p.moving === 'boolean';
  const offices = new Map(), assigned = new Set();
  for (const row of data.offices) {
    if (typeof row?.id !== 'string' || offices.has(row.id) || !knownAddresses.has(row.addressId) || assigned.has(row.addressId)) return false;
    offices.set(row.id, row.addressId);
    assigned.add(row.addressId);
  }
  if (!data.self || !offices.has(data.self.id) || offices.get(data.self.id) !== data.self.addressId || !positionsMatch(data.self.position)) return false;
  if (data.visit && (!offices.has(data.visit.officeId) || offices.get(data.visit.officeId) !== data.visit.addressId)) return false;
  const seen = new Set([data.self.id]);
  for (const row of [...data.peers, ...interiorPeers]) {
    if (!offices.has(row?.id) || seen.has(row.id) || !positionsMatch(row.position)) return false;
    seen.add(row.id);
  }
  return true;
}, mount(root, options = {}) {
  const $ = id => root.getElementById(id);
  const canvas = $('map'), ctx = canvas.getContext('2d');
  const browserStreet = Boolean(options.hostedStreet || options.publicWorld);
  const scene = root.querySelector('.scene'), stage = root.querySelector('.stage');
  const doorTarget = $('door-target'), doorArt = window.CircuitDoorArt;
  const doorAges = new Map();
  let doorPlacement = '';
  const modeRoot = root instanceof Document ? root.documentElement : root.host;
  const mini = $('mini'), miniCtx = mini.getContext('2d');
  const net = window.CircuitNetwork, { base } = net;
  const knownAddresses = new Set(net.all.layout.doors.map(door => door.id));
  const initialOffices = net.at(0).layout.doors.length;
  let street = net.at(0);
  const growth = window.CircuitGrowth.create();
  const world = window.CircuitBlockWorld, ambience = window.CircuitAmbience;
  const clock = ambience.clock(), daylight = window.CircuitMotion.daylight();
  const doors = new Map(street.layout.doors.map(door => [door.id, door]));
  const moduleNameplates = new Map(net.all.blocks.flatMap(block => block.buildings.map((building, index) =>
    [building.id, window.CircuitBlockArt.doorSignAnchor(block, index)])));
  const nameplateFor = door => door.nameplate ?? moduleNameplates.get(door.id);
  const peerTracks = new Map();
  let mode = 'auto';
  let snapshot, connected = false, previousFrame = 0, miniProjection, stopped = true, animation;
  let miniKey = '', pollTimer, pending, visitKey, visitSyncKey = '', notice;
  let canEnter = false, accountSignedIn = false, accessVersion = 0;
  const returnKey = 'bitbuddies:circuit:own-office';
  const fromOffice = !browserStreet && !options.onOffice && new URLSearchParams(location.search).get('from') === 'office';
  let returnPending = fromOffice;
  let returningOwn = false;
  let enteringOwn = false;
  let optimisticEntry = false;
  if (!browserStreet && !options.onOffice) try { returnPending ||= sessionStorage.getItem(returnKey) !== null; } catch { /* The return link still works without storage. */ }
  const timing = window.CircuitScene.timing(Boolean(options.hostedStreet));
  let movementSinceSend = 0;
  let lastPeerSnapshot;
  let lastGoodFrameAt = -Infinity;
  const visitsPanel = window.CircuitVisitsPanel.mount(root, {
    ...options.visitsPanel,
    onOpen: () => motion.stop(),
  });
  const modalOpen = () => visitsPanel.open;
  const motion = window.CircuitMotion.create(canvas, {
    width: net.all.layout.width, height: net.all.layout.height, start: base.start, firstFrame: base.west.art,
    walkable: street.layout.canStep, active: () => !stopped && connected && !modalOpen() && !snapshot?.visit && !snapshot?.ownOffice, use: enterNearby,
    click(point, run) {
      const { layout } = street;
      const office = snapshot?.offices.find(row => {
        const door = doors.get(row.addressId);
        return door && (layout.contains(door.building, point.x, point.y) || layout.contains(door.front, point.x, point.y));
      });
      if (office) { walkToOffice(doors.get(office.addressId), run, office.id); return; }
      roofs.select(undefined);
      if (overview()) motion.focus(point, true);
      else motion.walk(point, run);
    },
  });
  motion.setMapSize(street.layout.width, street.layout.height);
  const overview = () => motion.zoomLevel <= motion.fitZoom * 1.15;
  const roofs = window.CircuitRoofLabels.mount($('roof-labels'), root, canvas, root.querySelector('.quick-nav'), motion, doors, nameplateFor, walkToOffice);

  function applyStreetLevel(level) {
    if (level === street.level) return;
    street = net.at(level);
    const { layout } = street;
    doors.clear();
    for (const door of layout.doors) doors.set(door.id, door);
    motion.refreshWalkable(layout.canStep);
    motion.setMapSize(layout.width, layout.height);
    miniKey = '';
  }

  function nearbyOffice() {
    if (options.hostedStreet) return undefined;
    const { x, y } = motion.player;
    return snapshot?.offices.find(office => {
      if (options.publicWorld && office.id === snapshot.self.id) return false;
      const door = doors.get(office.addressId);
      return door && Math.hypot(x - door.x, y - door.y) <= 24;
    });
  }
  function queue(command) {
    if (!connected || pending) return;
    notice = undefined;
    pending = command;
    if (!pollBusy && (command.type === 'enter_own' || command.type === 'enter' || command.type === 'leave' || command.type === 'return_own')) {
      clearTimeout(pollTimer);
      void poll();
    }
  }
  function enterNearby() {
    const office = nearbyOffice();
    if (!office || snapshot?.visit || snapshot?.ownOffice) return;
    if (office.id === snapshot.self.id) queue({ type: 'enter_own' });
    else if (office.visitsOpen) queue({ type: 'enter', officeId: office.id });
  }
  const leave = () => {
    // The native reception keeps reporting contact until its exit transition
    // finishes. The authoritative frame has already removed the visit by then.
    if (snapshot?.ownOffice) queue({ type: 'return_own' });
    else if (snapshot?.visit) queue({ type: 'leave' });
  };
  doorTarget.addEventListener('click', enterNearby);
  if (options.onOffice) root.addEventListener('keydown', event => {
    if (stopped || modalOpen() || event.defaultPrevented || event.repeat || event.ctrlKey || event.metaKey || event.altKey
        || event.key.toLowerCase() !== 'e') return;
    event.preventDefault();
    event.stopPropagation();
    enterNearby();
  });
  addEventListener('keydown', event => {
    if (stopped || modalOpen() || event.key !== 'Escape' || event.repeat) return;
    // In the native interior, Escape belongs to the office panels first.
    if (snapshot?.visit && options.onVisit) return;
    if (connected && (snapshot?.visit || snapshot?.ownOffice)) {
      event.preventDefault();
      leave();
    } else if (options.onOffice) {
      event.preventDefault();
      void options.onOffice();
    }
  });

  $('locate').addEventListener('click', () => motion.recenter());
  $('quick-map').addEventListener('click', event => {
    if (!event.detail || !miniProjection) { motion.fit(); return; }
    const r = mini.getBoundingClientRect(), m = miniProjection;
    const x = ((event.clientX - r.left) * mini.width / r.width - m.x) / m.k;
    const y = ((event.clientY - r.top) * mini.height / r.height - m.y) / m.k;
    if (x >= 0 && x < street.layout.width && y >= 0 && y < street.layout.height) motion.focus({ x, y });
  });
  addEventListener('pagehide', hide);
  addEventListener('pageshow', event => {
    if (event.persisted && (!options.onOffice || !modeRoot.hidden)) show();
  });

  function updateConnection(next) {
    if (next === connected) return;
    connected = next;
    scene.dataset.connected = String(next);
    if (next) movementSinceSend = 0;
    else { motion.stop(); peerTracks.clear(); lastGoodFrameAt = -Infinity; }
  }
  function walkToOffice(door, run, id) {
    if (!door || !connected || snapshot?.visit || snapshot?.ownOffice) return;
    if (motion.walk(door, run)) {
      notice = undefined;
      roofs.select(id);
      if (overview()) motion.focus(door, true);
      canvas.focus({ preventScroll: true });
    }
  }
  function updateVisitUi(nearby) {
    const visit = connected && snapshot?.visit;
    const own = nearby && nearby.id === snapshot.self.id;
    const key = JSON.stringify([visit?.officeId, nearby?.id, nearby?.name, nearby?.visitsOpen, Boolean(pending), notice]);
    if (key === visitKey) return;
    visitKey = key;
    scene.dataset.scene = visit ? 'interior' : 'street';
    canvas.setAttribute('aria-label',
      'Mapa BitBuddies Circuit. Usa as setas para andar e E para interagir junto de uma porta.');
    const message = {
      visit_unavailable: 'A visita não está disponível.',
      visit_too_far: 'Aproxima-te da porta para visitar.',
      own_office_too_far: 'Aproxima-te da tua porta para entrar no escritório.',
    }[notice] || (nearby && !own && !nearby.visitsOpen ? 'O escritório ainda não está disponível.' : '');
    if (own || nearby?.visitsOpen) {
      doorTarget.setAttribute('aria-label', own ? 'Entrar pela porta do teu escritório' : 'Visitar ' + nearby.name);
    }
    doorTarget.disabled = Boolean(pending);
    $('visit-status').textContent = message;
    $('door-actions').hidden = !connected || !message;
  }

  function animateDoors(activeId, ms) {
    for (const [id, age] of doorAges) {
      if (id === activeId) continue;
      const next = age - ms * 1.25;
      if (next > 0) doorAges.set(id, next);
      else doorAges.delete(id);
    }
    if (activeId) doorAges.set(activeId, Math.min(doorArt.duration(activeId), (doorAges.get(activeId) ?? 0) + ms));
  }

  function placeDoorHint(id) {
    const entry = id && doorArt.geometry(id);
    if (!entry || !canvas.clientWidth) { doorTarget.hidden = true; return; }
    const hintX = entry.x + entry.w + 5, hintY = entry.y + Math.round((entry.bottom - entry.y) * .42);
    const hintScale = 1 / Math.min(1, motion.zoomLevel);
    const a = motion.screen(entry.x - 3, entry.y - 2), b = motion.screen(entry.x + entry.w + 3, entry.bottom + 2);
    const key = motion.screen(hintX, hintY), span = Math.ceil(13 * Math.max(1, motion.zoomLevel));
    const [left, top, width, height, keyX, keyY] = [a.x, a.y, b.x - a.x, b.y - a.y, key.x - a.x, key.y - a.y].map(Math.round);
    const offscreen = key.x + span <= 0 || key.x >= canvas.clientWidth || key.y + span <= 0 || key.y >= canvas.clientHeight;
    doorTarget.hidden = offscreen;
    if (offscreen) return;
    const placement = [left, top, width, height, keyX, keyY, span].join(':');
    if (placement !== doorPlacement) {
      doorPlacement = placement;
      doorTarget.style.cssText = `left:${left}px;top:${top}px;width:${Math.max(1, width)}px;height:${Math.max(1, height)}px;--key-x:${keyX}px;--key-y:${keyY}px;--key-size:${span}px`;
    }
    return { x: hintX, y: hintY, scale: hintScale };
  }
  function syncVisit(data) {
    const visit = data?.visit;
    if (!visit) {
      if (visitSyncKey) {
        visitSyncKey = '';
        options.onVisit?.(null);
      }
      return;
    }
    if (!options.onVisit) {
      hide();
      location.assign('/?view=circuit');
      return;
    }
    const officeName = data.offices?.find(office => office.id === visit.officeId)?.name ?? visit.officeId;
    const visitorName = data.offices?.find(office => office.id === data.self?.id)?.name ?? '';
    const payload = {
      officeId: visit.officeId,
      officeName,
      visitorName,
      ...(visit.interior ? { interior: visit.interior } : {}),
      ...(data.interiorPeers ? { interiorPeers: data.interiorPeers } : {}),
    };
    const key = JSON.stringify(payload);
    if (key === visitSyncKey) return;
    visitSyncKey = key;
    options.onVisit(payload);
  }
  function peerAt(track, time) {
    const k = Math.max(0, Math.min(1, (time - track.at) / track.duration));
    return {
      ...track.to,
      x: track.from.x + (track.to.x - track.from.x) * k,
      y: track.from.y + (track.to.y - track.from.y) * k,
      ...(track.appearance && { appearance: track.appearance }),
    };
  }
  function updatePeers(peers, time) {
    const duration = timing.peerDuration(time - (lastPeerSnapshot ?? time));
    lastPeerSnapshot = time;
    const live = new Set();
    for (const { id, position, appearance } of peers) {
      live.add(id);
      const previous = peerTracks.get(id);
      if (previous && ['x', 'y', 'dir', 'moving'].every(key => position[key] === previous.to[key])) {
        previous.appearance = appearance;
        continue;
      }
      const from = previous ? peerAt(previous, time) : position;
      const jump = Math.hypot(position.x - from.x, position.y - from.y) > 40;
      peerTracks.set(id, { from: jump ? position : from, to: position, at: time, appearance, duration });
    }
    for (const id of peerTracks.keys()) if (!live.has(id)) peerTracks.delete(id);
  }
  let pollBusy = false, pollQueued = false, pollAbort;
  async function poll() {
    if (stopped || !canEnter) return;
    if (pollBusy) { pollQueued = true; return; }
    pollBusy = true;
    pollQueued = false;
    const controller = new AbortController();
    pollAbort = controller;
    const start = performance.now(), wasConnected = connected, command = pending, version = accessVersion;
    const { x, y, dir, moving } = motion.player;
    const previousMovement = movementSinceSend;
    movementSinceSend = 0;
    const frame = wasConnected ? { v: CIRCUIT_FRAME_VERSION, position: { x, y, dir, moving } } : { v: CIRCUIT_FRAME_VERSION };
    if (wasConnected && snapshot?.visit && options.interiorPosition) {
      const interiorPos = options.interiorPosition();
      if (interiorPos) frame.interior = interiorPos;
    }
    // Opening the street from the native office also resumes an account that
    // was parked at its door before this document or instance opened.
    if (!wasConnected && (returnPending || options.onOffice)) frame.command = { type: 'return_own' };
    if (wasConnected && command) frame.command = command;
    let refreshAccess = false;
    let retryable = true;
    try {
      const endpoint = options.hostedStreet ? '/api/circuit/frame?street=' + options.hostedStreet
        : options.publicWorld ? '/api/circuit/frame?world=1' : '/api/circuit/frame';
      const response = await fetch(endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(frame),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(6500)]),
        cache: 'no-store',
      });
      if (stopped || version !== accessVersion) return;
      if (response.status === 401) { showAccount('login'); return; }
      if (options.hostedStreet && response.status === 410) {
        location.replace('/?closed=1');
        return;
      }
      retryable = response.status === 408 || response.status === 429 || response.status >= 500;
      const data = await response.json();
      if (stopped || version !== accessVersion) return;
      if (browserStreet && data?.error === 'street_full') { setAccess('full'); return; }
      if (data?.error === 'circuit_incompatible_protocol' || (response.ok && !window.CircuitScene.validSnapshot(data, knownAddresses, initialOffices))) {
        setAccess('incompatible');
        return;
      }
      if (!response.ok) throw new Error('Circuit unavailable');
      const { position } = data.self;
      returningOwn = false;
      optimisticEntry = false;
      const leaving = (snapshot?.visit || snapshot?.ownOffice) && !data.visit && !data.ownOffice;
      // Reconnecting settles existing streets immediately. Only new assignments
      // seen while connected reveal a block, without changing the walking area mid-effect.
      growth.sync(net.levelFor(data.offices.map(office => office.addressId)),
        wasConnected && street.layout.canStep(position.x, position.y));
      applyStreetLevel(growth.state().level);
      if (!wasConnected || data.corrected) {
        motion.correct(position, position.dir);
        movementSinceSend = 0;
      }
      snapshot = data;
      visitsPanel.sync(!browserStreet && accountSignedIn && !data.visit && !data.ownOffice,
        data.offices.find(office => office.id === data.self.id)?.visitsOpen === true);
      if (command?.type === 'enter_own' && data.ownOffice) {
        returnPending = true;
        const player = { name: data.offices.find(office => office.id === data.self.id)?.name ?? '' };
        if (options.onOffice) {
          // Keep the parked avatar and its door visible until the screen is covered.
          enteringOwn = true;
          try { await options.onOffice(player); }
          finally { enteringOwn = false; }
        }
        else {
          try { sessionStorage.setItem(returnKey, JSON.stringify(player)); } catch { /* Navigation does not depend on storage. */ }
          hide();
          location.assign('/?from=circuit');
        }
        return;
      }
      if (frame.command?.type === 'return_own' && !data.ownOffice) {
        returnPending = false;
        if (!options.onOffice) try { sessionStorage.removeItem(returnKey); } catch { /* No stored intent. */ }
        if (fromOffice) history.replaceState(null, '', '/circuit/');
      }
      if (data.notice) notice = data.notice;
      const receivedAt = performance.now();
      updatePeers(data.peers, receivedAt);
      roofs.sync(data);
      syncVisit(data);
      lastGoodFrameAt = receivedAt;
      updateConnection(true);
      if (leaving || (!wasConnected && (position.x !== base.start.x || position.y !== base.start.y))) {
        // A newly mounted street has not sized its canvas before the first frame.
        requestAnimationFrame(() => { motion.recenter(); if (leaving) canvas.focus({ preventScroll: true }); });
      }
    } catch {
      if (!stopped && version === accessVersion) {
        // The relay can miss a frame while the street itself is still running.
        if (retryable && timing.retainSnapshot(connected, performance.now() - lastGoodFrameAt)) {
          movementSinceSend = Math.min(timing.movementWindow, movementSinceSend + previousMovement);
        } else {
          refreshAccess = optimisticEntry;
          returningOwn = false;
          optimisticEntry = false;
          updateConnection(false);
          syncVisit(undefined);
        }
      }
    } finally {
      if (pollAbort === controller) pollAbort = undefined;
      pollBusy = false;
      if (command === pending) pending = undefined;
      const immediate = pollQueued || Boolean(pending);
      pollQueued = false;
      if (refreshAccess) void checkAccess();
      else if (!stopped && canEnter) pollTimer = setTimeout(poll, immediate ? 0 : timing.pollDelay(connected, performance.now() - start));
    }
  }

  function drawFigure(p, own, time, wide) {
    if (wide) {
      const k = motion.zoomLevel;
      ctx.fillStyle = '#172d38';
      ctx.beginPath(); ctx.arc(p.x, p.y, 4 / k, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = own ? '#a9e9e9' : '#f2c887';
      ctx.beginPath(); ctx.arc(p.x, p.y, 2.8 / k, 0, Math.PI * 2); ctx.fill();
    } else {
      const appearance = own ? (browserStreet ? snapshot?.self.appearance || 0 : 0) : p.appearance || 1;
      window.CircuitActors.draw(ctx, appearance, p.x, p.y, p.dir, p.moving ? (p.running ? 'run' : 'walk') : 'stand', own ? p.animT : time);
    }
  }
  function frame(time) {
    if (stopped) return;
    const dt = previousFrame ? Math.min(.1, Math.max(0, (time - previousFrame) / 1000)) : 1 / 60;
    previousFrame = time;
    growth.tick(dt * 1000);
    const growthState = growth.state();
    if (growthState.level !== street.level) {
      applyStreetLevel(growthState.level);
      roofs.sync(snapshot);
    }
    // Do not advance farther than an authoritative frame can accept when a
    // reply from the local office is delayed by workload or network jitter.
    const movementDt = Math.min(dt, Math.max(0, timing.movementWindow - movementSinceSend));
    movementSinceSend += movementDt;
    motion.update(movementDt);
    clock.tick(dt * 1000);
    const nearby = connected && !snapshot?.visit && !snapshot?.ownOffice && nearbyOffice();
    const activeDoor = nearby && (nearby.id === snapshot.self.id || nearby.visitsOpen) ? nearby.addressId : undefined;
    updateVisitUi(nearby);
    animateDoors(enteringOwn ? snapshot.self.addressId : activeDoor, dt * 1000);
    const night = daylight(time, mode);
    const palette = night >= .5 ? 'night' : 'day';
    if (modeRoot.dataset.mode !== palette) {
      modeRoot.dataset.mode = palette;
      scene.dataset.mode = palette;
    }
    if (scene.hidden) {
      animation = requestAnimationFrame(frame);
      return;
    }
    const view = motion.view, wide = overview();
    roofs.setLight(night);
    stage.dataset.view = scene.dataset.view = wide ? 'overview' : 'detail';
    ctx.resetTransform();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const visit = connected && snapshot?.visit;
    roofs.place(wide, connected && !visit && !snapshot?.ownOffice);
    const { scale, ox, oy } = motion.transform(Boolean(visit));
    ctx.setTransform(scale, 0, 0, scale, ox, oy);
    ctx.imageSmoothingEnabled = false;
    const hint = placeDoorHint(activeDoor);
    if (visit) {
      animation = requestAnimationFrame(frame);
      return;
    }
    const paint = theme => {
      if (wide) world.drawOverview(ctx, theme, growthState, view);
      else world.drawTown(ctx, theme, '01', view, growthState);
      for (const [id, age] of doorAges) if (doors.has(id)) doorArt.draw(ctx, id, theme, age);
    };
    if (night < 1) paint('day');
    if (night > 0) { ctx.globalAlpha = night; paint('night'); ctx.globalAlpha = 1; }
    const ambient = { time: clock.state().ms, night, view, overview: wide, fixtures: street.fixtures };
    ambience.water(ctx, ambient);
    ambience.lights(ctx, ambient);
    const player = motion.player;
    if (connected || returningOwn) {
      const figures = [...peerTracks.values()].map(track => peerAt(track, time))
        .filter(p => street.layout.canStep(p.x, p.y)).map(p => ({ p, own: false }));
      if (enteringOwn || returningOwn || !snapshot?.ownOffice) figures.push({ p: player, own: true });
      figures.sort((a, b) => a.p.y - b.p.y);
      for (const figure of figures) drawFigure(figure.p, figure.own, time, wide);
    }
    ambience.birds(ctx, ambient);
    if (hint) doorArt.hint(ctx, hint.x, hint.y, hint.scale);
    const key = [palette, view.x, view.y, view.w, view.h, player.x, player.y, growthState.level, growthState.step,
      Math.round((growthState.animating ? growthState.ms : growthState.after) / 50)].map(value =>
      typeof value === 'number' ? Math.round(value) : value).join(':');
    if (!wide && key !== miniKey) {
      miniKey = key;
      miniProjection = world.mini(miniCtx, palette, view, player, growthState);
    }
    animation = requestAnimationFrame(frame);
  }
  function showAccount(mode) {
    if (options.hostedStreet) { location.replace('/?join=' + options.hostedStreet); return; }
    if (options.publicWorld) { location.replace('/'); return; }
    hide();
    if (options.onAccount) options.onAccount(window.CircuitAccount.pageUrl(mode, false));
    else location.replace(window.CircuitAccount.pageUrl(mode, fromOffice));
  }
  function setAccess(state) {
    if (state === 'signed_out') { showAccount(window.CircuitAccount.firstAccountPage()); return; }
    accountSignedIn = state === 'signed_in';
    canEnter = state === 'signed_in' || state === 'test_credential';
    scene.hidden = !canEnter;
    $('circuit-entry').hidden = canEnter;
    $('circuit-enter').hidden = state !== 'notice';
    $('circuit-return-local').hidden = state !== 'notice' && state !== 'full';
    $('circuit-entry-status').textContent = state === 'notice'
      ? 'Ao entrar, os membros podem visitar o teu escritório e ver as salas, os nomes dos projetos e a atividade dos agentes. Código, terminais e conversas não são partilhados.'
      : state === 'full'
        ? 'Esta rua atingiu o limite de moradas.'
        : state === 'incompatible'
          ? options.incompatibleServerMessage ?? 'Este servidor não é compatível com esta versão do Circuit.'
          : 'Não foi possível contactar o Circuit.';
    $('circuit-retry').hidden = canEnter || state === 'notice';
    accessVersion++;
    clearTimeout(pollTimer);
    if (canEnter) {
      requestAnimationFrame(() => canvas.focus({ preventScroll: true }));
      void poll();
      return;
    }
    updateConnection(false);
    optimisticEntry = false;
    returningOwn = false;
    snapshot = undefined;
    pending = undefined;
    notice = undefined;
    roofs.sync(undefined);
    syncVisit(undefined);
  }
  let checking = false;
  async function checkAccess() {
    if (checking) return;
    checking = true;
    $('circuit-retry').disabled = true;
    try {
      const response = await window.CircuitAccount.request('status');
      if (stopped) return;
      if (response.status === 404) { showAccount(window.CircuitAccount.firstAccountPage()); return; }
      const payload = await response.json().catch(() => ({}));
      const info = response.ok ? payload : { state: payload.error === 'circuit_incompatible_protocol' ? 'incompatible' : 'unavailable' };
      // Only the standalone lab couples entry with publishing its test office.
      const needsLabConsent = !browserStreet && !options.onOffice && info.state === 'signed_in' && !info.officeShared;
      setAccess(needsLabConsent ? 'notice' : info.state);
    } catch { if (!stopped) setAccess('unavailable'); }
    finally { checking = false; $('circuit-retry').disabled = false; }
  }
  $('circuit-retry').addEventListener('click', () => void checkAccess());
  $('circuit-enter').addEventListener('click', async () => {
    const button = $('circuit-enter');
    button.disabled = true;
    try {
      const response = await window.CircuitAccount.request('enter_circuit');
      if (!response.ok) throw new Error('Circuit entry failed');
      setAccess('signed_in');
    } catch { setAccess('unavailable'); }
    finally { button.disabled = false; }
  });
  function show() {
    if (!stopped) return;
    stopped = false;
    mode = options.daylight?.() ?? 'auto';
    previousFrame = 0;
    movementSinceSend = 0;
    roofs.invalidate();
    updateConnection(false);
    animation = requestAnimationFrame(frame);
    // The authenticated own-door frame already supplied the parked position.
    // Show it now and let the next authenticated frame confirm the return.
    returningOwn = Boolean(options.onOffice && canEnter && returnPending && snapshot?.ownOffice);
    optimisticEntry = canEnter;
    if (canEnter) {
      scene.hidden = false;
      $('circuit-entry').hidden = true;
      requestAnimationFrame(() => canvas.focus({ preventScroll: true }));
      void poll();
    } else {
      void checkAccess();
    }
  }
  function hide() {
    stopped = true;
    visitsPanel.sync(false, false);
    returningOwn = false;
    enteringOwn = false;
    optimisticEntry = false;
    pollQueued = false;
    pollAbort?.abort();
    pollAbort = undefined;
    accessVersion++;
    pending = undefined;
    doorAges.clear();
    doorTarget.hidden = true;
    updateConnection(false);
    syncVisit(undefined);
    clearTimeout(pollTimer);
    cancelAnimationFrame(animation);
  }
  return { show, hide, leaveVisit: leave };
} };
