import { officeFurniture } from "../mobiliario-astra-escritorio.js";
import { commonFurniture } from "../mobiliario-astra-comum.js";
import { families, furniture } from "./catalog-data.js";

export const art = { ...officeFurniture, ...commonFurniture };
export const padding = 4;

export function loadInventory() {
  const kinds = new Set(furniture.map(({ kind }) => kind));
  if (kinds.size !== furniture.length || kinds.size !== Object.keys(art).length ||
      Object.keys(art).some(kind => !kinds.has(kind))) {
    throw new Error("The BitBuddies catalog and painted models are out of sync.");
  }
  return { families, furniture, totalFurniture: furniture.reduce((total, entry) => total + entry.count, 0) };
}

export function spriteSpec(entry, variant, state, seed) {
  const { width, height } = art[entry.kind];
  const filename = `${entry.kind.replaceAll("_", "-")}-${variant ?? "base"}-e${state}-p${seed + 1}.png`;
  const anchor = entry.mount === "wall"
    ? [padding + Math.floor(width / 2), padding]
    : [padding + Math.floor(width / 2), padding + height];
  return { filename, kind: entry.kind, variant, state, seed, width: width + padding * 2,
    height: height + padding * 2, artBox: [padding, padding, width, height], mount: entry.mount, anchor };
}

export function* allSprites(furniture) {
  for (const entry of furniture) {
    for (const variant of entry.options) {
      for (let state = 0; state < entry.states; state++) {
        for (let seed = 0; seed < entry.seeds; seed++) yield spriteSpec(entry, variant, state, seed);
      }
    }
  }
}

export function canvas(width, height) {
  const layer = document.createElement("canvas");
  layer.width = width;
  layer.height = height;
  return layer;
}

export function renderSprite({ kind, variant, state, seed, width, height }) {
  const layer = canvas(width, height);
  const ctx = layer.getContext("2d");
  ctx.imageSmoothingEnabled = false;
  art[kind].paint(ctx, padding, padding, variant, state, seed);
  return layer;
}
