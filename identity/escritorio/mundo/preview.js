import {
  width, height, cityStyles, offices, worlds, rooms, paintWorld, paintOffice,
} from "../../assets/workspace/concept/mundo.js";
import {
  canWalkStudio, interiors, paintStudio, studioAgents, studioRooms, studioSpawn,
} from "../../assets/workspace/concept/interior-escritorio.js";
import {
  createSpriteAtlas, drawRobot, stepMs,
} from "../../assets/agents/concept/sprites-escritorio/robots.js";

const byId = id => document.getElementById(id);
const canvas = byId("scene");
const ctx = canvas.getContext("2d");
const camera = byId("camera");
const atlas = createSpriteAtlas();
const ground = new Map();
const defaultCityStyle = "portugues";
const grid = 8;
const columns = width / grid;
const rows = height / grid;
const keys = {
  w:[0,-1], a:[-1,0], s:[0,1], d:[1,0],
  ArrowUp:[0,-1], ArrowLeft:[-1,0], ArrowDown:[0,1], ArrowRight:[1,0],
};
const steps = [[1,0], [0,1], [-1,0], [0,-1]];
const positions = new Map();

let worldId;
let world;
let styleId;
let office;
let interiorId;
let board;
let player;
let path = [];
let frameId = 0;
let lastTime = 0;
let stride = 0;
let blocked;

function surface() {
  const layer = document.createElement("canvas");
  layer.width = width;
  layer.height = height;
  return layer;
}

function viewHref(id, person, style, interior) {
  const params = new URLSearchParams({ mundo: id });
  if (id === "cidade" && style) params.set("estilo", style);
  if (person) params.set("escritorio", person);
  if (interior) params.set("interior", interior);
  return "?" + params;
}

function officeLink(person, className) {
  const link = document.createElement("a");
  link.className = className;
  link.textContent = person.name;
  link.href = viewHref(worldId, person.id, styleId);
  link.dataset.office = person.id;
  link.style.setProperty("--office-color", person.color);
  if (office?.id === person.id) link.setAttribute("aria-current", "page");
  return link;
}

function addPostcard(id, candidate, style) {
  const layer = surface();
  paintWorld(layer.getContext("2d"), id, style ?? (id === "cidade" ? defaultCityStyle : null));
  ground.set(style ?? id, layer);
  const link = document.createElement("a");
  link.className = "postcard";
  link.href = viewHref(id, null, style);
  link.dataset.world = id;
  link.style.setProperty("--card-color", candidate.color);
  layer.setAttribute("aria-hidden", "true");
  const label = document.createElement("span");
  if (style) {
    link.dataset.style = style;
    const title = document.createElement("strong");
    const detail = document.createElement("small");
    title.textContent = candidate.title;
    detail.textContent = candidate.description;
    label.append(title, detail);
  } else {
    label.textContent = candidate.title;
  }
  link.append(layer, label);
  byId(style ? "architecture-postcards" : "postcards").append(link);
}

function buildInteriors() {
  for (const [id, candidate] of Object.entries(interiors)) {
    const postcard = document.createElement("a");
    postcard.dataset.interior = id;
    postcard.className = "postcard";
    postcard.href = viewHref("cidade", "teu", defaultCityStyle, id);
    postcard.style.setProperty("--card-color", candidate.color);
    const layer = surface();
    layer.setAttribute("aria-hidden", "true");
    const drawing = layer.getContext("2d");
    paintStudio(drawing, id);
    for (const [index, direction, x, y] of studioAgents) drawRobot(drawing, atlas, index, direction, "idle", 0, x, y);
    drawRobot(drawing, atlas, 0, "norte", "idle", 0, ...studioSpawn);
    const text = document.createElement("span");
    const title = document.createElement("strong");
    const detail = document.createElement("small");
    title.textContent = candidate.title;
    detail.textContent = candidate.description;
    text.append(title, detail);
    postcard.append(layer, text);
    byId("interior-postcards").append(postcard);
  }
}

