"use strict";
(() => {
  // navigation.ts
  var idleIntent = { dx: 0, dy: 0, run: false };
  var CELL = 8;
  var WALK_SPEED = 51.2;
  var RUN_SPEED = 96;
  var distance = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
  var within = (p, r) => p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h;
  var facing = (dx, dy) => Math.abs(dx) >= Math.abs(dy) ? dx > 0 ? "right" : "left" : dy > 0 ? "down" : "up";
  function ground(surfaces) {
    const contains = (p) => surfaces.some((rect) => within(p, rect));
    function canTravel(from, to) {
      const dx = to.x - from.x, dy = to.y - from.y;
      const intervals = [];
      for (const rect of surfaces) {
        if (within(from, rect) && within(to, rect)) return true;
        if (!dx && (from.x < rect.x || from.x >= rect.x + rect.w) || !dy && (from.y < rect.y || from.y >= rect.y + rect.h)) continue;
        const x0 = dx ? (rect.x - from.x) / dx : -Infinity;
        const x1 = dx ? (rect.x + rect.w - from.x) / dx : Infinity;
        const y0 = dy ? (rect.y - from.y) / dy : -Infinity;
        const y1 = dy ? (rect.y + rect.h - from.y) / dy : Infinity;
        const start = Math.max(0, Math.min(x0, x1), Math.min(y0, y1));
        const end = Math.min(1, Math.max(x0, x1), Math.max(y0, y1));
        if (start < end) intervals.push({ start, end });
      }
      if (!intervals.length || !contains(from) || !contains(to)) return false;
      intervals.sort((a, b) => a.start - b.start);
      let covered = 0;
      for (const { start, end } of intervals) {
        if (start > covered) return false;
        if (start === covered && start !== 0 && !contains({ x: from.x + dx * start, y: from.y + dy * start })) return false;
        covered = Math.max(covered, end);
        if (covered === 1) return true;
      }
      return false;
    }
    return { contains, canTravel };
  }
  function createNavigation(width, height, surfaces) {
    const terrain = ground(surfaces);
    const columns = Math.ceil(width / CELL), rows = Math.ceil(height / CELL);
    const count = columns * rows;
    const pointAt = (id) => ({ x: (id % columns + 0.5) * CELL, y: (Math.floor(id / columns) + 0.5) * CELL });
    const open = Uint8Array.from({ length: count }, (_, id) => Number(terrain.contains(pointAt(id))));
    const connections = /* @__PURE__ */ new Map();
    function adjacent(id) {
      let result = connections.get(id);
      if (!result) {
        const column = id % columns;
        result = [
          column < columns - 1 ? id + 1 : -1,
          column > 0 ? id - 1 : -1,
          id + columns,
          id - columns
        ].filter((next) => open[next] && terrain.canTravel(pointAt(id), pointAt(next)));
        connections.set(id, result);
      }
      return result;
    }
    function nearbyNodes(p) {
      const col = Math.floor(p.x / CELL), row = Math.floor(p.y / CELL);
      const nodes = [];
      for (let y = Math.max(0, row - 1); y <= Math.min(rows - 1, row + 1); y++) {
        for (let x = Math.max(0, col - 1); x <= Math.min(columns - 1, col + 1); x++) {
          const id = y * columns + x;
          if (open[id] && terrain.canTravel(p, pointAt(id))) nodes.push(id);
        }
      }
      return nodes.sort((a, b) => distance(p, pointAt(a)) - distance(p, pointAt(b)));
    }
    function route(from, to) {
      if (!terrain.contains(from) || !terrain.contains(to)) return null;
      if (terrain.canTravel(from, to)) return [to];
      const exits = new Set(nearbyNodes(to)), queue = nearbyNodes(from);
      if (!queue.length || !exits.size) return null;
      const parent = new Int32Array(count).fill(-2);
      for (const origin of queue) parent[origin] = -1;
      for (let head = 0; head < queue.length; head++) {
        const current = queue[head];
        if (exits.has(current)) {
          const points = [to];
          for (let id = current; id >= 0; id = parent[id]) points.push(pointAt(id));
          points.reverse();
          const turns = [];
          let origin = from;
          for (let i = 0; i < points.length; i++) {
            if (i + 1 < points.length && terrain.canTravel(origin, points[i + 1])) continue;
            origin = points[i];
            turns.push(origin);
          }
          return turns;
        }
        for (const next of adjacent(current)) {
          if (parent[next] !== -2) continue;
          parent[next] = current;
          queue.push(next);
        }
      }
      return null;
    }
    return { ...terrain, route };
  }
  function createWalker(start, initialGround) {
    let position = { ...start }, dir = "right", path = [], head = 0, sprint = false;
    let moving = false, running = false, animT = 0;
    let navigation = initialGround;
    const remaining = () => path.slice(head);
    function follow(to, run) {
      const next = navigation.route(position, to);
      if (!next) return false;
      path = next;
      head = 0;
      sprint = run;
      return true;
    }
    function stop() {
      path = [];
      head = 0;
      moving = running = false;
      animT = 0;
    }
    function routeFits(terrain) {
      let origin = position;
      if (!terrain.contains(origin)) return false;
      for (const point of remaining()) {
        if (!terrain.canTravel(origin, point)) return false;
        origin = point;
      }
      return true;
    }
    function update(seconds, intent) {
      const elapsed = Math.max(0, Math.min(0.1, seconds));
      const manual = Boolean(intent.dx || intent.dy);
      const fast = manual ? intent.run : sprint;
      let budget = elapsed * (fast ? RUN_SPEED : WALK_SPEED);
      let travelled = 0;
      function advance(next) {
        if (!navigation.canTravel(position, next)) return false;
        travelled += distance(position, next);
        position = next;
        return true;
      }
      if (manual) {
        path = [];
        head = 0;
        const { dx, dy } = intent;
        dir = facing(dx, dy);
        const steps = Math.max(1, Math.ceil(budget));
        const scale = budget / (steps * Math.hypot(dx, dy));
        for (let i = 0; i < steps; i++) {
          if (advance({ x: position.x + dx * scale, y: position.y + dy * scale })) continue;
          if (dx && advance({ x: position.x + dx * scale, y: position.y })) continue;
          if (dy) advance({ x: position.x, y: position.y + dy * scale });
        }
      } else {
        while (budget > 0 && head < path.length) {
          const target = path[head], span = distance(position, target);
          if (!span) {
            head++;
            continue;
          }
          const dx = target.x - position.x, dy = target.y - position.y;
          const step = Math.min(budget, span);
          const next = step === span ? target : { x: position.x + dx * step / span, y: position.y + dy * step / span };
          if (!advance(next)) {
            stop();
            break;
          }
          dir = facing(dx, dy);
          if (step === span) head++;
          budget -= step;
        }
      }
      const nextMoving = travelled > 0 && (manual || head < path.length);
      const nextRunning = nextMoving && fast;
      animT = moving === nextMoving && running === nextRunning ? animT + elapsed * 1e3 : 0;
      moving = nextMoving;
      running = nextRunning;
    }
    return {
      update,
      follow,
      stop,
      remaining,
      routeFits,
      setGround(next) {
        navigation = next;
        if (!routeFits(next)) stop();
      },
      place(point, direction) {
        stop();
        position = { ...point };
        dir = direction;
      },
      get hasPath() {
        return head < path.length;
      },
      get frame() {
        return { ...position, dir, moving, running, animT };
      }
    };
  }

  // controls.ts
  var MOVEMENT = {
    ArrowUp: 1,
    KeyW: 1,
    ArrowDown: 2,
    KeyS: 2,
    ArrowLeft: 4,
    KeyA: 4,
    ArrowRight: 8,
    KeyD: 8
  };
  var FALLBACK = { w: "KeyW", s: "KeyS", a: "KeyA", d: "KeyD" };
  var movementKey = (event) => MOVEMENT[event.code] ? event.code : FALLBACK[event.key.toLowerCase()] ?? event.key;
  var midpoint = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  var spread = (a, b) => Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
  function bindControls(canvas, controls) {
    const held = /* @__PURE__ */ new Set();
    const pointers = /* @__PURE__ */ new Map();
    let shift = false, dragged = false, origin = null;
    let scroll = 0, settleTimer;
    canvas.style.touchAction = "none";
    const clear = () => {
      held.clear();
      shift = false;
    };
    const local = (event) => {
      const rect = canvas.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    };
    window.addEventListener("keydown", (event) => {
      if (!controls.active() || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest('input, textarea, select, [role="radio"]'))) return;
      const key = movementKey(event);
      shift = event.shiftKey;
      if (MOVEMENT[key]) {
        held.add(key);
        controls.follow();
      } else {
        switch (event.key) {
          case "e":
          case "E":
          case "Enter":
            if (event.key === "Enter" && target instanceof Element && target.closest("button, a")) return;
            if (!event.repeat) controls.use();
            break;
          case "+":
          case "=":
            controls.step(1);
            break;
          case "-":
          case "_":
            controls.step(-1);
            break;
          case "0":
            controls.recenter();
            break;
          default:
            return;
        }
      }
      event.preventDefault();
    });
    window.addEventListener("keyup", (event) => {
      held.delete(movementKey(event));
      shift = event.shiftKey;
    });
    window.addEventListener("blur", clear);
    document.addEventListener("visibilitychange", clear);
    canvas.addEventListener("pointerdown", (event) => {
      if (!controls.active() || event.button !== 0 || pointers.size >= 2) return;
      const point = local(event);
      pointers.set(event.pointerId, point);
      canvas.setPointerCapture(event.pointerId);
      if (pointers.size === 1) {
        origin = point;
        dragged = false;
      } else {
        dragged = true;
        controls.detach();
      }
    });
    canvas.addEventListener("pointermove", (event) => {
      const previous = pointers.get(event.pointerId);
      if (!previous || !controls.active()) return;
      const point = local(event);
      pointers.set(event.pointerId, point);
      if (pointers.size === 2) {
        const other = [...pointers].find(([id]) => id !== event.pointerId)[1];
        const before = midpoint(previous, other), after = midpoint(point, other);
        controls.pan(after.x - before.x, after.y - before.y);
        controls.scaleBy(spread(point, other) / spread(previous, other), after);
      } else if (dragged) {
        controls.pan(point.x - previous.x, point.y - previous.y);
      } else if (origin && Math.hypot(point.x - origin.x, point.y - origin.y) > 6) {
        dragged = true;
        canvas.style.cursor = "grabbing";
        controls.detach();
        controls.pan(point.x - origin.x, point.y - origin.y);
      }
    });
    function release(event, click) {
      const pinch = pointers.size === 2;
      if (!pointers.delete(event.pointerId)) return;
      if (!pointers.size) {
        canvas.style.cursor = "";
        if (click && !dragged && controls.active()) controls.aim(local(event), event.shiftKey);
        origin = null;
      }
      if (pinch && controls.active()) controls.settle();
    }
    canvas.addEventListener("pointerup", (event) => release(event, true));
    canvas.addEventListener("pointercancel", (event) => release(event, false));
    canvas.addEventListener("lostpointercapture", (event) => release(event, false));
    canvas.addEventListener("wheel", (event) => {
      if (!controls.active()) return;
      event.preventDefault();
      const pixels = event.deltaY * (event.deltaMode === 1 ? 33 : event.deltaMode === 2 ? canvas.clientHeight : 1);
      if (event.ctrlKey) {
        controls.scaleBy(Math.exp(-pixels * 0.012), local(event));
        window.clearTimeout(settleTimer);
        settleTimer = window.setTimeout(controls.settle, 180);
      } else {
        scroll += pixels;
        if (Math.abs(scroll) >= 50) {
          controls.step(scroll < 0 ? 1 : -1, local(event));
          scroll = 0;
        }
      }
    }, { passive: false });
    return {
      clear,
      intent() {
        if (!controls.active()) {
          clear();
          return idleIntent;
        }
        let axes = 0;
        for (const key of held) axes |= MOVEMENT[key];
        return {
          dx: Number(Boolean(axes & 8)) - Number(Boolean(axes & 4)),
          dy: Number(Boolean(axes & 2)) - Number(Boolean(axes & 1)),
          run: shift
        };
      }
    };
  }

  // viewport.ts
  var MAX_ZOOM = 6;
  var limit = (value, min, max) => Math.max(min, Math.min(max, value));
  var mix = (from, to, fraction) => from + (to - from) * fraction;
  function createViewport(width, height) {
    let w = 0, h = 0, dpr = 1, fit = 1;
    let frame = { x: width / 2, y: height / 2, zoom: 1 };
    let tween = null;
    const maxZoom = () => Math.max(fit, MAX_ZOOM);
    const center = (value, size, span) => span >= size ? size / 2 : limit(value, span / 2, size - span / 2);
    function bounded(next) {
      const zoom = limit(next.zoom, fit, maxZoom());
      return { x: center(next.x, width, w / zoom), y: center(next.y, height, h / zoom), zoom };
    }
    function set(next) {
      tween = null;
      frame = bounded(next);
    }
    function transition(next, duration, now) {
      tween = { from: frame, to: bounded(next), start: now, duration };
    }
    function resize(viewWidth, viewHeight, pixelRatio, first) {
      if (!viewWidth || !viewHeight || viewWidth === w && viewHeight === h && pixelRatio === dpr) return false;
      const next = w ? { ...frame, zoom: frame.zoom / fit * Math.min(viewWidth / width, viewHeight / height) } : first;
      w = viewWidth;
      h = viewHeight;
      dpr = pixelRatio;
      fit = Math.min(w / width, h / height);
      set(next);
      return true;
    }
    function transform() {
      return {
        scale: frame.zoom * dpr,
        ox: Math.round(w * dpr / 2 - frame.x * frame.zoom * dpr),
        oy: Math.round(h * dpr / 2 - frame.y * frame.zoom * dpr)
      };
    }
    function world(x, y) {
      const { scale, ox, oy } = transform();
      return { x: (x * dpr - ox) / scale, y: (y * dpr - oy) / scale };
    }
    function screen(x, y) {
      const { scale, ox, oy } = transform();
      return { x: (x * scale + ox) / dpr, y: (y * scale + oy) / dpr };
    }
    function zoomAt(requested, x, y, now, animate = true) {
      const anchor = world(x, y), zoom = limit(requested, fit, maxZoom());
      const next = { x: anchor.x - (x - w / 2) / zoom, y: anchor.y - (y - h / 2) / zoom, zoom };
      if (animate) transition(next, 160, now);
      else set(next);
    }
    function levels() {
      const stops = /* @__PURE__ */ new Set([fit]);
      for (let i = 1; i <= MAX_ZOOM * dpr; i++) if (i / dpr > fit) stops.add(i / dpr);
      for (let i = 2; i <= MAX_ZOOM; i += 0.5) if (i > fit) stops.add(i);
      return [...stops].sort((a, b) => a - b);
    }
    function stopIndex(stops, value) {
      let best = 0;
      for (let i = 1; i < stops.length; i++) {
        if (Math.abs(stops[i] - value) < Math.abs(stops[best] - value)) best = i;
      }
      return best;
    }
    return {
      resize,
      set,
      transition,
      transform,
      screen,
      world,
      zoomAt,
      get width() {
        return w;
      },
      get height() {
        return h;
      },
      get zoom() {
        return frame.zoom;
      },
      get fit() {
        return fit;
      },
      stop() {
        tween = null;
      },
      pan(dx, dy) {
        set({ x: frame.x - dx / frame.zoom, y: frame.y - dy / frame.zoom, zoom: frame.zoom });
      },
      step(steps, x, y, now) {
        const stops = levels(), index = stopIndex(stops, tween?.to.zoom ?? frame.zoom);
        zoomAt(stops[limit(index + steps, 0, stops.length - 1)], x, y, now);
      },
      settle(now) {
        const stops = levels();
        zoomAt(stops[stopIndex(stops, frame.zoom)], w / 2, h / 2, now);
      },
      tick(now, seconds, follow) {
        if (tween) {
          const { from, to, start, duration } = tween;
          const t = limit((now - start) / duration, 0, 1);
          const ease = t * t * (3 - 2 * t);
          frame = bounded({ x: mix(from.x, to.x, ease), y: mix(from.y, to.y, ease), zoom: mix(from.zoom, to.zoom, ease) });
          if (t === 1) tween = null;
        } else if (follow) {
          const goal = bounded({ ...follow, zoom: frame.zoom });
          const fraction = 1 - Math.exp(-6 * seconds);
          frame = { x: mix(frame.x, goal.x, fraction), y: mix(frame.y, goal.y, fraction), zoom: frame.zoom };
        }
      }
    };
  }

  // motion-source.ts
  function create(canvas, { width, height, start, firstFrame, surfaces, active, use, click }) {
    const view = createViewport(width, height);
    const player = createWalker(start, createNavigation(width, height, surfaces));
    let follow = true;
    const now = () => performance.now();
    const closeZoom = (w = view.width, h = view.height) => Math.min(w / firstFrame.w, h / firstFrame.h);
    const arrival = { x: firstFrame.x + firstFrame.w / 2, y: firstFrame.y + firstFrame.h / 2 };
    function resize() {
      const w = canvas.clientWidth, h = canvas.clientHeight;
      const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
      if (view.resize(w, h, dpr, { ...arrival, zoom: closeZoom(w, h) })) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
    }
    function fit(instant = false) {
      follow = false;
      const full = { x: width / 2, y: height / 2, zoom: view.fit };
      if (instant) view.set(full);
      else view.transition(full, 280, now());
    }
    function focus(point, closeup = false, instant = false) {
      follow = false;
      const frame = {
        x: point.x,
        y: point.y - (closeup ? 25 : 0),
        zoom: closeup ? Math.max(view.zoom, closeZoom()) : view.zoom
      };
      if (instant) view.set(frame);
      else view.transition(frame, 300, now());
    }
    function zoom(steps, x = view.width / 2, y = view.height / 2) {
      view.step(steps, x, y, now());
    }
    function recenter() {
      follow = true;
      const { x, y } = player.frame;
      view.transition({ x, y: y - 12, zoom: view.zoom }, 360, now());
    }
    const input = bindControls(canvas, {
      active,
      use,
      recenter,
      aim(point, run) {
        click(view.world(point.x, point.y), run);
      },
      follow() {
        follow = true;
      },
      detach() {
        follow = false;
        view.stop();
      },
      pan: view.pan,
      step(steps, point) {
        zoom(steps, point?.x, point?.y);
      },
      scaleBy(ratio, point) {
        view.zoomAt(view.zoom * ratio, point.x, point.y, now(), false);
      },
      settle() {
        view.settle(now());
      }
    });
    return {
      fit,
      zoom,
      recenter,
      focus,
      walk(point, run) {
        if (!player.follow({ x: point.x, y: point.y }, run)) return false;
        input.clear();
        follow = true;
        return true;
      },
      update(seconds) {
        resize();
        const intent = input.intent();
        if (!active()) return false;
        player.update(seconds, intent);
        const { x, y } = player.frame;
        const span = view.height / view.zoom;
        const centerY = y < firstFrame.y + firstFrame.h - 32 && span >= firstFrame.h * 0.87 ? arrival.y : y - Math.min(82, span * 0.27);
        view.tick(now(), seconds, follow ? { x, y: centerY } : null);
        return Boolean(intent.dx || intent.dy);
      },
      refreshWalkable(next) {
        player.setGround(createNavigation(width, height, next));
      },
      routeFits(previous) {
        return player.routeFits(ground(previous));
      },
      get fitZoom() {
        return view.fit;
      },
      get zoomLevel() {
        return view.zoom;
      },
      get route() {
        return player.remaining();
      },
      get hasPath() {
        return player.hasPath;
      },
      get view() {
        const first = view.world(0, 0), last = view.world(view.width, view.height);
        return { ...first, w: last.x - first.x, h: last.y - first.y };
      },
      get player() {
        return player.frame;
      },
      correct(point, direction) {
        player.place(point, direction);
      },
      stop() {
        input.clear();
        player.stop();
      },
      screen: view.screen,
      transform(interior = false) {
        if (!interior) return view.transform();
        const scale = closeZoom(canvas.width, canvas.height);
        return {
          scale,
          ox: Math.round((canvas.width - scale * firstFrame.w) / 2),
          oy: Math.round((canvas.height - scale * firstFrame.h) / 2)
        };
      }
    };
  }
  function demoPeer(time) {
    const phase = (time % 16e3 + 16e3) % 16e3 / 8e3;
    const east = phase < 1;
    return { x: 176 + 275 * (east ? phase : 2 - phase), y: 224, dir: east ? "right" : "left" };
  }
  function daylight() {
    let target, from = 0, start = 0;
    const level = (time) => {
      const t = Math.max(0, Math.min(1, (time - start) / 1200));
      return from + ((target ?? from) - from) * t * t * (3 - 2 * t);
    };
    return (time, mode) => {
      const next = Number(mode === "night");
      if (target === void 0) {
        from = target = next;
      } else if (target !== next) {
        from = level(time);
        target = next;
        start = time;
      }
      return level(time);
    };
  }
  if (typeof window !== "undefined") Object.assign(window, { CircuitMotion: { create, demoPeer, daylight } });
})();
