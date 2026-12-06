(() => {
  'use strict';

  const net = window.CircuitNetwork;
  const growth = window.CircuitGrowth;
  const world = window.CircuitBlockWorld;
  const allDoors = net.all.layout.doors;
  const maxUsers = allDoors.length; // 100

  const stage = document.getElementById('stage');
  const ctx = stage.getContext('2d');
  const miniCanvas = document.getElementById('mini');
  const miniCtx = miniCanvas.getContext('2d');

  const btnPlay = document.getElementById('btn-play');
  const btnSpeed = document.getElementById('btn-speed');
  const btnUser = document.getElementById('btn-user');
  const btnBlock = document.getElementById('btn-block');
  const btnFull = document.getElementById('btn-full');
  const btnReset = document.getElementById('btn-reset');
  const btnCam = document.getElementById('btn-cam');
  const btnTheme = document.getElementById('btn-theme');

  const statUsers = document.getElementById('stat-users');
  const statOpen = document.getElementById('stat-open');
  const statBlocks = document.getElementById('stat-blocks');
  const statPhase = document.getElementById('stat-phase');
  const statPct = document.getElementById('stat-pct');
  const barOpen = document.getElementById('bar-open');
  const barUsers = document.getElementById('bar-users');
  const badgeLimit = document.getElementById('badge-limit');
  const feedEl = document.getElementById('feed');
  const feedNext = document.getElementById('feed-next');
  const miniDims = document.getElementById('mini-dims');

  const reveal = growth.create();
  const speeds = [1, 2, 4, 8];
  let speedIndex = 1; // 2x default
  let playing = false;
  let theme = 'day';
  let cameraMode = 'follow'; // 'follow' | 'overview' | 'manual'
  let userCount = 1;
  let joinTimer = 0;
  let lastAddedDoorId = allDoors[0].id;
  let pulseUntil = 0;

  // Camera state (world center cx, cy and zoom z)
  const cam = {
    cx: 880,
    cy: 420,
    z: 0.72,
    tx: 880,
    ty: 420,
    tz: 0.72,
  };

  let dragging = false;
  let dragStart = null;
  let miniGeom = null;

  function currentLevel() {
    const claimedIds = allDoors.slice(0, userCount).map(d => d.id);
    return net.levelFor(claimedIds);
  }

  function nextUnlockThreshold() {
    const lvl = currentLevel();
    if (lvl >= net.maxLevel) return null;
    const openCount = net.at(lvl).layout.doors.length;
    return openCount + 1;
  }

  function pushFeed(text, kind = 'normal') {
    const li = document.createElement('li');
    li.className = 'feed-item' + (kind === 'expand' ? ' feed-item--expand' : kind === 'limit' ? ' feed-item--limit' : '');
    li.textContent = text;
    feedEl.prepend(li);
    while (feedEl.children.length > 40) feedEl.removeChild(feedEl.lastChild);
  }

  function focusBlock(block) {
    if (cameraMode !== 'follow') return;
    cam.tx = block.ox + block.width * 0.5;
    cam.ty = block.oy + block.height * 0.52;
    cam.tz = Math.min(1.15, Math.max(0.68, Math.min(stage.width / 1100, stage.height / 760)));
  }

  function focusOverview(level) {
    const { layout } = net.at(level);
    const padX = 80, padY = 80;
    const zx = (stage.width - padX) / (layout.width + 120);
    const zy = (stage.height - padY) / (layout.height + 60);
    cam.tz = Math.max(0.18, Math.min(1.1, Math.min(zx, zy)));
    cam.tx = layout.width * 0.5;
    cam.ty = layout.height * 0.5;
  }

  function updateHud() {
    const lvl = currentLevel();
    const model = net.at(lvl);
    const openCount = model.layout.doors.length;
    const blocksCount = model.blocks.length;

    statUsers.textContent = `${userCount} / ${maxUsers}`;
    statOpen.textContent = `${openCount} / ${maxUsers}`;
    statBlocks.textContent = `${blocksCount} / ${net.totalBlocks}`;
    statPct.textContent = `${Math.round((userCount / maxUsers) * 100)}%`;
    barOpen.style.width = `${(openCount / maxUsers) * 100}%`;
    barUsers.style.width = `${(userCount / maxUsers) * 100}%`;
    miniDims.textContent = `${model.layout.width} × ${model.layout.height}`;

    if (lvl === 0) {
      statPhase.textContent = 'Fase inicial (Núcleo + 2 blocos)';
    } else if (userCount >= maxUsers) {
      statPhase.textContent = 'Cidade completa (9 × 3 blocos)';
    } else {
      const latest = net.growth[lvl - 1].block;
      statPhase.textContent = `Último encaixe: ${latest.title} (${latest.lots.length} lotes)`;
    }

    const nextAt = nextUnlockThreshold();
    feedNext.textContent = nextAt ? `Próximo bloco no membro #${nextAt}` : 'Sem mais expansões';
    badgeLimit.classList.toggle('visible', userCount >= maxUsers);

    btnUser.disabled = userCount >= maxUsers;
    btnBlock.disabled = lvl >= net.maxLevel;
    btnFull.disabled = userCount >= maxUsers;
    btnPlay.textContent = playing ? '⏸ Pausar simulação' : (userCount >= maxUsers ? '▶ Simular de novo' : '▶ Simular entradas');
  }

  function addUsers(count, animate = true) {
    if (userCount >= maxUsers) return;
    const prevLevel = currentLevel();
    const nextCount = Math.min(maxUsers, userCount + count);

    for (let i = userCount; i < nextCount; i++) {
      const door = allDoors[i];
      lastAddedDoorId = door.id;
      pulseUntil = performance.now() + 900;
      const lvlAfter = net.levelFor(allDoors.slice(0, i + 1).map(d => d.id));
      const lvlBefore = net.levelFor(allDoors.slice(0, i).map(d => d.id));
      if (lvlAfter > lvlBefore) {
        const blk = net.growth[lvlAfter - 1].block;
        pushFeed(
          `Membro #${i + 1} (${door.owner ?? door.id}) → ${door.label} · Abriu «${blk.title}» (+${blk.lots.length} lotes)`,
          'expand'
        );
        if (animate) focusBlock(blk);
      } else if (count === 1 || i === nextCount - 1) {
        pushFeed(`Membro #${i + 1} (${door.owner ?? door.id}) ocupou ${door.label}`);
      }
    }

    userCount = nextCount;
    const nextLevel = currentLevel();
    if (nextLevel !== prevLevel) {
      reveal.sync(nextLevel, animate);
    }
    if (cameraMode === 'overview') {
      focusOverview(nextLevel);
    }
    if (userCount >= maxUsers) {
      playing = false;
      pushFeed('Limite de 100 moradas atingido! Todos os 27 blocos estão abertos.', 'limit');
      if (cameraMode === 'follow') {
        cameraMode = 'overview';
        btnCam.textContent = 'Câmara: Cidade toda';
        focusOverview(nextLevel);
      }
    }
    updateHud();
  }

  function addNextBlock() {
    const nextAt = nextUnlockThreshold();
    if (!nextAt) return;
    addUsers(nextAt - userCount, true);
  }

  function resetAll() {
    playing = false;
    userCount = 1;
    joinTimer = 0;
    lastAddedDoorId = allDoors[0].id;
    reveal.sync(0, false);
    feedEl.innerHTML = '';
    pushFeed('Início: Núcleo + 2 blocos (Via dos Arcos e Cruzamento da Central) · 11 moradas abertas.');
    if (cameraMode === 'overview') {
      focusOverview(0);
    } else {
      cam.tx = 880;
      cam.ty = 400;
      cam.tz = 0.72;
    }
    updateHud();
  }

  function resize() {
    const rect = stage.parentElement.getBoundingClientRect();
    stage.width = Math.max(320, Math.floor(rect.width));
    stage.height = Math.max(240, Math.floor(rect.height));
    if (cameraMode === 'overview') focusOverview(currentLevel());
  }

  function drawLotBadges(model, now) {
    const claimed = new Set(allDoors.slice(0, userCount).map(d => d.id));
    for (const door of model.layout.doors) {
      const occupied = claimed.has(door.id);
      const isLatest = door.id === lastAddedDoorId && now < pulseUntil;
      const x = Math.round(door.x);
      const y = Math.round((door.roof?.y ?? door.y - 42) - 8);
      if (!occupied) {
        // Subtle free lot dot so user can see open capacity inside each block
        ctx.fillStyle = theme === 'night' ? 'rgba(188, 205, 217, 0.32)' : 'rgba(48, 69, 77, 0.25)';
        ctx.fillRect(x - 3, y, 6, 6);
        continue;
      }
      const w = 14, h = 10;
      ctx.fillStyle = isLatest ? '#efb769' : '#151c1f';
      ctx.fillRect(x - w / 2 - 1, y - 1, w + 2, h + 2);
      ctx.fillStyle = isLatest ? '#fff3d1' : '#a9e9e9';
      ctx.fillRect(x - w / 2, y, w, h);
      ctx.fillStyle = '#151c1f';
      ctx.fillRect(x - 3, y + 3, 2, 4);
      ctx.fillRect(x + 1, y + 3, 2, 4);
    }
  }

  let lastFrame = performance.now();
  function frame(now) {
    const dt = Math.min(80, now - lastFrame);
    lastFrame = now;

    if (playing && userCount < maxUsers) {
      const rate = speeds[speedIndex];
      const revealState = reveal.state();
      // Pause new joins briefly while a block reveal is in progress so you clearly see each reveal
      const interval = revealState.animating ? 420 / rate : 320 / rate;
      joinTimer += dt;
      if (joinTimer >= interval) {
        joinTimer = 0;
        addUsers(1, true);
      }
    }

    reveal.tick(dt * (speeds[speedIndex] >= 4 ? 1.5 : 1));
    const state = reveal.state();
    const activeModel = net.at(state.level);

    if (cameraMode === 'overview') {
      focusOverview(state.animating ? state.step : state.level);
    }

    // Smooth camera interpolation
    const lerp = Math.min(1, dt * 0.008);
    cam.cx += (cam.tx - cam.cx) * lerp;
    cam.cy += (cam.ty - cam.cy) * lerp;
    cam.z += (cam.tz - cam.z) * lerp;

    const viewW = stage.width / cam.z;
    const viewH = stage.height / cam.z;
    const view = {
      x: cam.cx - viewW / 2,
      y: cam.cy - viewH / 2,
      w: viewW,
      h: viewH,
    };

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = theme === 'night' ? '#151c1f' : '#dce8ed';
    ctx.fillRect(0, 0, stage.width, stage.height);

    ctx.scale(cam.z, cam.z);
    ctx.translate(-view.x, -view.y);

    world.drawTown(ctx, theme, '01', view, state);
    drawLotBadges(activeModel, now);
    ctx.restore();

    // Minimap
    const latestDoor = allDoors[Math.min(userCount - 1, allDoors.length - 1)];
    miniGeom = world.mini(miniCtx, theme, view, { x: latestDoor.x, y: latestDoor.y }, state);

    requestAnimationFrame(frame);
  }

  // Controls
  btnPlay.addEventListener('click', () => {
    if (userCount >= maxUsers) {
      resetAll();
      playing = true;
    } else {
      playing = !playing;
    }
    updateHud();
  });

  btnSpeed.addEventListener('click', () => {
    speedIndex = (speedIndex + 1) % speeds.length;
    btnSpeed.textContent = `${speeds[speedIndex]}×`;
  });

  btnUser.addEventListener('click', () => addUsers(1, true));
  btnBlock.addEventListener('click', addNextBlock);
  btnFull.addEventListener('click', () => {
    playing = false;
    addUsers(maxUsers - userCount, false);
    cameraMode = 'overview';
    btnCam.textContent = 'Câmara: Cidade toda';
    focusOverview(net.maxLevel);
  });
  btnReset.addEventListener('click', resetAll);

  btnCam.addEventListener('click', () => {
    if (cameraMode === 'follow') {
      cameraMode = 'overview';
      btnCam.textContent = 'Câmara: Cidade toda';
      focusOverview(currentLevel());
    } else {
      cameraMode = 'follow';
      btnCam.textContent = 'Câmara: Seguir bloco';
      const lvl = currentLevel();
      const targetBlock = lvl > 0 ? net.growth[lvl - 1].block : net.at(0).blocks[1];
      focusBlock(targetBlock);
    }
    btnCam.classList.add('btn--active');
  });

  btnTheme.addEventListener('click', () => {
    theme = theme === 'day' ? 'night' : 'day';
    document.documentElement.dataset.mode = theme;
  });

  // Pan & zoom on canvas
  stage.addEventListener('mousedown', e => {
    dragging = true;
    stage.classList.add('dragging');
    cameraMode = 'manual';
    btnCam.textContent = 'Câmara: Livre';
    btnCam.classList.remove('btn--active');
    dragStart = { x: e.clientX, y: e.clientY, cx: cam.tx, cy: cam.ty };
  });

  window.addEventListener('mousemove', e => {
    if (!dragging || !dragStart) return;
    cam.tx = dragStart.cx - (e.clientX - dragStart.x) / cam.z;
    cam.ty = dragStart.cy - (e.clientY - dragStart.y) / cam.z;
  });

  window.addEventListener('mouseup', () => {
    dragging = false;
    stage.classList.remove('dragging');
    dragStart = null;
  });

  stage.addEventListener('wheel', e => {
    e.preventDefault();
    cameraMode = 'manual';
    btnCam.textContent = 'Câmara: Livre';
    btnCam.classList.remove('btn--active');
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    cam.tz = Math.max(0.16, Math.min(2.2, cam.tz * factor));
  }, { passive: false });

  miniCanvas.addEventListener('click', e => {
    if (!miniGeom) return;
    const rect = miniCanvas.getBoundingClientRect();
    const mx = ((e.clientX - rect.left) / rect.width) * miniCanvas.width;
    const my = ((e.clientY - rect.top) / rect.height) * miniCanvas.height;
    cameraMode = 'manual';
    btnCam.textContent = 'Câmara: Livre';
    btnCam.classList.remove('btn--active');
    cam.tx = (mx - miniGeom.x) / miniGeom.k;
    cam.ty = (my - miniGeom.y) / miniGeom.k;
    if (cam.tz < 0.55) cam.tz = 0.72;
  });

  window.addEventListener('keydown', e => {
    if (e.code === 'Space' && e.target === document.body) {
      e.preventDefault();
      btnPlay.click();
    }
  });

  window.addEventListener('resize', resize);
  resize();
  resetAll();
  requestAnimationFrame(frame);
})();
