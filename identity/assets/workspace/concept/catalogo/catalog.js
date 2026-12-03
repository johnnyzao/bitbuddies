import { loadHumanAtlas, drawPreviewHuman } from "../../../agents/human-previews/atlas.js";
import { canWalkStudio, paintStudio, studioAgents, studioSpawn } from "../interior-escritorio.js";
import { entries, families, paintSample, spriteSpec } from "./inventory.js";

const byId = id => document.getElementById(id);
const familyControl = byId("family");
const sizeControl = byId("size");
const items = byId("items");
const context = byId("context").getContext("2d");
const samples = new Map();

function canvas(w,h) {
  const layer = document.createElement("canvas");
  layer.width = w;
  layer.height = h;
  return layer;
}

const studio = canvas(672,384);
const studioContext = studio.getContext("2d");
const atlas = await loadHumanAtlas();
paintStudio(studioContext,"estudio");
const actors = [...studioAgents,[0,"norte",...studioSpawn]];
for (const [index,dir,x,y] of actors) drawPreviewHuman(studioContext,atlas,index,dir,x,y);

let selected;
let size;

function renderSample(entry,variant) {
  const spec = spriteSpec(entry,variant);
  if (samples.has(spec.filename)) return samples.get(spec.filename);
  const sample = canvas(spec.width,spec.height);
  paintSample(sample.getContext("2d"),entry,variant);
  samples.set(spec.filename,sample);
  return sample;
}

function appendThumb(entry,button) {
  const backing = document.createElement("span");
  backing.className = "item-art";
  backing.setAttribute("aria-hidden","true");
  const art = canvas(68,41);
  const sample = renderSample(entry,entry.variants[0]);
  const scale = Math.min(1,66/sample.width,39/sample.height);
  const w = Math.round(sample.width*scale);
  const h = Math.round(sample.height*scale);
  const ctx = art.getContext("2d");
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(sample,Math.floor((68-w)/2),Math.floor((41-h)/2),w,h);
  backing.append(art);
  button.append(backing);
}

function drawInventory() {
  const shown = entries.filter(entry => !familyControl.value || entry.family === familyControl.value);
  items.replaceChildren(...shown.map(entry => {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "item";
    button.dataset.piece = entry.id;
    button.setAttribute("aria-pressed",String(selected?.id===entry.id));
    appendThumb(entry,button);
    const title = document.createElement("span");
    title.textContent = entry.title;
    button.append(title);
    item.append(button);
    return item;
  }));
}

function drawContext(entry,variant) {
  const [[x,y]] = variant.placements;
  const rasterW = context.canvas.width;
  const rasterH = context.canvas.height;
  const left = Math.max(0,Math.min(studio.width-rasterW,Math.floor(x+variant.w/2-rasterW/2)));
  const top = Math.max(0,Math.min(studio.height-rasterH,Math.floor(y+variant.h/2-rasterH/2+11)));
  context.drawImage(studio,left,top,rasterW,rasterH,0,0,rasterW,rasterH);

  const hasAgent = actors.some(([, ,px,py]) => px>=left+12 && px<left+rasterW-12 && py>=top+31 && py<top+rasterH-2);
  if (!hasAgent) {
    for (let py=top+rasterH-8;py>=top+32;py-=4) {
      const px = left+Math.floor(rasterW*.65);
      if (!canWalkStudio(px,py) || (px>=x && px<x+variant.w && py-6>=y && py-6<y+variant.h)) continue;
      drawPreviewHuman(context,atlas,0,"sul",px-left,py-top);
      break;
    }
  }
  context.strokeStyle = "#fff0a4";
  context.strokeRect(x-left-1.5,y-top-1.5,variant.w+2,variant.h+2);
}

function showPiece() {
  const variant = selected.variants.find(item => item.size === size) ?? selected.variants[0];
  const spec = spriteSpec(selected,variant);
  byId("piece-title").textContent = selected.title;
  byId("design").textContent = selected.design;
  byId("download").href = "png/" + spec.filename;
  byId("download").download = spec.filename;
  byId("size-control").hidden = selected.variants.length <= 1;
  sizeControl.replaceChildren(...selected.variants.map(item => new Option(`${item.w} × ${item.h} px`,item.size)));
  sizeControl.value = variant.size;
  const base = spec.footprint ? ` · Collision base ${variant.w} × ${variant.h} px`
    : selected.family === "revestimentos" ? " · Transmitable surface" : " · Collision defined in the plant";
  byId("dimensions").textContent = `PNG ${spec.width} × ${spec.height} px${base}`;
  for (const [id,scale] of [["native",1],["zoom",4]]) {
    const sample = renderSample(selected,variant);
    const view = canvas(sample.width,sample.height);
    view.getContext("2d").drawImage(sample,0,0);
    view.style.width = (sample.width*scale) + "px";
    view.style.height = (sample.height*scale) + "px";
    view.setAttribute("role","img");
    view.setAttribute("aria-label",`${selected.title} a ${scale}×`);
    byId(id).replaceChildren(view);
  }
  drawContext(selected,variant);
}

function choose(entry,wantedSize,store) {
  selected = entry;
  size = entry.variants.some(item => item.size === wantedSize) ? wantedSize : entry.variants[0].size;
  if (store) {
    const url = new URL(location.href);
    url.searchParams.set("peca",entry.id);
    url.searchParams.set("tamanho",size);
    if (url.href !== location.href) history.pushState(null,"",url);
  }
  for (const button of items.querySelectorAll("[data-piece]")) {
    button.setAttribute("aria-pressed",String(button.dataset.piece===entry.id));
  }
  showPiece();
}

function loadSelection() {
  const params = new URLSearchParams(location.search);
  const entry = entries.find(item => item.id === params.get("peca")) ?? entries[0];
  if (familyControl.value && familyControl.value !== entry.family) {
    familyControl.value = "";
    drawInventory();
  }
  choose(entry,params.get("tamanho"),false);
}

for (const family of families) familyControl.add(new Option(family.name,family.id));
byId("inventory-count").textContent = `${entries.length} fichas · ${entries.reduce((sum,entry) => sum+entry.variants.length,0)} PNGs`;
items.addEventListener("click",event => {
  const button = event.target.closest("button[data-piece]");
  if (button) choose(entries.find(entry => entry.id === button.dataset.piece),null,true);
});
familyControl.addEventListener("change",() => {
  drawInventory();
  if (familyControl.value && selected.family !== familyControl.value) {
    choose(entries.find(entry => entry.family === familyControl.value),null,true);
  }
});
sizeControl.addEventListener("change",() => choose(selected,sizeControl.value,true));
window.addEventListener("popstate",loadSelection);
drawInventory();
loadSelection();
