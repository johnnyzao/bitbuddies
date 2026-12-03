import { paintGarden } from './jardim.js';
import { loadTraffic, paintSideDoor, paintStreet, paintTraffic, roadHeight, roadTop } from './rua.js';

export function paintFarolGround(ctx, bounds, withStreet) {
  paintGarden(ctx, bounds, withStreet);
  if (withStreet) paintStreet(ctx, bounds);
  ctx.fillStyle = '#384b5063';
  ctx.fillRect(53, 22, 582, 323);
}

export function paintFarolBuilding(ctx, studio, withStreet) {
  ctx.drawImage(studio, 48, 16, 576, 319, 48, 16, 576, 319);
  for (const [x, width] of [[48, 128], [224, 400]]) {
    ctx.drawImage(studio, x, 335, width, 2, x, 335, width, 2);
  }
  if (withStreet) paintSideDoor(ctx, studio);
}

export function farolBackdrop(plane, map) {
  const ctx = plane.getContext('2d', { alpha: false });
  const scenery = document.createElement('canvas');
  const ground = scenery.getContext('2d', { alpha: false });
  let active = false;
  let dirty = true;
  let traffic;
  let bounds;
  let seconds = 0;
  let previousTime = 0;

  function drawTraffic() {
    const y = Math.max(bounds.top, roadTop);
    const height = Math.min(bounds.bottom, roadTop + roadHeight) - y;
    if (height <= 0) return;
    ctx.drawImage(scenery, 0, y - bounds.top, plane.width, height, bounds.left, y, plane.width, height);
    paintTraffic(ctx, bounds, seconds);
  }

  function refresh() {
    const view = map.getBoundingClientRect();
    const scale = view.width / map.width;
    if (!scale) return;
    const left = Math.floor(-view.left / scale);
    const top = Math.floor(-view.top / scale);
    const right = Math.ceil((innerWidth - view.left) / scale);
    const bottom = Math.ceil((innerHeight - view.top) / scale);
    plane.style.left = `${view.left + left * scale}px`;
    plane.style.top = `${view.top + top * scale}px`;
    plane.style.width = `${(right - left) * scale}px`;
    plane.style.height = `${(bottom - top) * scale}px`;
    if (bounds && left === bounds.left && top === bounds.top && right === bounds.right && bottom === bounds.bottom) return;
    bounds = { left, top, right, bottom };
    plane.width = scenery.width = right - left;
    plane.height = scenery.height = bottom - top;
    ground.setTransform(1, 0, 0, 1, -left, -top);
    paintFarolGround(ground, bounds, true);
    ctx.setTransform(1, 0, 0, 1, -left, -top);
    ctx.drawImage(scenery, left, top);
    drawTraffic();
  }

  return {
    setActive(value) {
      if (active === value) return;
      active = value;
      plane.hidden = !value;
      previousTime = 0;
      if (value) {
        dirty = true;
        traffic ??= loadTraffic().then(() => { if (active && bounds) drawTraffic(); }).catch(error => {
          console.error('Unable to load cars from the Lighthouse Garden.', error);
        });
      }
    },
    invalidate() { dirty = true; },
    tick(time, moving) {
      if (!active) return;
      if (dirty) {
        dirty = false;
        refresh();
      }
      if (!moving || document.hidden || !bounds) {
        previousTime = 0;
        return;
      }
      if (!previousTime) previousTime = time;
      if (time - previousTime < 32) return;
      seconds += Math.min(time - previousTime, 64) / 1000;
      previousTime = time;
      drawTraffic();
    },
  };
}
