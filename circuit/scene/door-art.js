(() => {
  'use strict';

  const phases = [0, 48, 106, 164, 222, 294, 364];
  const shutterPhases = [0, 85, 180, 285, 390, 510, 650];
  const shutterTravel = [0, .06, .20, .43, .69, .90, 1];
  const foreshorten = [0, .06, .12, .23, .34, .41, .47];
  const depth = [0, .18, .32, .52, .68, .87, 1];
  const baseline = window.CircuitHingedDoor;
  const network = window.CircuitNetwork.all;
  const builtIn = {
    home: { x: 106, y: 152, w: 18, bottom: 188, sill: 189, type: 'original' },
    lia: { x: 256, y: 152, w: 18, bottom: 188, sill: 189, type: 'teal' },
    noa: { x: 529, y: 152, w: 18, bottom: 188, sill: 189, type: 'shutter' },
    rui: { x: 509, y: 402, w: 23, bottom: 443, sill: 443, type: 'teal' },
  };
  const doors = new Map(network.base.doors.map(door => [door.id, { door, entry: builtIn[door.id] }]));
  for (const block of network.blocks) block.doors.forEach((door, index) => {
    doors.set(door.id, { door, block, entry: window.CircuitBlockArt.doorGeometry(block, index) });
  });
  const geometry = id => doors.get(id)?.entry;
  const duration = id => (geometry(id)?.type === 'shutter' ? shutterPhases : phases).at(-1);

  const materials = {
    wood: ['#aa8366', '#725c50', '#c19b79', '#76938b', '#a8c1b6', '#8e705b', '#514544', '#af8a6c', '#716a56', '#c8b280'],
    steel: ['#718985', '#466164', '#9eb0a7', '#587c7c', '#9ebcb6', '#526d71', '#30474d', '#769091', '#536662', '#b0a380'],
    teal: ['#688681', '#476662', '#85a09b', '#4b6d6c', '#99b5ae', '#476368', '#2d464c', '#718985', '#485b59', '#a49d80'],
  };
  const cache = new Map(), sourceCache = new Map();
  const px = (g, x, y, w, h, color) => { if (w <= 0 || h <= 0) return; g.fillStyle = color; g.fillRect(x, y, w, h); };

  function leaf(e, night) {
    const h = e.bottom - e.y, w = e.w, key = [e.type, w, h, night].join(':');
    if (cache.has(key)) return cache.get(key);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d');
    const [main, dark, edge, glass, reflection] = materials[e.type].slice(night ? 5 : 0);
    const leftHinge = e.type === 'wood';
    const side = leftHinge ? 0 : w - 1;
    const handleX = leftHinge ? w - 4 : 2;
    const handleY = Math.round(h * .59);
    px(g, 0, 0, w, h, dark);
    px(g, 1, 1, w - 2, h - 2, main);
    px(g, 1, 1, w - 2, 1, edge);
    px(g, side === 0 ? 1 : w - 2, 2, 1, h - 4, edge);
    if (e.type === 'wood') {
      const glassH = Math.round(h * .46);
      px(g, 3, 3, w - 6, glassH, dark);
      px(g, 4, 4, w - 8, glassH - 2, glass);
      px(g, 4, 4, w - 8, 1, reflection);
      px(g, Math.floor(w / 2), 4, 1, glassH - 2, dark);
      px(g, 4, 3 + Math.floor(glassH / 2), w - 8, 1, dark);
      const y = Math.round(h * .68);
      px(g, 3, y, w - 6, h - y - 3, dark);
      px(g, 4, y + 1, w - 8, h - y - 5, main);
      px(g, 4, y + 1, w - 8, 1, edge);
    } else if (e.type === 'teal') {
      const visor = Math.max(5, Math.round(w * .32)), x = Math.round((w - visor) * .43);
      const glassH = Math.round(h * .49);
      px(g, x, 4, visor, glassH, dark);
      px(g, x + 1, 5, visor - 2, glassH - 2, glass);
      px(g, x + 1, 5, visor - 2, 1, reflection);
      px(g, x + 1, 6, 1, Math.max(3, glassH - 7), reflection);
      px(g, 3, h - 7, w - 6, 2, dark);
      px(g, 4, h - 6, w - 8, 1, edge);
    } else if (e.type === 'steel') {
      const x = Math.floor(w * .44), v = Math.max(4, Math.floor(w * .31));
      const glassH = Math.floor(h * .48);
      px(g, x, 4, v, glassH, dark);
      px(g, x + 1, 5, v - 2, glassH - 2, glass);
      px(g, x + 1, 5, v - 2, 1, reflection);
      px(g, 4, 4, 1, h - 8, edge);
      px(g, 5, 4, 1, h - 8, dark);
      px(g, 3, h - 6, w - 6, 2, dark);
    }
    px(g, handleX, handleY, 2, 2, '#c5e1d7');
    for (const y of [5, h - 8]) px(g, side, y, 1, 3, edge);
    const texture = { c, leftHinge, handleX, handleY };
    cache.set(key, texture); return texture;
  }

  function drawShutter(g, e, { age, night, backdrop, crop }) {
    const phase = shutterPhases.findLastIndex(time => age >= time);
    if (phase <= 0) return;
    const h = e.bottom - e.y;
    const lift = Math.round((h - 3) * shutterTravel[phase]);
    const visible = h - lift;
    // The recess stays fixed. The original metal slats travel up behind the lintel.
    px(g, e.x, e.y, e.w, h, night ? '#222f35' : '#35474a');
    px(g, e.x + 2, e.y + 2, e.w - 4, h - 4, night ? '#514637' : '#645d4c');
    px(g, e.x + 4, e.y + 3, e.w - 8, h - 9, night ? '#71604a' : '#96876c');
    px(g, e.x + 4, e.y + 5, e.w - 8, 1, night ? '#b79861' : '#cbb283');
    px(g, e.x + 1, e.bottom - 5, e.w - 2, 4, night ? '#806a4d' : '#ad9770');
    px(g, e.x + 2, e.bottom - 1, e.w - 4, 1, night ? '#b19362' : '#d4bd90');
    g.drawImage(backdrop, e.x - crop.x, e.y + lift - crop.y, e.w, visible,
      e.x, e.y, e.w, visible);
    px(g, e.x, e.y + visible - 1, e.w, 1, night ? '#778d92' : '#a9b5b2');
    if (visible < 6) return;
    px(g, e.x, e.y + visible, e.w, 1, '#17262e60');
  }

  function source(id, mode) {
    const key = `${id}:${mode}`;
    if (!sourceCache.has(key)) {
      const { entry, block } = doors.get(id);
      const c = document.createElement('canvas'); c.width = entry.w; c.height = entry.bottom - entry.y;
      const g = c.getContext('2d'); g.translate(-entry.x, -entry.y); g.imageSmoothingEnabled = false;
      if (block) { g.translate(block.ox, block.oy); window.CircuitBlockArt.draw(g, block, mode); }
      else window.CircuitMap.draw(g, mode);
      sourceCache.set(key, c);
    }
    return sourceCache.get(key);
  }

  function drawRest(g, id, mode, ox = 0, oy = 0) {
    const e = geometry(id);
    if (!e || !materials[e.type]) return;
    g.drawImage(leaf(e, mode === 'night').c, e.x - ox, e.y - oy);
  }

  function draw(g, doorId, mode, age) {
    const e = geometry(doorId), night = mode === 'night';
    if (!e || age <= 0) return;
    if (e.type === 'shutter' || e.type === 'original') {
      if (age < (e.type === 'shutter' ? shutterPhases[1] : phases[1])) return;
      const backdrop = source(doorId, mode), crop = e;
      if (e.type === 'shutter') return drawShutter(g, e, { age, night, backdrop, crop });
      return baseline.draw(g, { x: doors.get(doorId).door.x, visiting: false, age, night, backdrop, crop });
    }
    const { c, leftHinge, handleX, handleY } = leaf(e, night);
    const phase = Math.max(0, phases.findLastIndex(time => age >= time));
    if (phase === 0) return;
    const h = c.height, w = c.width, side = leftHinge ? 1 : -1;
    const pin = leftHinge ? e.x : e.x + w - 1;
    const pinch = Math.max(1, Math.round(w * foreshorten[phase]));
    const projected = w - pinch;
    const start = leftHinge ? pin + projected : e.x;
    const lightEdge = leftHinge ? e.x + w - 1 : e.x;
    const topTilt = Math.round(h * .14 * depth[phase]), bottomTilt = Math.round(h * .17 * depth[phase]);

    px(g, e.x, e.y, w, h, night ? '#473328' : '#654837');
    px(g, start, e.y + 5, pinch, h - 8, night ? '#c4834e' : '#bc895a');
    px(g, lightEdge, e.y + 4, 1, h - 6, night ? '#ffda95' : '#efc790');
    px(g, start, e.bottom - 3, pinch, 2, night ? '#ffdfa2' : '#ffe5ae');
    for (let row = 0; row < Math.min(7, pinch + 1); row++) {
      const spread = Math.floor(row * .65);
      px(g, start - spread, e.sill + row, pinch + spread * 2, 1,
        night ? row < 3 ? '#ffd58e6b' : '#e5b16b3a' : row < 3 ? '#ffdd9275' : '#cda05e3f');
    }
    for (let i = 0; i < projected; i++) {
      const t = i / (projected - 1), col = Math.round(t * (w - 1));
      const top = Math.round(t * topTilt), bottom = Math.round(t * bottomTilt);
      g.drawImage(c, leftHinge ? col : w - 1 - col, 0, 1, h, pin + side * i, e.y + top, 1, h - top - bottom);
      if (i === projected - 1) px(g, pin + side * i, e.y + top, 1, h - top - bottom, '#25383c70');
    }
    const t = (leftHinge ? handleX : w - 1 - handleX) / (w - 1);
    const top = Math.round(t * topTilt), bottom = Math.round(t * bottomTilt);
    px(g, pin + side * Math.round(t * (projected - 1)), e.y + top + Math.round(handleY * (h - top - bottom) / h), 1, 2, '#c5e1d7');
  }

  function hint(g, x, y, scale) {
    g.save(); g.translate(x, y); g.scale(scale, scale);
    px(g, 0, 0, 13, 13, '#18272f');
    px(g, 1, 1, 11, 10, '#a9e9e9');
    px(g, 1, 11, 11, 1, '#49797e');
    px(g, 5, 3, 4, 1, '#151c1f');
    px(g, 5, 3, 1, 6, '#151c1f');
    px(g, 5, 5, 3, 1, '#151c1f');
    px(g, 5, 8, 4, 1, '#151c1f');
    g.restore();
  }

  window.CircuitDoorArt = { geometry, duration, drawRest, draw, hint };
})();
