import { loadHumanAtlas, drawPreviewHuman } from "../../../../agents/human-previews/atlas.js";
import { paintStudioSurface } from "../../interior-escritorio.js";
import { canvas, loadInventory, renderSprite, spriteSpec } from "./collection.js";

const byId = id => document.getElementById(id);
const items = byId("items");
const familyControl = byId("family");
const variantControl = byId("variant");
const stateControl = byId("state");
const detailControl = byId("detail");
const context = byId("context").getContext("2d");

const variants = {
  wood: "Natural wood", white: "Claro", dark: "Escuro", black: "Preto", blue: "Blue",
  red: "Red", green: "Green", gray: "Cinzento", yellow: "Yellow",
  h: "Horizontal", v: "Vertical", end: "Terminal",
  code: "Code", coffee: "Coffee", rocket: "Rocket", cat: "Gato", bug: "Inseto", ship_it: "Launch",
  on: "Connected", off: "Disconnected", plain: "Flat panel", drawers: "With drawers",
  up: "Norte", down: "Sul", left: "Oeste", right: "Este",
  fern: "Feto", succulent: "Suculenta", flower: "Flor", palm: "Palmeira", ficus: "Figueira",
  monstera: "Adam’s ribs", bonsai: "Bonsai",
};
const states = {
  elevator: ["Closed", "Aberto a ¼", "Aberto a ½", "Aberto a ¾", "Aberto"],
  coffee_machine: ["At rest", "Making coffee"],
  toilet_stall: ["Livre", "Ocupada"],
};

function setOptions(select, options, value) {
  select.replaceChildren(...options.map(([key, label]) => new Option(label, key)));
  select.value = value;
  select.parentElement.hidden = options.length <= 1;
}

function makeThumbnail(spec) {
  const sample = renderSprite(spec);
  const layer = canvas(68, 41);
  const ratio = Math.min(1, 66 / sample.width, 39 / sample.height);
  const w = Math.round(sample.width * ratio);
  const h = Math.round(sample.height * ratio);
  const ctx = layer.getContext("2d");
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(sample, Math.round((68 - w) / 2), Math.round((41 - h) / 2), w, h);
  const frame = document.createElement("span");
  frame.className = "item-art";
  frame.setAttribute("aria-hidden", "true");
  frame.append(layer);
  return frame;
}

function optionIndex(value, length, offset = 0) {
  const index = Number(value) - offset;
  return Number.isInteger(index) && index >= 0 && index < length ? index : 0;
}

function stage(spec, family, sample, atlas) {
  const { width, height } = context.canvas;
  const tile = family === "kitchen" || family === "restroom";
  const floor = tile ? "ceramica" : family === "reception" ? "calcario-rececao" : "soalho";
  const floorY = 56;
  paintStudioSurface(context, floor, 0, floorY, width, height - floorY);
  paintStudioSurface(context, "parede-de-cal", 0, 0, width, floorY);
  if (tile) paintStudioSurface(context, "azulejo", 0, floorY - 14, width, 14);

  const wall = spec.mount === "wall";
  const tall = spec.kind === "elevator" || spec.kind === "door_frame";
  const x = 85 - spec.anchor[0];
  const y = wall ? (tall ? floorY - spec.height + 4 : 18 - spec.anchor[1]) : 91 - spec.anchor[1];
  const sampleRight = x + spec.width;
  const agentX = Math.max(139, sampleRight + 15);
  context.drawImage(sample, x, y);
  context.fillStyle = "#38312e44";
  context.fillRect(agentX - 8, 93, 16, 2);
  drawPreviewHuman(context, atlas, 0, "oeste", agentX, 93);
}

