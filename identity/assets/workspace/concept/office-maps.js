export const tile = 16;
export const columns = 36;
export const rows = 20;

// Boxes in tiles. An element of furniture blocks its own base.
const prop = (kind, x, y, w = 2, h = 1) => ({ kind, x, y, w, h });
const desk = (x, y) => prop("desk", x, y);
const planters = points => points.map(([x, y]) => prop("plant", x, y, 1));

export const maps = {
  redacao: {
    name: "Tide Writing",
    description: "A loop around the layout table connects the entrance, workstations, and dispatch area.",
    exterior: "shore",
    color: "#8ccee0",
    floor: ["#536c7a", "#5b7481", "#627a86"],
    wall: ["#283c4a", "#415568", "#8296a1"],
    furniture: ["#24343e", "#6b7573", "#a5a38c", "#cf805e"],
    rooms: [[2, 2, 32, 15]],
    windows: [5, 10, 15, 20, 25, 30].map(x => [x, 2]),
    doors: [[2, 9], [2, 10], [17, 16], [18, 16]],
    props: [
      prop("press", 13, 7, 10, 4), prop("shelf", 4, 3, 5), prop("shelf", 27, 3, 5),
      desk(11, 4), desk(22, 4), desk(28, 7), desk(26, 14), desk(10, 14), desk(5, 7),
      prop("bench", 4, 14, 3), prop("crate", 29, 13, 2, 2), prop("badge", 23, 8, 1),
      prop("writer", 16, 3), prop("writer", 19, 3), prop("lamp", 32, 9, 1),
      prop("lamp", 4, 12, 1), prop("chair", 6, 8, 1), prop("chair", 28, 8, 1),
      prop("chair", 10, 15, 1), prop("chair", 26, 15, 1),
      ...planters([[3, 4], [32, 4], [3, 15], [32, 15]]),
    ],
    zones: [
      ["Editing", 14, 3], ["Provas", 17, 8], ["Expedition", 28, 12], ["Reading", 4, 13],
    ],
    loop: [[8,5],[27,5],[27,12],[8,12]],
    starts: [[8,8],[12,5],[27,6],[25,12],[14,12],[8,12]],
  },
  arquivo: {
    name: "Tape Archive",
    description: "Three galleries wind through steel shelving, with a shortcut through the east corridor.",
    exterior: "utility",
    color: "#d3b9ed",
    floor: ["#898398", "#938b9e", "#a299ab"],
    wall: ["#302a3d", "#534a62", "#81728f"],
    furniture: ["#382f45", "#65596c", "#9a8199", "#c29067"],
    rooms: [[2, 2, 32, 16]],
    windows: [[6, 2], [12, 2], [18, 2], [24, 2], [30, 2]],
    doors: [[4, 17], [5, 17]],
    props: [
      prop("archive", 3, 6, 24, 2), prop("archive", 9, 11, 22, 2),
      desk(8, 3), desk(21, 3), desk(26, 9), desk(14, 9), desk(10, 15), desk(26, 15),
      prop("crate", 3, 3, 2, 2), prop("badge", 6, 15, 1),
      prop("writer", 11, 3), prop("rack", 28, 3, 3, 2), prop("rack", 3, 10, 2, 2),
      prop("lamp", 7, 16, 1), prop("crate", 14, 16, 2),
      prop("chair", 9, 4, 1), prop("chair", 21, 4, 1), prop("chair", 26, 10, 1),
      prop("chair", 14, 10, 1), prop("chair", 10, 16, 1), prop("chair", 27, 16, 1),
      ...planters([[32, 4], [3, 13], [32, 16]]),
    ],
    zones: [
      ["Triage", 13, 4], ["Consulta", 20, 9], ["Returns", 5, 15], ["Galeria leste", 28, 13],
    ],
    loop: [[7,5],[29,5],[29,8],[6,8],[6,14],[32,14],[32,5],[7,5]],
    starts: [[9,5],[22,5],[27,10],[15,10],[11,14],[27,14]],
  },
  central: {
    name: "Clock Center",
    description: "Four open wings intersect in a mosaic square under the central clock.",
    exterior: "courts",
    color: "#bde2b7",
    floor: ["#a6a58b", "#b5b197", "#c4bca1"],
    wall: ["#293e3a", "#49665a", "#7c8e72"],
    furniture: ["#283f3a", "#5d7861", "#859478", "#c8a05d"],
    rooms: [[13, 1, 10, 18], [1, 6, 34, 8]],
    windows: [[14, 1], [19, 1], [3, 6], [7, 6], [25, 6], [30, 6]],
    doors: [[1, 9], [1, 10], [17, 18], [18, 18], [34, 9], [34, 10]],
    props: [
      prop("clock", 16, 2, 4), prop("bench", 3, 7, 4), prop("instrument", 28, 7, 4),
      desk(14, 3), desk(20, 3), desk(31, 10), desk(4, 11),
      prop("charge", 14, 16, 3), prop("charge", 19, 16, 3),
      prop("chair", 14, 4, 1), prop("chair", 21, 4, 1), prop("writer", 8, 7),
      prop("bench", 8, 12, 3), prop("instrument", 25, 12, 3), prop("lamp", 32, 8, 1),
      prop("lamp", 3, 8, 1), prop("rack", 14, 17, 2), prop("rack", 20, 17, 2),
      ...planters([[4, 12], [30, 12], [14, 7], [21, 7], [14, 12], [21, 12]]),
    ],
    zones: [
      ["Controlo", 17, 3], ["Reception", 4, 7], ["Instrumentos", 28, 7], ["Recarga", 17, 17],
    ],
    loop: [[17,5],[17,9],[30,9],[18,9],[18,15],[17,15],[17,10],[6,10],[17,10]],
    starts: [[15,5],[21,5],[30,9],[20,15],[15,15],[6,10]],
  },
};