const doorPoint = b => [b.x + Math.floor(b.w / 2), b.y + b.h + 8];
const toCell = (x, y) => Math.floor(y / grid) * columns + Math.floor(x / grid);
const cellPoint = cell => [(cell % columns + .5) * grid, (Math.floor(cell / columns) + .5) * grid];

function buildObstacles() {
  if (interiorId) {
    return Array.from({length: columns * rows}, (_, cell) => !canWalkStudio(...cellPoint(cell)));
  }
  const rectangles = world.buildings.map(({x,y,w,h}) => [x-2,y-2,w+4,h+3]).concat(world.obstacles);
  return Array.from({length: columns * rows}, (_, cell) => {
    const [x,y] = cellPoint(cell);
    if (x < 8 || y < 8 || x > width - 8 || y > height - 8) return true;
    if (worldId === "costa" && y >= 282 && y < 344 && (x > 49 && x < 92 || x > 573 && x < 616)) return false;
    return rectangles.some(([left, top, w, h]) => x >= left && x < left+w && y >= top && y < top+h);
  });
}

function routeTo(x, y) {
  const origin = toCell(player.x, player.y);
  const target = toCell(x,y);
  if (x < 0 || y < 0 || x >= width || y >= height || blocked[target] || target === origin) return [];
  const queue = [origin];
  const parents = new Map([[origin, null]]);
  for (let i = 0; i < queue.length; i++) {
    const current = queue[i];
    if (current === target) {
      const trail = [];
      for (let cell = current; cell !== origin; cell = parents.get(cell)) trail.push(cellPoint(cell));
      return trail.reverse();
    }
    const x = current % columns;
    const y = Math.floor(current / columns);
    for (const [dx,dy] of steps) {
      const nx = x+dx, ny = y+dy, next = ny*columns+nx;
      if (nx < 0 || nx >= columns || ny < 0 || ny >= rows || blocked[next] || parents.has(next)) continue;
      parents.set(next,current);
      queue.push(next);
    }
  }
  return [];
}

function centerCamera() {
  const scale = canvas.clientWidth / width;
  camera.scrollLeft = player.x * scale - camera.clientWidth / 2;
}

function updateDoor() {
  if (interiorId) {
    const near = player.y >= 332;
    const message = near ? "E · Back to the street" : "";
    if (byId("status").textContent !== message) byId("status").textContent = message;
    return near;
  }
  const close = world.buildings.find(b => {
    const [x,y] = doorPoint(b);
    return Math.hypot(player.x - x, player.y - y) < 19;
  });
  for (const sign of byId("signs").children) sign.toggleAttribute("data-near", sign.dataset.office === offices[close?.index]?.id);
  const message = close ? `E · Entrar · ${offices[close.index].name}` : "";
  if (byId("status").textContent !== message) byId("status").textContent = message;
  return close;
}

function spriteAt(index, direction, action, phase, x, y) {
  ctx.fillStyle = "#1826385e";
  ctx.fillRect(Math.round(x)-5, Math.round(y)-1, 10, 3);
  drawRobot(ctx, atlas, index, direction, action, phase, x, y);
}

function paint() {
  ctx.drawImage(board,0,0);
  if (office) {
    const guests = interiorId ? studioAgents : [[1,"norte",253,121],[2,"norte",363,121],[3,"sul",510,109],[4,"este",149,279],[5,"oeste",139,135]];
    for (const [index, direction, x, y] of guests) {
      spriteAt(index,direction,"idle",0,x,y);
    }
  }
  ctx.strokeStyle = "#fbeba9";
  ctx.strokeRect(Math.round(player.x)-6.5, Math.round(player.y)-1.5, 13, 4);
  spriteAt(0,player.direction,path.length ? "walk" : "idle",Math.floor(stride / (stepMs * .8)),player.x,player.y);
}