async function init() {
  const inventory = loadInventory();
  const { furniture, families } = inventory;
  const atlas = await loadHumanAtlas();
  const cards = new Map();
  let selected;

  for (const { id, title } of families) familyControl.add(new Option(title, id));
  byId("inventory-count").textContent = `${furniture.length} parts · ${inventory.totalFurniture} PNGs`;

  for (const entry of furniture) {
    const li = document.createElement("li");
    const button = document.createElement("button");
    button.className = "item";
    button.type = "button";
    button.setAttribute("aria-pressed", "false");
    const title = document.createElement("span");
    title.textContent = entry.title;
    if (entry.count > 1) {
      const count = document.createElement("small");
      count.textContent = `${entry.count} versions`;
      title.append(count);
    }
    button.append(makeThumbnail(spriteSpec(entry, entry.options[0], 0, 0)), title);
    button.onclick = () => show(entry, null, 0, 0, true);
    li.append(button);
    cards.set(entry.kind, { li, button });
    items.append(li);
  }

  function filter() {
    for (const entry of furniture) cards.get(entry.kind).li.hidden = Boolean(familyControl.value && familyControl.value !== entry.family);
  }

  function show(entry, wantedVariant, state, seed, save) {
    cards.get(selected?.kind)?.button.setAttribute("aria-pressed", "false");
    cards.get(entry.kind).button.setAttribute("aria-pressed", "true");
    selected = entry;
    const variant = entry.options.includes(wantedVariant) ? wantedVariant : entry.options[0];
    setOptions(variantControl, entry.options.map(key => [key ?? "", variants[key] ?? "Base"]), variant ?? "");
    setOptions(stateControl, Array.from({ length: entry.states }, (_, i) => [i, states[entry.kind]?.[i] ?? "Base"]), state);
    setOptions(detailControl, Array.from({ length: entry.seeds }, (_, i) => [i, i + 1]), seed);

    const spec = spriteSpec(entry, variant, state, seed);
    const sample = renderSprite(spec);
    byId("piece-title").textContent = entry.title;
    byId("design").textContent = families.find(({ id }) => id === entry.family).title;
    byId("dimensions").textContent = `${spec.width} × ${spec.height} px · ${entry.mount === "wall" ? "Wall" : "Floor"}`;
    byId("download").href = "png/" + spec.filename;
    byId("download").download = spec.filename;
    for (const [id, scale] of [["native", 1], ["zoom", 4]]) {
      const view = canvas(spec.width, spec.height);
      view.getContext("2d").drawImage(sample, 0, 0);
      view.style.width = spec.width * scale + "px";
      view.style.height = spec.height * scale + "px";
      view.setAttribute("role", "img");
      view.setAttribute("aria-label", `${entry.title} a ${scale}×`);
      byId(id).replaceChildren(view);
    }
    context.canvas.setAttribute("aria-label", `${entry.title} among the office materials, next to a BitBuddies robot`);
    stage(spec, entry.family, sample, atlas);

    if (save) {
      const url = new URL(location.href);
      url.search = new URLSearchParams({
        peca: entry.kind, ...(variant && { variante: variant }),
        ...(entry.states > 1 && { estado: state }), ...(entry.seeds > 1 && { detalhe: seed + 1 }),
      });
      if (url.href !== location.href) history.pushState(null, "", url);
    }
  }

  function fromUrl() {
    const params = new URLSearchParams(location.search);
    const entry = furniture.find(item => item.kind === params.get("peca")) ?? furniture[0];
    if (familyControl.value && entry.family !== familyControl.value) familyControl.value = "";
    filter();
    show(entry, params.get("variante"), optionIndex(params.get("estado"), entry.states), optionIndex(params.get("detalhe"), entry.seeds, 1), false);
  }

  familyControl.addEventListener("change", () => {
    filter();
    if (familyControl.value && selected.family !== familyControl.value) {
      show(furniture.find(entry => entry.family === familyControl.value), null, 0, 0, true);
    }
  });
  for (const select of [variantControl, stateControl, detailControl]) {
    select.addEventListener("change", () => show(selected, variantControl.value, Number(stateControl.value), Number(detailControl.value), true));
  }
  window.addEventListener("popstate", fromUrl);
  fromUrl();
  byId("workspace").hidden = false;
}

try {
  init();
} catch (error) {
  byId("error").textContent = error.message;
  byId("error").hidden = false;
}
