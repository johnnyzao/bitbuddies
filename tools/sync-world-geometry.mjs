import { readFile, writeFile } from 'node:fs/promises';
import { width, height, offices, worlds } from '../identity/assets/workspace/concept/mundo.js';
import { canWalkFarol, canWalkStudio, farolExit, farolSpawn, studioRooms, studioSpawn } from '../identity/assets/workspace/concept/interior-escritorio.js';

const grid = 8;
const city = worlds.cidade;
const rectContains = ([left, top, w, h], x, y) => x >= left && x < left + w && y >= top && y < top + h;
const obstacles = city.buildings.map(({ x, y, w, h }) => [x - 2, y - 2, w + 4, h + 3]).concat(city.obstacles);

function walkable(test) {
  return Array.from({ length: height / grid }, (_, row) =>
    Array.from({ length: width / grid }, (_, col) => test((col + .5) * grid, (row + .5) * grid) ? '.' : '#').join(''));
}

const rooms = studioRooms.map(({ name, x, y }) => ({ name, at: [x, y] }));
const geometry = {
  width, height, grid,
  street: {
    spawn: city.spawn,
    walkable: walkable((x, y) => x >= 8 && y >= 8 && x <= width - 8 && y <= height - 8 &&
      !obstacles.some(rect => rectContains(rect, x, y))),
    buildings: city.buildings.map(({ index, x, y, w, h }) => ({
      id: offices[index].id, name: offices[index].name, demo: index !== 0,
      at: [x + Math.floor(w / 2), y + h + 8], label: [x + Math.floor(w / 2), y + h - 34],
      rooms: index === 0 ? rooms : rooms.map((room, i) => ({ ...room, name: offices[index].rooms[[1, 2, 0, 3][i]] })),
    })),
  },
  office: { spawn: studioSpawn, exit: [200, 356], walkable: walkable(canWalkStudio) },
  homeOffice: { spawn: farolSpawn, exit: farolExit, walkable: walkable(canWalkFarol),
    roomWalkable: Array.from({ length: 4 }, (_, mask) => walkable((x, y) => canWalkFarol(x, y, mask))) },
};
const path = new URL('../bitbuddies-backend/src/assets/bitbuddies-world-geometry.json', import.meta.url);
const output = `${JSON.stringify(geometry, null, 2)}\n`;
if (process.argv.includes('--check')) {
  if ((await readFile(path, 'utf8')).replaceAll('\r\n', '\n') !== output) throw Error('Geometry is out of date.');
} else {
  await writeFile(path, output);
}
