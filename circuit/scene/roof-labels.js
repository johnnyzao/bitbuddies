'use strict';
window.CircuitRoofLabels = { mount(layer, root, canvas, minimap, motion, doors, anchorFor, walk) {
  const rows = new Map();
  const ruler = document.createElement('canvas').getContext('2d');
  let officesKey = '', viewKey = '', selected, illumination;
  let canvasRect = null, minimapRect = null;
  const collides = (a, b) => a.x < b.x + b.w + 4 && a.x + a.w + 4 > b.x && a.y < b.y + b.h + 4 && a.y + a.h + 4 > b.y;
  function measureRects() {
    const map = canvas.getBoundingClientRect();
    canvasRect = map.width && map.height ? { left: map.left, top: map.top, width: map.width, height: map.height } : null;
    if (minimap?.getClientRects().length) {
      const nav = minimap.getBoundingClientRect();
      minimapRect = nav.width && nav.height ? { left: nav.left, top: nav.top, width: nav.width, height: nav.height } : null;
    } else {
      minimapRect = null;
    }
    viewKey = '';
  }
  function invalidateRects() {
    canvasRect = null;
    minimapRect = null;
    viewKey = '';
  }
  if (typeof ResizeObserver === 'function') {
    const observer = new ResizeObserver(invalidateRects);
    observer.observe(canvas);
    if (minimap) observer.observe(minimap);
  }
  addEventListener('resize', invalidateRects);
  document.fonts?.addEventListener('loadingdone', () => { viewKey = ''; });

  function sync(street) {
    const offices = street?.offices.filter(office => office.name && doors.has(office.addressId)) ?? [];
    const key = JSON.stringify([street?.self.id, offices.map(({id, name, addressId, activity}) => [id, name, addressId, activity])]);
    if (key === officesKey) return;
    officesKey = key;
    viewKey = '';
    const stale = new Set(rows.keys());
    for (const { id, name, addressId, activity } of offices) {
      let row = rows.get(id);
      if (!row) {
        const button = document.createElement('button');
        const caption = document.createElement('span');
        button.type = 'button';
        button.className = 'roof-label';
        button.dataset.office = id;
        for (const className of ['nameplate-reflection', 'nameplate-chassis', 'nameplate-lights']) {
          const part = document.createElement('span');
          part.className = className;
          part.setAttribute('aria-hidden', 'true');
          button.append(part);
        }
        caption.className = 'nameplate-caption';
        button.append(caption);
        layer.append(button);
        row = { button, caption };
        rows.set(id, row);
        button.dataset.offscreen = 'true';
        button.addEventListener('focus', () => {
          if (button.dataset.offscreen === 'true') motion.focus(row.anchor, false, true);
          viewKey = '';
        });
        button.addEventListener('click', () => walk(row.door, false, id));
      }
      row.door = doors.get(addressId);
      row.anchor = anchorFor(row.door);
      row.name = name;
      row.caption.textContent = name;
      const status = { working: 'Agentes a trabalhar', quiet: 'Escritório ligado', offline: 'Escritório desligado' }[activity];
      if (status) row.button.dataset.activity = activity;
      else delete row.button.dataset.activity;
      row.button.title = status ? name + ' · ' + status : name;
      row.button.dataset.own = String(id === street.self.id);
      row.button.setAttribute('aria-label', name + (status ? ' · ' + status : id === street.self.id ? ' · o teu escritório' : ' · escritório'));
      stale.delete(id);
    }
    for (const id of stale) { rows.get(id).button.remove(); rows.delete(id); }
  }

  function setLight(night) {
    const level = night.toFixed(3);
    if (level === illumination) return;
    illumination = level;
    layer.style.setProperty('--nameplate-light', level);
  }
  function place(wide, visible) {
    layer.hidden = !visible;
    if (!rows.size || !visible) return;
    if (!canvasRect) measureRects();
    if (!canvasRect) return;
    const map = canvasRect;
    const { width, height } = map;
    const { scale, ox, oy } = motion.transform(), zoom = motion.zoomLevel;
    const active = root.activeElement?.dataset.office;
    const key = [scale, ox, oy, width, height, active, selected, wide].join(':');
    if (viewKey === key) return;
    viewKey = key;
    const font = wide ? 11 : Math.round(Math.min(21, Math.max(12, zoom * 10)));
    const pad = wide ? 4 : Math.round(Math.min(8, Math.max(5, zoom * 3.5)));
    ruler.font = font + 'px "Jersey 15", Jersey, monospace';
    const placed = [];
    if (minimapRect) {
      placed.push({ x: minimapRect.left - map.left, y: minimapRect.top - map.top, w: minimapRect.width, h: minimapRect.height });
    }
    const ordered = [...rows].sort(([a], [b]) =>
      Number(b === active) - Number(a === active) || Number(b === selected) - Number(a === selected));
    for (const [id, { button, name, anchor }] of ordered) {
      const point = motion.screen(anchor.x, anchor.y);
      // The camera already reports CSS pixels, independent of canvas density.
      const x = Math.round(point.x), y = Math.round(point.y);
      const w = Math.ceil(ruler.measureText(name).width) + 2 * pad, h = Math.ceil(font * .86 + 4.5);
      const at = { x: x - w / 2, y: y - h, w, h };
      const offscreen = x + w / 2 <= 0 || x - w / 2 >= width || y <= 0 || y - h >= height;
      let compact = false;
      if (!offscreen) {
        compact = wide && id !== active && id !== selected && placed.some(other => collides(at, other));
        placed.push(compact ? { x: x - 7, y: y - 13, w: 14, h: 13 } : at);
      }
      button.dataset.offscreen = String(offscreen);
      button.dataset.compact = String(compact);
      button.dataset.target = String(selected === id);
      button.style.setProperty('--roof-x', x + 'px');
      button.style.setProperty('--roof-y', y + 'px');
      button.style.setProperty('--nameplate-size', font + 'px');
      button.style.setProperty('--nameplate-pad', pad + 'px');
      button.style.setProperty('--nameplate-spill', Math.round(Math.min(15, Math.max(7, zoom * 7))) + 'px');
    }
  }
  return { sync, place, setLight, invalidate: invalidateRects, select(id) { selected = id; } };
} };
