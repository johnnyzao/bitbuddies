import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';
import { canStand, clearPath as clearFootprintPath, FOOTPRINT, reachableStep as reachableFootprintStep } from './motion-core.mjs';

// These approved R09 scripts are pure layout data. The browser loads the same
// files, so the service cannot accidentally validate a different street layout.
const context = createContext({ window: {} });
for (const filename of ['layout.js', 'environment-layout.js', 'blocks-layout.js']) {
  const file = new URL('./scene/' + filename, import.meta.url);
  runInContext(readFileSync(file, 'utf8'), context, { filename });
}
const { all: { layout }, tile, at, levelFor } = context.window.CircuitNetwork;
export { levelFor };
export const addresses = Object.freeze(Array.from(layout.doors, door => door.id));
export const initialOffices = at(0).layout.doors.length;
export const addressSet = new Set(addresses);
const doors = new Map(Array.from(layout.doors, door => [door.id, door]));
export const visitDistance = 24;
export const tileSize = tile;
export const footprint = FOOTPRINT;
const bounds = { width: layout.width, height: layout.height };

export function walkable(x, y, level = 0) {
  return canStand(x, y, at(level).layout.canStep, bounds);
}

export function clearPath(a, b, level = 0) {
  return clearFootprintPath(a, b, (x, y) => walkable(x, y, level));
}

export function reachableStep(a, b, budget, level = 0) {
  return reachableFootprintStep(a, b, budget, (x, y) => walkable(x, y, level));
}

export function spawnFor(addressId) {
  const index = addresses.indexOf(addressId);
  return { x: layout.start.x + (index % 8) * 24, y: layout.start.y, dir: 'right', moving: false };
}

export function atDoor(addressId, position, level = 0) {
  const door = doors.get(addressId);
  return Boolean(door && Math.hypot(position.x - door.x, position.y - door.y) <= visitDistance && clearPath(position, door, level));
}
