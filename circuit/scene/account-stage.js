(() => {
  'use strict';

  function mountStreetStage(canvas) {
    if (!canvas || !window.CircuitNetwork || !window.CircuitBlockWorld || !window.CircuitAmbience || !window.CircuitActors) {
      return { setTheme() {}, setPlayer() {} };
    }
    const ctx = canvas.getContext('2d');
    const net = window.CircuitNetwork;
    const world = window.CircuitBlockWorld;
    const ambience = window.CircuitAmbience;
    const actors = window.CircuitActors;
    const { layout, fixtures } = net;
    const clock = ambience.clock();

    let themeTarget = 0; // 0 = day, 1 = night
    let nightAmount = 0;
    let previousTime = 0;
    let focusDoorMode = false;
    let playerName = '';
    let playerAppearance = 0;

    // Four approved human cast members strolling along Rua-oficina
    const walkers = [
      {
        avatar: 1,
        x: 215,
        y: 232,
        dir: 'right',
        speed: 22,
        pauseUntil: 0,
        routeIndex: 0,
        route: [
          { x: 264, y: 214, look: 'up', dwell: 2400 },
          { x: 382, y: 244, look: 'right', dwell: 1600 },
          { x: 520, y: 224, look: 'up', dwell: 2100 },
          { x: 356, y: 256, look: 'left', dwell: 1400 },
          { x: 184, y: 238, look: 'down', dwell: 1900 },
        ],
      },
      {
        avatar: 2,
        x: 472,
        y: 258,
        dir: 'left',
        speed: 19,
        pauseUntil: 900,
        routeIndex: 0,
        route: [
          { x: 398, y: 246, look: 'down', dwell: 2600 },
          { x: 292, y: 262, look: 'left', dwell: 1500 },
          { x: 148, y: 248, look: 'up', dwell: 2200 },
          { x: 258, y: 224, look: 'up', dwell: 1800 },
          { x: 486, y: 248, look: 'right', dwell: 2000 },
        ],
      },
      {
        avatar: 3,
        x: 328,
        y: 224,
        dir: 'down',
        speed: 24,
        pauseUntil: 1500,
        routeIndex: 0,
        route: [
          { x: 538, y: 214, look: 'up', dwell: 2500 },
          { x: 598, y: 246, look: 'right', dwell: 1700 },
          { x: 434, y: 266, look: 'left', dwell: 1400 },
          { x: 242, y: 250, look: 'up', dwell: 2200 },
        ],
      },
      {
        avatar: 0,
        x: 115,
        y: 214,
        dir: 'down',
        speed: 20,
        pauseUntil: 0,
        isSelf: true,
        routeIndex: 0,
        route: [
          { x: 115, y: 214, look: 'down', dwell: 3200 },
          { x: 156, y: 232, look: 'right', dwell: 2000 },
          { x: 115, y: 220, look: 'down', dwell: 2800 },
        ],
      },
    ];

    let camX = 270;
    let camY = 198;

    function resize() {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
      const nextW = Math.max(1, Math.round(rect.width * dpr));
      const nextH = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== nextW || canvas.height !== nextH) {
        canvas.width = nextW;
        canvas.height = nextH;
      }
    }

    function updateWalkers(dt, time) {
      for (const walker of walkers) {
        if (walker.isSelf && focusDoorMode) {
          const targetX = 115;
          const targetY = 216;
          const dx = targetX - walker.x;
          const dy = targetY - walker.y;
          const dist = Math.hypot(dx, dy);
          if (dist > 1.5) {
            const step = Math.min(dist, walker.speed * 1.35 * dt);
            walker.x += (dx / dist) * step;
            walker.y += (dy / dist) * step;
            walker.dir = Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 'right' : 'left') : (dy >= 0 ? 'down' : 'up');
            walker.moving = true;
          } else {
            walker.x = targetX;
            walker.y = targetY;
            walker.dir = 'down';
            walker.moving = false;
          }
          continue;
        }

        if (time < walker.pauseUntil) {
          walker.moving = false;
          continue;
        }
        const target = walker.route[walker.routeIndex];
        const dx = target.x - walker.x;
        const dy = target.y - walker.y;
        const dist = Math.hypot(dx, dy);
        if (dist <= 1.6) {
          walker.x = target.x;
          walker.y = target.y;
          walker.dir = target.look;
          walker.moving = false;
          walker.pauseUntil = time + target.dwell;
          walker.routeIndex = (walker.routeIndex + 1) % walker.route.length;
        } else {
          const step = Math.min(dist, walker.speed * dt);
          walker.x += (dx / dist) * step;
          walker.y += (dy / dist) * step;
          walker.dir = Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 'right' : 'left') : (dy >= 0 ? 'down' : 'up');
          walker.moving = true;
        }
      }
    }

    function drawPlayerTag(ctx2d, x, y, label) {
      if (!label) return;
      ctx2d.save();
      ctx2d.font = '400 10px "Jersey 15", monospace';
      const text = label.slice(0, 20);
      const textW = Math.ceil(ctx2d.measureText(text).width);
      const padX = 5;
      const boxW = textW + padX * 2;
      const boxH = 12;
      const bx = Math.round(x - boxW / 2);
      const by = Math.round(y - 34);

      ctx2d.fillStyle = '#151c1f';
      ctx2d.fillRect(bx, by, boxW, boxH);
      ctx2d.strokeStyle = '#a9e9e9';
      ctx2d.lineWidth = 1;
      ctx2d.strokeRect(bx + 0.5, by + 0.5, boxW - 1, boxH - 1);

      ctx2d.fillStyle = '#f2fbff';
      ctx2d.textAlign = 'center';
      ctx2d.textBaseline = 'middle';
      ctx2d.fillText(text, Math.round(x), by + boxH / 2 + 0.5);
      ctx2d.restore();
    }

    function drawFigure(walker, time) {
      const pose = walker.moving ? 'walk' : 'stand';
      const avatar = walker.isSelf ? (playerAppearance || 0) : walker.avatar;
      actors.draw(ctx, avatar, walker.x, walker.y, walker.dir, pose, time);

      if (walker.isSelf && playerName) {
        drawPlayerTag(ctx, walker.x, walker.y, playerName);
      }
    }

    function render(time) {
      resize();
      const dt = previousTime ? Math.min(0.1, Math.max(0, (time - previousTime) / 1000)) : 1 / 60;
      previousTime = time;

      // Smoothly crossfade Day <-> Night ambience
      const blendSpeed = 2.6;
      if (nightAmount < themeTarget) {
        nightAmount = Math.min(themeTarget, nightAmount + dt * blendSpeed);
      } else if (nightAmount > themeTarget) {
        nightAmount = Math.max(themeTarget, nightAmount - dt * blendSpeed);
      }

      clock.tick(dt * 1000);
      updateWalkers(dt, time);

      const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
      const cssW = canvas.width / dpr;
      const cssH = canvas.height / dpr;

      // Crisp integer pixel-art scaling
      const baseZoom = cssW < 520 ? 2 : cssH > 720 ? 3 : 2;
      const scale = Math.max(2, Math.round(baseZoom * dpr));
      const viewW = canvas.width / scale;
      const viewH = canvas.height / scale;

      const driftX = 318 + Math.sin(time * 0.00016) * 145;
      const driftY = 198 + Math.cos(time * 0.00012) * 18;
      const targetCamX = focusDoorMode ? 156 : driftX;
      const targetCamY = focusDoorMode ? 196 : driftY;

      const ease = 1 - Math.exp(-dt * 2.4);
      camX += (targetCamX - camX) * ease;
      camY += (targetCamY - camY) * ease;

      const minX = 0;
      const maxX = Math.max(0, 640 - viewW);
      const minY = 24;
      const maxY = Math.max(24, 340 - viewH);
      const viewX = Math.max(minX, Math.min(maxX, camX - viewW / 2));
      const viewY = Math.max(minY, Math.min(maxY, camY - viewH / 2));

      const view = { x: viewX, y: viewY, w: viewW, h: viewH };

      ctx.resetTransform();
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(scale, 0, 0, scale, Math.round(-viewX * scale), Math.round(-viewY * scale));
      ctx.imageSmoothingEnabled = false;

      if (nightAmount < 1) {
        world.drawTown(ctx, 'day', '01', view);
      }
      if (nightAmount > 0) {
        ctx.globalAlpha = nightAmount;
        world.drawTown(ctx, 'night', '01', view);
        ctx.globalAlpha = 1;
      }

      const ambient = {
        time: clock.state().ms,
        night: nightAmount,
        width: layout.width,
        view,
        overview: false,
        fixtures,
      };
      ambience.water(ctx, ambient);
      ambience.lights(ctx, ambient);

      // Depth-sort human cast avatars by foot Y
      const sorted = [...walkers].sort((a, b) => a.y - b.y);
      for (const walker of sorted) {
        drawFigure(walker, time);
      }

      ambience.birds(ctx, ambient);
      requestAnimationFrame(render);
    }

    requestAnimationFrame(render);

    return {
      setTheme(mode) {
        themeTarget = mode === 'night' ? 1 : 0;
      },
      setPlayer({ name = '', focus = false, appearance = 0 } = {}) {
        playerName = name;
        focusDoorMode = focus;
        playerAppearance = appearance || 0;
      },
    };
  }

  window.CircuitAccountStage = { mount: mountStreetStage };
})();