function renderView() {
  const keepStudioPosition = Boolean(interiorId);
  cancelAnimationFrame(frameId);
  frameId = 0;
  path = [];
  const params = new URLSearchParams(location.search);
  const requested = params.get("mundo");
  worldId = Object.hasOwn(worlds,requested) ? requested : "costa";
  world = worlds[worldId];
  const style = params.get("estilo");
  styleId = worldId === "cidade" ? (Object.hasOwn(cityStyles,style) ? style : defaultCityStyle) : null;
  const appearance = cityStyles[styleId] ?? world;
  office = offices.find(person => person.id === params.get("escritorio"));
  const interior = params.get("interior");
  interiorId = worldId === "cidade" && office?.id === "teu"
    ? (Object.hasOwn(interiors,interior) ? interior : "estudio") : null;
  const studio = interiors[interiorId];
  document.documentElement.style.setProperty("--accent",studio?.color ?? appearance.color);
  document.title = (office?.name ?? appearance.title) + " · BitBuddies";
  byId("context").textContent = studio?.title ?? (office || styleId ? world.title : "World");
  byId("title").textContent = office?.name ?? appearance.title;
  byId("description").textContent = studio?.description ?? (office ? "Projects, workstations, and shared spaces." : appearance.description);
  byId("back").hidden = !office;
  byId("back").href = viewHref(worldId, null, styleId);
  const compareStyles = worldId === "cidade" && !office;
  byId("style-nav").hidden = !compareStyles;
  byId("interior-nav").hidden = !studio;
  byId("catalogue-link").hidden = interiorId !== "estudio";
  byId("interiores").hidden = !studio;
  byId("arquitetura").hidden = !compareStyles;
  byId("compare-link").href = studio ? "#interiores" : compareStyles ? "#arquitetura" : "#comparar";
  byId("compare-link").textContent = studio ? "Comparar interiores" : compareStyles ? "Compare architectures" : "Comparar ambientes";
  byId("hint").innerHTML = studio ? "<kbd>W A S D</kbd> ou clicar para andar · <kbd>E</kbd> na soleira para sair" : office
    ? "Personal office · Four divisions"
    : "<kbd>W A S D</kbd> or click to walk · Choose a door to enter";
  camera.setAttribute("aria-label",studio ? "Office, use W A S D or arrow keys to walk, by the door, prime and back on the street." : office
    ? "Personal office view" : "Map. Use W A S D or arrow keys to walk by a door, prime E to enter.");
  canvas.setAttribute("aria-label",office ? "Office plant in pixel art" : "Neighborhood in pixel art");
  canvas.style.cursor = office && !studio ? "default" : "";
  byId("status").textContent = "";

  for (const link of document.querySelectorAll("[data-world], [data-style]")) {
    const active = link.dataset.style ? link.dataset.style === styleId : link.dataset.world === worldId;
    if (active) link.setAttribute("aria-current","page");
    else link.removeAttribute("aria-current");
  }
  for (const link of document.querySelectorAll("a[data-interior]")) {
    link.href = viewHref(worldId, "teu", styleId, link.dataset.interior);
    if (link.dataset.interior === interiorId) link.setAttribute("aria-current","page");
    else link.removeAttribute("aria-current");
  }
  byId("addresses").replaceChildren(...offices.map(person => officeLink(person,"address")));
  byId("addresses").hidden = Boolean(studio);
  byId("comparar").hidden = Boolean(studio);
  if (office) {
    board = surface();
    if (studio) {
      paintStudio(board.getContext("2d"),interiorId);
      blocked = buildObstacles();
      if (!keepStudioPosition) positions.delete("interior-teu");
      const [x,y] = positions.get("interior-teu") ?? studioSpawn;
      player = {x,y,direction:"norte"};
    } else {
      paintOffice(board.getContext("2d"),worldId,office);
      player = {x:563,y:191,direction:"oeste"};
    }
    const roomSigns = studio ? studioRooms : rooms.map((room,i) => ({name:office.rooms[i],x:room.x+room.w/2,y:room.y+13}));
    byId("signs").replaceChildren(...roomSigns.map(room => {
      const name = document.createElement("span");
      name.className = "room-name";
      name.textContent = room.name;
      name.style.left = `${room.x / width * 100}%`;
      name.style.top = `${room.y / height * 100}%`;
      return name;
    }));
    if (studio) updateDoor();
  } else {
    board = ground.get(styleId ?? worldId);
    blocked = buildObstacles();
    const [x,y] = positions.get(worldId) ?? world.spawn;
    player = {x,y,direction:"sul"};
    byId("signs").replaceChildren(...world.buildings.map(b => {
      const link = officeLink(offices[b.index],"front-door");
      link.style.left = `${doorPoint(b)[0] / width * 100}%`;
      link.style.top = `${(b.y + b.h - 34) / height * 100}%`;
      link.setAttribute("aria-label",`Entrar · ${offices[b.index].name}`);
      return link;
    }));
    updateDoor();
  }
  paint();
  centerCamera();
}