export function canvasSurface(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function box(ctx, color, x, y, w, h) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

function noise(x, y) {
  return ((Math.imul(x + 67, 4231) ^ Math.imul(y + 17, 12997)) >>> 2) % 31;
}

function paintExterior(ctx, map) {
  const width = columns * tile;
  const height = rows * tile;
  const grids = {
    shore: ["#3b6065", "#426a6c", "#517774", "#80a69a"],
    utility: ["#242432", "#2c2a38", "#3d3748", "#514457"],
    courts: ["#3c5748", "#47644c", "#547452", "#799061"],
  };
  const colors = grids[map.exterior];
  box(ctx, colors[0], 0, 0, width, height);
  for (let y = 0; y < rows; y++) for (let x = 0; x < columns; x++) {
    const n = noise(x, y);
    box(ctx, colors[1 + Number(n > 22)], x * tile, y * tile, 15, 15);
    if (n < 13) {
      box(ctx, colors[3], x * tile + n, y * tile + 5, 1, 2);
      box(ctx, colors[0], x * tile + n + 2, y * tile + 10, 2, 1);
    }
  }

  if (map.exterior === "shore") {
    box(ctx, "#b3a984", 0, 17 * tile, width, 20);
    box(ctx, "#d6c5a1", 0, 17 * tile, width, 2);
    box(ctx, "#3d4e49", 0, 291, width, 3);
    box(ctx, "#385d6f", 0, 294, width, 26);
    for (let x = -2; x < width; x += 19) {
      box(ctx, "#55818a", x, 299 + noise(x, 2) % 9, 7, 1);
      box(ctx, "#507683", x + 4, 311 + noise(x, 4) % 5, 9, 1);
      box(ctx, "#c9bc97", x, 278, 1, 13);
    }
    for (const x of [64, 191, 351, 479]) {
      box(ctx, "#354347", x, 281, 21, 6);
      box(ctx, "#796548", x + 1, 280, 19, 4);
      box(ctx, "#d4ab77", x + 1, 280, 19, 1);
    }
    for (const x of [24, 136, 251, 410, 548]) {
      box(ctx, "#324b51", x, 277, 3, 13);
      box(ctx, "#e0c295", x - 2, 276, 7, 3);
      box(ctx, "#f4dcb2", x - 1, 277, 5, 1);
    }
  }

  if (map.exterior === "utility") {
    for (const x of [11, width - 12]) {
      box(ctx, "#171923", x, 0, 7, height);
      box(ctx, "#76585b", x + 1, 0, 4, height);
      box(ctx, "#ab7c6d", x + 2, 0, 1, height);
      for (let y = 22; y < height; y += 35) box(ctx, "#cab09a", x, y, 7, 3);
    }
    box(ctx, "#665965", 0, 292, width, 3);
    for (let x = 40; x < width - 25; x += 40) {
      box(ctx, "#382f3d", x, 299, 21, 12);
      box(ctx, "#705b70", x + 2, 300, 17, 2);
      box(ctx, "#a47861", x + 17, 307, 2, 2);
    }
  }

  if (map.exterior === "courts") {
    for (const y of [3, 15]) for (const x of [4, 8, 26, 30]) {
      box(ctx, "#30483e", x * tile - 7, y * tile - 2, 33, 25);
      box(ctx, "#647b58", x * tile - 6, y * tile - 2, 31, 2);
      for (let i = 0; i < 4; i++) {
        box(ctx, "#496c4d", x * tile - 3 + i * 7, y * tile + 3, 5, 14);
        box(ctx, "#85a36c", x * tile - 2 + i * 7, y * tile + 5, 3, 3);
        box(ctx, i % 2 ? "#e3c385" : "#bd9c71", x * tile - 1 + i * 7, y * tile + 8, 2, 1);
      }
    }
    box(ctx, "#8c9178", 0, tile * 9, tile * 2, tile * 2);
    box(ctx, "#8c9178", tile * 34, tile * 9, tile * 2, tile * 2);
  }
}

function inRoom(map, x, y) {
  return map.rooms.some(([left, top, w, h]) => x >= left && x < left + w && y >= top && y < top + h);
}

function paintInteriorTile(ctx, map, x, y, n) {
  const px = x * tile;
  const py = y * tile;
  const [shade, base, light] = map.floor;
  box(ctx, n < 7 ? light : base, px, py, 15, 15);
  if (n < 12) box(ctx, light, px + n, py + 6, 3, 1);
  if (map.exterior === "shore" && x >= 11 && x <= 24 && y >= 6 && y <= 11) {
    box(ctx, "#485b63", px, py, tile, tile);
    box(ctx, n < 7 ? "#68706c" : "#616c68", px + 1, py, 14, 15);
    if (y === 6 || y === 11) box(ctx, "#a28b71", px, py + (y === 6 ? 2 : 12), tile, 1);
    if (x === 11 || x === 24) box(ctx, "#a28b71", px + (x === 11 ? 1 : 13), py, 1, tile);
  }
  if (map.exterior === "utility") {
    if ([5, 8, 14].includes(y) && x % 3 === 1) {
      box(ctx, "#674c65", px + 5, py + 11, 6, 1);
      box(ctx, "#beaa94", px + 7, py + 10, 2, 3);
    }
    if (x === 32 || x === 7 && y >= 8) box(ctx, "#b0a1ac", px + 7, py + 3, 1, 7);
  }
  if (map.exterior === "courts" && x >= 15 && x <= 20 && y >= 7 && y <= 12) {
    box(ctx, x % 2 === y % 2 ? "#bba982" : "#aaa27c", px, py, tile, tile);
    box(ctx, "#d6c69c", px + 7, py + 7, 2, 2);
    if (x === 15 || x === 20) box(ctx, shade, px + (x === 15 ? 1 : 14), py, 1, tile);
    if (y === 7 || y === 12) box(ctx, shade, px, py + (y === 7 ? 1 : 14), tile, 1);
  }
}

export function createFloor(map) {
  const canvas = canvasSurface(columns * tile, rows * tile);
  const ctx = canvas.getContext("2d");
  const blocked = Array.from({ length: rows }, () => Array(columns).fill(true));
  paintExterior(ctx, map);
  for (let y = 0; y < rows; y++) for (let x = 0; x < columns; x++) {
    if (!inRoom(map, x, y)) continue;
    const px = x * tile;
    const py = y * tile;
    const n = noise(x, y);
    const [shade] = map.floor;
    const [deepWall, wall, rim] = map.wall;
    const sides = {
      left: !inRoom(map, x - 1, y), right: !inRoom(map, x + 1, y),
      rear: !inRoom(map, x, y - 1), front: !inRoom(map, x, y + 1),
    };
    const edge = Object.values(sides).some(Boolean);
    const door = map.doors.some(([dx, dy]) => dx === x && dy === y);
    const window = map.windows.some(([wx, wy]) => wx === x && wy === y);

    box(ctx, shade, px, py, tile, tile);
    if (edge && !door) {
      box(ctx, deepWall, px, py, tile, tile);
      if (sides.rear || sides.front) {
        box(ctx, wall, px, py + 1, tile, sides.rear ? 12 : 6);
        box(ctx, rim, px, py + 1, tile, 1);
      } else {
        box(ctx, wall, px + (sides.left ? 8 : 0), py, 7, tile);
        box(ctx, rim, px + (sides.left ? 13 : 2), py, 1, tile);
      }
      if (window) {
        box(ctx, "#243c48", px + 1, py + 4, 14, 8);
        box(ctx, map.exterior === "utility" ? "#c3a2c9" : "#a0c7c7", px + 2, py + 5, 12, 5);
        box(ctx, "#577381", px + 7, py + 5, 1, 5);
      }
      continue;
    }
    blocked[y][x] = false;
    paintInteriorTile(ctx, map, x, y, n);
    if (door) box(ctx, rim, px, py + 12, tile, 2);
  }
  for (const prop of map.props) {
    for (let y = prop.y; y < prop.y + prop.h; y++) {
      for (let x = prop.x; x < prop.x + prop.w; x++) blocked[y][x] = true;
    }
  }
  return { canvas, blocked };
}

function table(ctx, x, y, w, h, colors) {
  const [dark, base, light] = colors;
  box(ctx, "#18232944", x + 2, y + 4, w + 1, h);
  box(ctx, dark, x, y, w, h);
  box(ctx, base, x + 1, y + 1, w - 2, h - 5);
  box(ctx, light, x + 2, y + 1, w - 4, 2);
}

export function drawProp(ctx, map, item) {
  const x = item.x * tile + 1;
  const y = item.y * tile + 1;
  const w = item.w * tile - 2;
  const h = item.h * tile - 2;
  const [dark, base, light, accent] = map.furniture;

  switch (item.kind) {
    case "desk":
      table(ctx, x, y, w, h, map.furniture);
      box(ctx, "#23313b", x + 4, y + 1, 10, 8);
      box(ctx, "#8fc1cb", x + 5, y + 2, 8, 4);
      box(ctx, "#d1e3d8", x + 6, y + 3, 3, 1);
      box(ctx, accent, x + 22, y + 3, 4, 4);
      box(ctx, dark, x + 16, y + 10, 6, 5);
      box(ctx, light, x + 17, y + 11, 4, 2);
      break;
    case "press":
      table(ctx, x, y, w, h, ["#263642", "#b1a384", "#d4c7a5"]);
      for (let i = 0; i < 8; i++) {
        const px = x + 8 + 18 * i;
        const py = y + 7 + noise(i, 3) % 23;
        box(ctx, "#776d60", px + 2, py + 2, 13, 18);
        box(ctx, i % 3 === 0 ? "#dca584" : "#e9d9af", px, py, 13, 17);
        box(ctx, i % 3 === 0 ? "#935549" : "#786c63", px + 2, py + 3, 9, 2);
        box(ctx, "#a39881", px + 2, py + 7, 6, 1);
        box(ctx, "#a39881", px + 2, py + 9, 8, 1);
        box(ctx, "#a39881", px + 2, py + 11, 7, 1);
      }
      box(ctx, "#824d42", x + 12, y + h - 12, w - 24, 2);
      break;
    case "archive":
    case "shelf":
      table(ctx, x, y, w, h, map.furniture);
      for (let dx = 3; dx < w - 8; dx += 11) {
        const n = noise(item.x + dx, item.y);
        const depth = h - 8 - n % 4;
        box(ctx, n % 3 ? light : accent, x + dx, y + 4, 8, depth);
        box(ctx, dark, x + dx, y + 5 + Math.floor(depth / 2), 8, 2);
        box(ctx, "#e7cfab", x + dx + 2, y + 5, 4, 2);
      }
      if (item.kind === "archive") {
        box(ctx, accent, x, y + h - 5, w, 1);
        for (let dx = 0; dx < w; dx += 32) box(ctx, dark, x + dx, y + 2, 2, h - 3);
      }
      break;
    case "chair":
      box(ctx, "#1a303969", x + 6, y + 8, 6, 5);
      box(ctx, dark, x + 5, y + 4, 7, 8);
      box(ctx, light, x + 6, y + 5, 5, 4);
      box(ctx, base, x + 6, y + 3, 5, 2);
      break;
    case "writer":
      table(ctx, x, y, w, h, map.furniture);
      box(ctx, "#d7c5a1", x + 8, y + 2, 9, 5);
      box(ctx, dark, x + 6, y + 5, 13, 5);
      for (let dx = 8; dx <= 16; dx += 2) box(ctx, light, x + dx, y + 7, 1, 2);
      box(ctx, accent, x + 23, y + 5, 3, 2);
      break;
    case "rack":
      table(ctx, x, y, w, h, map.furniture);
      for (let dx = 4; dx < w - 5; dx += 6) {
        box(ctx, dark, x + dx, y + 3, 4, h - 6);
        box(ctx, "#b0c0b2", x + dx + 1, y + 5, 2, 1);
        box(ctx, accent, x + dx + 1, y + h - 6, 2, 1);
      }
      break;
    case "lamp":
      box(ctx, "#d9b67242", x, y + 4, 15, 10);
      box(ctx, dark, x + 5, y + 6, 5, 6);
      box(ctx, "#eabd7e", x + 4, y + 4, 7, 4);
      box(ctx, "#ffe5b3", x + 6, y + 4, 4, 2);
      break;
    case "clock":
      table(ctx, x, y - 7, w, h + 7, map.furniture);
      box(ctx, "#1a312b", x + 20, y - 10, 22, 22);
      box(ctx, "#e0ca94", x + 22, y - 8, 18, 18);
      box(ctx, accent, x + 23, y - 7, 16, 16);
      box(ctx, "#354c42", x + 30, y - 5, 2, 8);
      box(ctx, "#354c42", x + 30, y + 1, 6, 2);
      break;
    case "instrument":
      table(ctx, x, y, w, h, map.furniture);
      for (let dx = 5; dx < w - 5; dx += 14) {
        box(ctx, dark, x + dx, y + 2, 10, 7);
        box(ctx, "#a8dbc2", x + dx + 1, y + 3, 5, 3);
        box(ctx, accent, x + dx + 7, y + 6, 2, 2);
      }
      break;
    case "charge":
      table(ctx, x, y, w, h, map.furniture);
      box(ctx, dark, x + 4, y + 3, w - 8, 6);
      box(ctx, "#bad5a7", x + 9, y + 5, 8, 2);
      box(ctx, accent, x + w - 10, y + 5, 3, 2);
      break;
    case "plant":
      box(ctx, "#513f40", x + 4, y + 8, 6, 5);
      box(ctx, "#2d4e45", x + 2, y + 5, 11, 5);
      box(ctx, "#607d51", x + 4, y + 3, 6, 5);
      box(ctx, "#91ab68", x + 5, y + 3, 3, 2);
      break;
    case "crate":
      table(ctx, x + 3, y + 3, w - 6, h - 6, [dark, "#927a5e", "#b7a488"]);
      box(ctx, "#665c51", x + 5, y + 10, w - 10, 2);
      box(ctx, "#d6c39e", x + 8, y + 6, 4, 3);
      break;
    case "badge":
      box(ctx, "#323b40", x + 1, y + 2, 13, 10);
      box(ctx, "#b8bfc0", x + 3, y + 6, 9, 4);
      box(ctx, "#b8bfc0", x + 8, y + 4, 4, 3);
      box(ctx, "#35434b", x + 5, y + 7, 1, 2);
      box(ctx, "#35434b", x + 9, y + 7, 1, 2);
      break;
    default:
      table(ctx, x, y, w, h, map.furniture);
  }
}

export function route(blocked, start, target) {
  const key = ([x, y]) => y * columns + x;
  const previous = new Map([[key(start), null]]);
  const queue = [start];
  if (blocked[target[1]]?.[target[0]] !== false) return [];
  for (let index = 0; index < queue.length; index++) {
    const current = queue[index];
    if (key(current) === key(target)) {
      const path = [];
      for (let node = current; previous.get(key(node)); node = previous.get(key(node))) path.push(node);
      return path.reverse();
    }
    const [x, y] = current;
    for (const next of [[x+1,y],[x,y+1],[x-1,y],[x,y-1]]) {
      if (blocked[next[1]]?.[next[0]] !== false || previous.has(key(next))) continue;
      previous.set(key(next), current);
      queue.push(next);
    }
  }
  return [];
}