function go(href, focus = false) {
  if (location.href !== href) history.pushState(null,"",href);
  renderView();
  if (focus) {
    camera.focus({preventScroll:true});
    camera.scrollIntoView({block:"nearest"});
  }
}

function tick(time) {
  const elapsed = Math.min(time - (lastTime || time),35);
  lastTime = time;
  const [x,y] = path[0];
  const dx = x-player.x;
  const dy = y-player.y;
  const distance = Math.hypot(dx,dy);
  player.direction = Math.abs(dx) >= Math.abs(dy) ? dx >= 0 ? "este" : "oeste" : dy >= 0 ? "sul" : "norte";
  const hop = Math.min(distance, elapsed * .044);
  if (distance > hop) {
    player.x += dx / distance * hop;
    player.y += dy / distance * hop;
  } else {
    player.x = x;
    player.y = y;
    path.shift();
  }
  stride += elapsed;
  paint();
  updateDoor();
  centerCamera();
  positions.set(interiorId ? "interior-teu" : worldId,[player.x,player.y]);
  frameId = path.length ? requestAnimationFrame(tick) : 0;
}

function moveTo(x,y) {
  const next = routeTo(x,y);
  if (!next.length) {
    if (toCell(x,y) !== toCell(player.x,player.y) && !updateDoor()) byId("status").textContent = "Pick a free spot.";
    return;
  }
  path = next;
  if (!frameId) {
    lastTime = 0;
    stride = 0;
    frameId = requestAnimationFrame(tick);
  }
}

document.addEventListener("click",event => {
  const a = event.target.closest("a[data-world], a[data-style], a[data-office], a[data-interior], #back");
  if (!a || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  const focus = a.matches("a[data-office], #back");
  go(a.href,focus);
  if (a.classList.contains("postcard")) window.scrollTo({top:0});
});

canvas.addEventListener("click",event => {
  if (office && !interiorId) return;
  const bounds = canvas.getBoundingClientRect();
  const x = (event.clientX - bounds.x) / bounds.width * width;
  const y = (event.clientY - bounds.y) / bounds.height * height;
  const building = !office && world.buildings.find(b => {
    const [doorX,doorY] = doorPoint(b);
    return Math.abs(x-doorX) < 14 && y > doorY-29 && y < doorY-3;
  });
  camera.focus({preventScroll:true});
  if (building) go(new URL(viewHref(worldId,offices[building.index].id,styleId),location.href).href,true);
  else moveTo(x,y);
});
camera.addEventListener("keydown",event => {
  if (event.target !== camera || (office && !interiorId) || event.altKey || event.ctrlKey || event.metaKey) return;
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  if (key === "e" || key === "Enter") {
    const building = updateDoor();
    if (building) {
      const target = interiorId ? byId("back").href : new URL(viewHref(worldId,offices[building.index].id,styleId),location.href).href;
      go(target,true);
    }
    return;
  }
  const delta = keys[key];
  if (!delta) return;
  event.preventDefault();
  const [x,y] = cellPoint(toCell(player.x,player.y));
  const [dx,dy] = delta;
  moveTo(x+dx*grid,y+dy*grid);
});
window.addEventListener("popstate",renderView);
for (const [id, candidate] of Object.entries(worlds)) addPostcard(id, candidate);
for (const [id, candidate] of Object.entries(cityStyles)) addPostcard("cidade", candidate, id);
buildInteriors();
renderView();
