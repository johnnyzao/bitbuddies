export const width = 672;
export const height = 384;

export const offices = [
  { id: "teu", name: "Your office", color: "#f3cb82", rooms: ["Reception", "BitBuddies Project", "Review room", "Lounge"] },
  { id: "ines", name: "Inês's office", color: "#f2aa9c", rooms: ["Reception", "Studio", "Prototyping", "Lounge"] },
  { id: "rui", name: "Rui's office", color: "#a3d3e2", rooms: ["Reception", "Operations", "Laboratory", "Lounge"] },
  { id: "marta", name: "Marta's office", color: "#bce2ab", rooms: ["Reception", "Research", "Library", "Lounge"] },
];

export const cityStyles = {
  portugues: {
    title: "Portuguese Quarter",
    description: "Glazed tiles, clay roof tiles, and iron balconies over the stone sidewalk.",
    color: "#efc58f",
  },
  contemporaneo: {
    title: "Contemporary urban centre",
    description: "Scaled volumes, glass and windows that illuminate the street.",
    color: "#a8d8ee",
  },
};

const facade = {
  sand: ["#695853","#a86f5c","#d3ae87","#edd6ac","#a45c45"],
  mint: ["#375958","#5f8b7c","#8cb4a0","#c6d9af","#527b72"],
  clay: ["#634756","#975a61","#bd7a73","#e3aaa0","#985766"],
  ash: ["#40485a","#657182","#929cad","#c4bfb0","#42627c"],
  ink: ["#282e48","#4c5779","#7889a4","#b5bad0","#5c7391"],
  aubergine: ["#383047","#624860","#94728a","#c6a1a8","#945d78"],
  brass: ["#463645","#86605a","#b3906b","#dcc392","#a86551"],
  fern: ["#3b5350","#628179","#8faa91","#d7dbb2","#728f70"],
  stone: ["#4f5c59","#83928a","#b4bba1","#e4e0c2","#6f9290"],
};

const building = (index, x, y, w, h, colors, floors, style) => ({index,x,y,w,h,colors:facade[colors],floors,style});

export const worlds = {
  costa: {
    title: "Coastal neighborhood",
    description: "Facades of tile and a stone walk by the water.",
    color: "#8cd8e0",
    spawn: [184, 234],
    buildings: [
      building(0, 35, 76, 147, 123, "sand", 3, "gable"),
      building(1, 232, 49, 148, 120, "mint", 3, "tile"),
      building(2, 470, 66, 155, 133, "ash", 4, "tile"),
      building(3, 333, 149, 126, 98, "clay", 2, "gable"),
    ],
    obstacles: [[0, 282, 672, 102], [622, 205, 44, 21]],
  },
  cidade: {
    title: "Urban quarter",
    description: "Cross streets, illuminated windows and offices at nightfall.",
    color: "#f9c58d",
    spawn: [295, 230],
    buildings: [
      building(0, 188, 44, 172, 151, "ink", 4, "tower"),
      building(1, 28, 72, 119, 123, "aubergine", 3, "tower"),
      building(2, 438, 35, 191, 146, "brass", 4, "brick"),
      building(3, 500, 251, 135, 104, "aubergine", 2, "brick"),
    ],
    obstacles: [[64, 290, 88, 27], [194, 283, 112, 43], [359, 29, 13, 146]],
  },
  campus: {
    title: "Campus ajardinado",
    description: "Low pavilions linked by pedestrian paths, courtyards and gardens.",
    color: "#c4df9f",
    spawn: [326, 275],
    buildings: [
      building(0, 252, 41, 169, 112, "stone", 2, "glass"),
      building(1, 48, 78, 128, 98, "fern", 2, "glass"),
      building(2, 498, 74, 126, 97, "mint", 2, "glass"),
      building(3, 57, 241, 139, 101, "sand", 2, "glass"),
    ],
    obstacles: [[299, 202, 68, 44], [483, 255, 111, 67], [206, 40, 32, 51]],
  },
};

function box(ctx, color, x, y, w, h) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

function random(seed) {
  let value = seed;
  return () => {
    value = (Math.imul(1664525, value) + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

function flecks(ctx, seed, x, y, w, h, count, colors) {
  const next = random(seed);
  for (let i = 0; i < count; i++) {
    box(ctx, colors[i % colors.length], x + Math.floor(next() * w), y + Math.floor(next() * h), i % 6 ? 1 : 2, 1);
  }
}

// Solid ellipses in whole lines to keep the contours on the grid.
function oval(ctx, color, cx, cy, rx, ry) {
  for (let y = -ry; y <= ry; y++) {
    const r = Math.floor(rx * Math.sqrt(1 - (y / ry) ** 2));
    box(ctx, color, cx - r, cy + y, r * 2 + 1, 1);
  }
}

function path(ctx, x, y, w, h, colors) {
  const [edge, base, joint, light] = colors;
  box(ctx, edge, x, y, w, h);
  box(ctx, base, x + 1, y + 1, w - 2, h - 2);
  box(ctx, light, x + 1, y + 1, w - 2, 1);
  for (let j = 8; j < h - 2; j += 7) {
    box(ctx, joint, x + 1, y + j, w - 2, 1);
    for (let i = 2 + Number(j % 2) * 6; i < w - 2; i += 13) box(ctx, joint, x + i, y + j - 6, 1, 6);
  }
}

function tree(ctx, x, y, size = 1, dusk = false) {
  const [deep, leaf, light] = dusk ? ["#273c42","#385852","#62755b"] : ["#355b45","#568360","#7da366"];
  const c = Math.round(size * 12);
  oval(ctx, "#24343f38", x + 4, y + 2, c, Math.max(3, Math.round(c / 3)));
  box(ctx, "#5b5541", x - 1, y - c, 4, c + 2);
  box(ctx, "#9f8356", x, y - c, 1, c);
  oval(ctx, deep, x, y - c, c, Math.round(c * .82));
  oval(ctx, leaf, x - 1, y - c - 2, c - 1, Math.round(c * .68));
  oval(ctx, light, x - 3, y - c - 4, Math.max(2, c - 4), Math.max(2, Math.round(c * .43)));
  for (const [dx, dy] of [[-3,1],[2,0],[4,4],[-5,6],[0,6]]) box(ctx, leaf, x + dx, y - c - 5 + dy, 2, 1);
}

function shrub(ctx, x, y, flowers = "#dcac83") {
  oval(ctx, "#405f4c", x, y, 5, 4);
  oval(ctx, "#668957", x - 1, y - 1, 4, 2);
  box(ctx, flowers, x - 2, y - 2, 1, 1);
  box(ctx, flowers, x + 1, y - 1, 1, 1);
}

function bench(ctx, x, y, dark = false) {
  box(ctx, "#343942", x, y + 2, 19, 7);
  box(ctx, dark ? "#9e7163" : "#c48a5f", x + 1, y, 17, 6);
  box(ctx, dark ? "#c69077" : "#e6b883", x + 1, y, 17, 1);
  box(ctx, "#574750", x + 2, y + 6, 2, 3);
  box(ctx, "#574750", x + 15, y + 6, 2, 3);
}

function lamp(ctx, x, y, lit = false) {
  if (lit) {
    oval(ctx, "#e4a55a17", x + 1, y - 4, 17, 10);
    oval(ctx, "#e9b06419", x + 1, y - 4, 11, 7);
  }
  box(ctx, "#303b47", x, y - 14, 2, 15);
  box(ctx, "#303b47", x - 3, y - 15, 8, 4);
  box(ctx, lit ? "#ffe6a0" : "#ecdbba", x - 2, y - 14, 6, 2);
}

function windowLight(ctx, x, y, lit) {
  box(ctx, "#253747", x, y, 13, 12);
  box(ctx, lit ? "#f5bc72" : "#7099a9", x + 1, y + 1, 11, 8);
  box(ctx, lit ? "#ffdfa4" : "#a7c6c6", x + 2, y + 1, 4, 5);
  box(ctx, lit ? "#cf8f59" : "#517380", x + 11, y + 2, 1, 7);
  box(ctx, "#53606a", x + 6, y + 1, 1, 8);
  box(ctx, "#53606a", x - 1, y + 10, 15, 2);
}

function glassRibbon(ctx, x, y, w, index) {
  box(ctx, "#38545b", x, y, w, 17);
  box(ctx, "#789b9c", x + 2, y + 2, w - 4, 13);
  box(ctx, "#bdd4c3", x + 2, y + 2, w - 4, 2);
  for (let dx = 4, pane = 0; dx < w - 12; dx += 15, pane++) {
    box(ctx, pane % 4 === index ? "#dfcb94" : "#9abaa9", x + dx, y + 5, 11, 8);
    box(ctx, "#527c7e", x + dx + 3, y + 10, 9, 3);
    box(ctx, "#405c63", x + dx + 11, y + 2, 2, 13);
  }
}

function drawBuilding(ctx, b, dusk) {
  const { x, y, w, h, colors, floors, style, index } = b;
  const [deep, side, front, trim, roof] = colors;
  const roofDepth = style === "gable" ? 24 : 19;
  const top = y + roofDepth;
  const near = y + h;
  box(ctx, "#182c3e3d", x + 6, y + 7, w + 5, h + 3);
  box(ctx, deep, x, y, w, h);
  box(ctx, front, x + 1, top, w - 2, h - roofDepth - 2);
  box(ctx, side, x + w - 8, top, 7, h - roofDepth);
  box(ctx, trim, x + 2, top, 2, h - roofDepth - 1);
  box(ctx, "#27384a", x + 4, y + 3, w - 8, roofDepth - 5);
  box(ctx, roof, x + 6, y + 4, w - 12, roofDepth - 7);
  if (style === "gable") {
    for (let dy = 4; dy < roofDepth - 3; dy += 4) {
      box(ctx, side, x + 6, y + dy, w - 12, 1);
      for (let dx = 8 + (dy % 3); dx < w - 7; dx += 7) box(ctx, "#5e414758", x + dx, y + dy, 1, 4);
    }
    box(ctx, trim, x + 5, y + 6, w - 10, 1);
  } else if (style === "glass") {
    box(ctx, "#405c67", x + 11, y + 6, w - 22, 9);
    for (let dx = 13; dx < w - 17; dx += 8) {
      box(ctx, "#567787", x + dx, y + 7, 6, 7);
      box(ctx, "#82a4a8", x + dx, y + 7, 6, 1);
    }
  } else {
    box(ctx, trim, x + 6, y + 4, w - 12, 1);
    flecks(ctx, index + 3, x + 6, y + 6, w - 12, roofDepth - 10, 40, [side, "#d6d9cf66", "#24354850"]);
    for (const dx of [21, w - 42]) {
      box(ctx, deep, x + dx, y + 7, 15, 8);
      box(ctx, side, x + dx + 1, y + 8, 13, 5);
      box(ctx, trim, x + dx + 2, y + 8, 11, 1);
    }
  }
  box(ctx, trim, x + 1, top - 2, w - 2, 2);
  const storey = Math.floor((h - roofDepth - 25) / floors);
  for (let row = 0; row < floors; row++) {
    const yy = top + 5 + row * storey;
    if (style === "glass") {
      glassRibbon(ctx, x + 10, yy, w - 22, index);
      box(ctx, trim, x + 4, yy + 18, w - 12, 2);
      continue;
    }
    if (style === "brick") box(ctx, side, x + 3, yy + 12, w - 11, 1);
    for (let dx = 11; dx < w - 17; dx += 21) {
      const lit = (dx * 3 + row * 17 + index * 2) % 8 > (dusk ? 1 : 4);
      windowLight(ctx, x + dx, yy, lit);
      if (style === "tile") {
        box(ctx, side, x + dx - 3, yy + 2, 1, 7);
        box(ctx, trim, x + dx, yy - 2, 13, 1);
      }
    }
  }
  box(ctx, side, x + 2, near - 22, w - 4, 21);
  const middle = x + (w >> 1);
  box(ctx, trim, x + 3, near - 22, w - 7, 2);
  for (let dx = 12; dx < w - 14; dx += 22) {
    if (Math.abs(x + dx + 6 - middle) < 18) continue;
    windowLight(ctx, x + dx, near - 16, dusk || index === 0);
  }
  box(ctx, "#253541", middle - 13, near - 19, 26, 19);
  box(ctx, dusk ? "#ae7b54" : "#82a7aa", middle - 10, near - 16, 20, 16);
  box(ctx, dusk ? "#f6cb8e" : "#bed4c8", middle - 9, near - 15, 8, 10);
  box(ctx, dusk ? "#f0b875" : "#a1beb9", middle + 1, near - 15, 8, 10);
  box(ctx, "#3a4b52", middle - 1, near - 17, 2, 17);
  box(ctx, "#393e47", middle - 15, near, 30, 3);
  box(ctx, trim, middle - 13, near, 26, 1);
}

const tiledFacades = [
  ["#354d63","#6a88a7","#e7e0c9","#496d91","#f6eed8"],
  ["#795744","#b47952","#e7b975","#916346","#fbdfad"],
  ["#6d4d51","#9a6662","#ce9991","#ad7770","#f4d7bf"],
  ["#455b51","#71917d","#c2cdb1","#71917d","#e8e5c7"],
];

function drawPortugueseFacade(ctx, b) {
  const { x, y, w, h, index, floors } = b;
  const [edge, shade, stone, tileInk, light] = tiledFacades[index];
  const top = y + 23;
  const bottom = y + h;
  box(ctx, "#3d3f466b", x + 5, y + 6, w + 4, h);
  box(ctx, edge, x, y + 2, w, h - 2);
  box(ctx, stone, x + 2, top, w - 4, h - 25);
  box(ctx, shade, x + w - 7, top, 5, h - 25);

  box(ctx, "#643f3e", x + 1, y + 5, w - 2, 18);
  box(ctx, "#b56a51", x + 4, y + 3, w - 8, 18);
  box(ctx, "#db9871", x + 5, y + 3, w - 10, 2);
  for (let dy = 6; dy < 20; dy += 4) {
    const offset = dy % 3;
    box(ctx, "#984f45", x + 4, y + dy, w - 8, 1);
    for (let dx = 6 + offset; dx < w - 5; dx += 5) box(ctx, "#8c554b", x + dx, y + dy + 1, 1, 3);
  }
  box(ctx, "#8f6658", x + w - 31, y, 11, 11);
  box(ctx, "#dbad88", x + w - 32, y, 12, 2);
  box(ctx, light, x + 1, top - 2, w - 2, 3);
  box(ctx, edge, x + 1, top + 1, w - 2, 2);

  if (index === 0 || index === 3) {
    for (let dy = 5; dy < h - 50; dy += 5) {
      box(ctx, shade, x + 5, top + dy, w - 12, 1);
      for (let dx = 7; dx < w - 9; dx += 7) {
        box(ctx, tileInk, x + dx, top + dy + 2, 3, 1);
        box(ctx, tileInk, x + dx + 1, top + dy + 1, 1, 3);
      }
    }
  }

  const storey = Math.floor((h - 48) / floors);
  for (let row = 0; row < floors; row++) {
    const py = top + 6 + row * storey;
    for (let dx = 13; dx < w - 18; dx += 24) {
      const px = x + dx;
      box(ctx, light, px - 2, py - 2, 17, 16);
      windowLight(ctx, px, py, (row + dx / 8 + index) % 4 > 1.8);
      if ((row + index) % 2 === 0) {
        box(ctx, "#544b4f", px - 3, py + 9, 19, 1);
        for (let r = -2; r < 16; r += 3) box(ctx, "#544b4f", px + r, py + 9, 1, 6);
        box(ctx, edge, px - 3, py + 14, 19, 2);
      }
    }
  }

  const entry = x + Math.floor(w / 2);
  const oy = bottom - 24;
  box(ctx, shade, x + 2, oy, w - 4, 23);
  box(ctx, light, x + 2, oy, w - 4, 2);
  for (const dx of [12, w - 27]) windowLight(ctx, x + dx, oy + 8, true);
  box(ctx, edge, entry - 14, oy + 5, 28, 19);
  box(ctx, light, entry - 13, oy + 4, 26, 2);
  box(ctx, "#ad7354", entry - 10, oy + 7, 20, 17);
  box(ctx, "#f5cb8e", entry - 8, oy + 9, 16, 11);
  box(ctx, edge, entry - 1, oy + 7, 2, 17);
  box(ctx, "#655a57", entry - 15, bottom, 30, 3);
}

const modernFacades = [
  ["#243544","#30495b","#536e82","#a7bec1"],
  ["#464953","#616570","#aca9a5","#d2d0bd"],
  ["#26384d","#43566b","#718f9d","#bdc4b5"],
  ["#38374b","#4e4b60","#8c858f","#ccb2a2"],
];

function drawModernFacade(ctx, b) {
  const { x, y, w, h, index, floors } = b;
  const [edge, shadow, wall, rim] = modernFacades[index];
  const bottom = y + h;
  const recess = index === 1 ? 24 : 34;
  const left = index % 2 === 0 ? x : x + recess;
  const top = y + 16;
  box(ctx, "#18263282", x + 7, y + 11, w + 4, h - 7);
  box(ctx, edge, x, y + 20, w, h - 20);
  box(ctx, rim, x + 2, y + 21, w - 4, 2);
  box(ctx, wall, left + 1, y, w - recess - 2, h - 24);
  box(ctx, edge, left + 1, y, w - recess - 2, 15);
  box(ctx, rim, left + 2, y + 1, w - recess - 4, 2);
  box(ctx, shadow, left + 6, y + 5, w - recess - 12, 7);
  box(ctx, wall, left + 1, top, w - recess - 3, h - 40);
  box(ctx, shadow, left + w - recess - 8, top, 5, h - 40);
  const storey = Math.floor((h - 44) / floors);
  for (let row = 0; row < floors; row++) {
    const py = top + 3 + row * storey;
    box(ctx, edge, left + 5, py, w - recess - 14, 15);
    for (let dx = 7; dx < w - recess - 18; dx += 12) {
      const lit = (dx * 3 + row * 11 + index * 3) % 7 > 3;
      box(ctx, lit ? "#d4a87a" : "#577f98", left + dx, py + 1, 10, 12);
      box(ctx, lit ? "#f6cf91" : "#7c9fad", left + dx, py + 1, 10, 2);
      box(ctx, lit ? "#bc855f" : "#456880", left + dx, py + 10, 10, 3);
    }
    box(ctx, rim, left + 3, py + 15, w - recess - 8, 1);
  }
  const lower = bottom - 26;
  box(ctx, shadow, x + 1, lower, w - 2, 25);
  box(ctx, rim, x + 1, lower, w - 3, 2);
  const entry = x + Math.floor(w / 2);
  for (let dx = 5; dx < w - 16; dx += 15) {
    if (Math.abs(x + dx + 7 - entry) < 14) continue;
    box(ctx, "#293b4c", x + dx, lower + 6, 14, 15);
    box(ctx, "#b89472", x + dx + 2, lower + 8, 10, 11);
    box(ctx, "#ebc695", x + dx + 2, lower + 9, 10, 2);
  }
  box(ctx, "#1f3545", entry - 14, lower + 3, 28, 23);
  box(ctx, "#e1af75", entry - 11, lower + 7, 22, 19);
  box(ctx, "#f3dbaf", entry - 10, lower + 8, 20, 3);
  box(ctx, "#496071", entry - 1, lower + 7, 2, 19);
  box(ctx, rim, entry - 15, bottom, 30, 2);
}

const coastStone = ["#a59378","#c8b592","#b5a381","#e3d0a8"];
const cityStone = ["#434556","#646475","#555669","#858194"];
const parkStone = ["#878c70","#c4bc9b","#a5a68b","#ddd5ad"];

function coast(ctx) {
  box(ctx, "#8b9f75", 0, 0, width, height);
  flecks(ctx, 81, 0, 0, width, 283, 2300, ["#82946e","#9bad7d","#798e6b","#b1ae7b"]);
  path(ctx, 0, 216, width, 66, coastStone);
  path(ctx, 76, 20, 48, 220, coastStone);
  path(ctx, 271, 12, 39, 230, coastStone);
  path(ctx, 514, 28, 53, 214, coastStone);
  path(ctx, 376, 220, 40, 41, coastStone);
  path(ctx, 12, 26, 608, 25, coastStone);
  box(ctx, "#3c7e8b", 0, 282, width, 102);
  box(ctx, "#2d677a", 0, 320, width, 64);
  box(ctx, "#73a5a1", 0, 282, width, 5);
  box(ctx, "#a8c3ac", 0, 283, width, 1);
  const next = random(73);
  for (let i = 0; i < 155; i++) {
    const x = Math.floor(next() * width);
    const y = 287 + Math.floor(next() * 94);
    box(ctx, ["#458798","#619c9c","#3d798a","#88b2a9"][i % 4], x, y, 2 + Math.floor(next() * 13), 1);
  }
  for (const x of [43, 567]) {
    box(ctx, "#385e64", x + 3, 278, 55, 73);
    box(ctx, "#9c785c", x, 273, 54, 72);
    for (let y = 275; y < 344; y += 4) box(ctx, "#bd966d", x + 1, y, 52, 2);
    for (const dx of [2, 49]) for (const dy of [12, 37, 65]) {
      box(ctx, "#5f504c", x + dx, 273 + dy, 5, 6);
      box(ctx, "#ccaa80", x + dx, 273 + dy, 5, 1);
    }
  }
  for (const [x, y, color] of [[123,312,"#d19476"],[481,338,"#d9c9a8"],[118,355,"#94bdac"]]) {
    oval(ctx, "#1c536b", x, y + 3, 7, 16);
    oval(ctx, color, x, y, 6, 14);
    box(ctx, "#5f6465", x - 3, y - 5, 7, 10);
    box(ctx, "#e7d4b4", x - 2, y - 4, 5, 1);
  }
  for (const [x,y,s] of [[23,73,1],[196,57,.85],[216,193,1.05],[443,160,1.3],[650,89,1.05],[650,198,.75],[150,260,.82],[459,256,.83]]) tree(ctx,x,y,s);
  for (const x of [40, 182, 260, 435, 526, 635]) lamp(ctx, x, 273);
  for (const [x,y] of [[192,255],[250,265],[479,253],[618,241]]) bench(ctx,x,y);
  for (const [x,y] of [[198,109],[210,122],[447,116],[442,129],[25,189],[648,168],[461,216],[24,235]]) shrub(ctx,x,y);
}

function city(ctx, style) {
  const paving = style === "portugues" ? ["#938b79","#b8af97","#aba18a","#d8cdb2"]
    : style === "contemporaneo" ? ["#3c4c57","#657781","#536975","#8c9ba0"] : cityStone;
  box(ctx, "#444958", 0, 0, width, height);
  flecks(ctx, 131, 0, 0, width, height, 2200, ["#3e4453","#52566a","#495164","#626073"]);
  path(ctx, 7, 12, 361, 207, paving);
  path(ctx, 411, 12, 249, 200, paving);
  path(ctx, 14, 264, 350, 112, paving);
  path(ctx, 426, 241, 236, 136, paving);
  if (style === "portugues") {
    for (const [start, finish, y] of [[14,352,209],[418,652,203],[22,351,271],[436,653,260]]) {
      for (let x = start; x < finish; x += 2) {
        const offset = Math.round(Math.sin((x-start)/7) * 2.5);
        box(ctx, "#686960", x, y + offset, 2, 2);
      }
    }
  }
  box(ctx, "#303a49", 365, 0, 45, height);
  box(ctx, "#303a49", 0, 216, width, 36);
  for (const x of [364, 410]) box(ctx, "#767280", x, 0, 2, height);
  for (const y of [214, 252]) box(ctx, "#767280", 0, y, width, 2);
  box(ctx, "#303a49", 365, 216, 48, 36);
  flecks(ctx, 93, 0, 218, width, 31, 320, ["#465061","#3b4656"]);
  for (let x = 4; x < width; x += 24) if (x < 344 || x > 427) box(ctx, "#a99a78", x, 233, 12, 1);
  for (let y = 1; y < height; y += 22) if (y < 195 || y > 268) box(ctx, "#a99a78", 387, y, 1, 10);
  for (let i = 0; i < 7; i++) {
    box(ctx, "#a6a4a5", 343, 218 + i * 5, 16, 2);
    box(ctx, "#a6a4a5", 370 + i * 5, 201, 2, 11);
  }
  path(ctx, 44, 279, 116, 59, ["#524951","#79655f","#655659","#9a7c70"]);
  path(ctx, 178, 280, 134, 66, ["#4f4957","#665b69","#595361","#817889"]);
  for (const [x,y,color] of [[66,291,"#ae756b"],[96,292,"#b59e71"],[126,290,"#6d9393"]]) {
    box(ctx, "#3a3642", x, y + 3, 22, 23);
    box(ctx, color, x, y, 22, 12);
    box(ctx, "#dbbd98", x + 2, y + 1, 18, 2);
    for (let dx = 3; dx < 20; dx += 6) box(ctx, "#efe2c76d", x + dx, y + 1, 2, 11);
    box(ctx, "#8f716b", x + 2, y + 16, 18, 4);
  }
  for (const [x,y,s] of [[16,60,.7],[165,97,.8],[650,135,1],[26,208,.78],[466,203,.85],[302,205,.73],[173,364,1],[324,296,1.2],[462,326,1]]) tree(ctx,x,y,s,true);
  for (const [x,y] of [[47,214],[163,213],[258,208],[344,212],[435,210],[548,205],[639,204],[42,268],[250,271],[417,274],[475,363],[646,368]]) lamp(ctx,x,y,true);
  for (const [x,y] of [[176,316],[208,316],[270,317],[448,276]]) bench(ctx,x,y,true);
  box(ctx, "#242d3c", 275, 241, 28, 10);
  box(ctx, "#63808e", 276, 240, 26, 7);
  box(ctx, "#9dbbc1", 283, 241, 12, 3);
  box(ctx, "#d7bf98", 298, 241, 3, 2);
  box(ctx, "#ad6874", 276, 243, 2, 2);
}

function campus(ctx) {
  box(ctx, "#98ae7b", 0, 0, width, height);
  flecks(ctx, 136, 0, 0, width, height, 3200, ["#8fa576","#a8bc86","#829c6f","#bac38b"]);
  for (const rect of [[103,155,49,116],[115,197,445,42],[299,139,67,244],[114,339,221,27],[523,143,49,88],[400,225,45,100],[402,303,193,26]]) {
    path(ctx, ...rect, parkStone);
  }
  path(ctx, 261, 186, 142, 81, ["#91967c","#cec3a0","#b6ae91","#e5d7b2"]);
  oval(ctx, "#8a8c77", 333, 226, 36, 23);
  oval(ctx, "#ded2aa", 333, 223, 35, 22);
  oval(ctx, "#76a9a5", 333, 223, 29, 16);
  oval(ctx, "#9bc4b6", 333, 221, 22, 10);
  oval(ctx, "#e4d8b1", 333, 221, 6, 4);
  box(ctx, "#e2f4e0", 332, 210, 2, 11);
  box(ctx, "#cee8d7", 327, 212, 3, 1);
  box(ctx, "#cee8d7", 336, 214, 3, 1);
  for (const [x,y] of [[216,47],[499,262],[539,262],[580,262],[499,289],[539,289],[580,289]]) {
    path(ctx, x - 10, y - 3, 27, 19, ["#75836d","#a99876","#897f67","#d2bc94"]);
    for (const n of [0, 8, 16]) shrub(ctx, x - 5 + n, y + 5, y % 2 ? "#efb696" : "#e4cb86");
  }
  for (const [x,y,s] of [[29,63,1.35],[194,105,1.15],[455,93,1.4],[649,122,1.15],[239,186,.8],[638,216,1.2],[36,235,1.3],[223,257,1],[407,307,1.15],[641,358,1.6],[234,364,1.1],[35,370,1.08],[437,365,.85]]) tree(ctx,x,y,s);
  for (const [x,y] of [[230,204],[390,253],[275,257],[550,244],[399,334],[177,354]]) bench(ctx,x,y);
  for (const [x,y] of [[157,194],[248,242],[378,180],[451,242],[580,213],[379,346]]) lamp(ctx,x,y);
}

export function paintWorld(ctx, key, style) {
  const world = worlds[key];
  ({ costa: coast, cidade: city, campus })[key](ctx, style);
  for (const b of [...world.buildings].sort((a,b) => a.y + a.h - b.y - b.h)) {
    if (key === "cidade" && style === "portugues") drawPortugueseFacade(ctx, b);
    else if (key === "cidade" && style === "contemporaneo") drawModernFacade(ctx, b);
    else drawBuilding(ctx, b, key === "cidade");
  }
}

export const rooms = [
  {x:70,y:55,w:145,h:105,door:146,colors:["#ae956f","#c6af86","#bc9e75","#dfc39b"]},
  {x:215,y:55,w:213,h:105,door:326,colors:["#819799","#96acaa","#889f9e","#bfd1c0"]},
  {x:428,y:55,w:168,h:105,door:509,colors:["#9c8491","#b09aa3","#a18d99","#d1bbc0"]},
  {x:70,y:207,w:205,h:106,door:145,colors:["#bc9e79","#d4b68e","#c4a47e","#e3c8a0"]},
];

function cabinet(ctx, x, y, w, accent) {
  box(ctx, "#645247", x, y, w, 13);
  box(ctx, "#a5835e", x + 1, y + 1, w - 2, 10);
  box(ctx, "#d0b085", x + 1, y + 1, w - 2, 1);
  for (let dx = 5; dx < w - 6; dx += 8) {
    box(ctx, dx % 3 ? accent : "#6d8590", x + dx, y + 4, 3, 6);
    box(ctx, "#d1c1a8", x + dx + 3, y + 5, 2, 5);
  }
}

function worktable(ctx, x, y, accent) {
  box(ctx, "#3c5057", x, y, 39, 17);
  box(ctx, "#a8987e", x + 1, y + 1, 37, 12);
  box(ctx, "#e6d7a5", x + 1, y + 1, 37, 1);
  box(ctx, "#2d4050", x + 5, y + 2, 14, 10);
  box(ctx, "#81aeb5", x + 6, y + 3, 12, 7);
  box(ctx, "#c4e0cf", x + 8, y + 4, 7, 1);
  box(ctx, accent, x + 25, y + 4, 9, 6);
  box(ctx, "#3c5057", x + 15, y + 20, 10, 7);
  box(ctx, "#77918f", x + 16, y + 21, 8, 4);
}

function sofa(ctx, x, y, base, edge, top) {
  box(ctx, edge, x, y, 39, 17);
  box(ctx, base, x + 1, y + 1, 37, 12);
  box(ctx, top, x + 2, y + 2, 35, 2);
  box(ctx, top, x + 5, y + 6, 14, 4);
  box(ctx, top, x + 20, y + 6, 14, 4);
}

export function paintOffice(ctx, key, office) {
  const edge = key === "cidade" ? "#303646" : "#718368";
  box(ctx, edge, 0, 0, width, height);
  flecks(ctx, 112, 0, 0, width, height, 1700, ["#ffffff12", "#152b3714"]);
  box(ctx, "#25313b64", 74, 60, 529, 151);
  box(ctx, "#25313b64", 74, 214, 208, 105);
  for (const [x,y,s] of [[34,78,.94],[44,289,1],[630,184,1.05],[635,286,1.3],[307,307,.8],[426,335,1]]) tree(ctx,x,y,s,key==="cidade");
  path(ctx, 70, 157, 526, 52, ["#79807e","#b8b9a5","#a3a99d","#dddbc2"]);
  path(ctx, 564, 195, 32, 154, ["#79807e","#b8b9a5","#a3a99d","#dddbc2"]);
  path(ctx, 130, 328, 473, 24, ["#79807e","#b8b9a5","#a3a99d","#dddbc2"]);
  path(ctx, 286, 213, 261, 67, ["#797b63","#aa9c75","#9c8e6a","#c2ad83"]);
  for (const [x,y] of [[304,253],[507,254],[459,231]]) bench(ctx,x,y,key==="cidade");
  for (const x of [332,366,401,437,473]) shrub(ctx,x,271,office.color);
  for (const x of [287,547]) lamp(ctx,x,272,key==="cidade");

  rooms.forEach(({x,y,w,h,door,colors}, index) => {
    path(ctx,x,y,w,h,colors);
    box(ctx,"#445058",x,y,w,8);
    box(ctx,"#77898a",x+1,y,w-2,2);
    for (let i = 16; i < w - 24; i += 59) box(ctx,"#cadacb",x+i,y+3,20,3);
    box(ctx,"#3e4e54",x,y,2,h);
    box(ctx,"#3e4e54",x+w-2,y,2,h);
    const front = index === 3 ? y : y+h-4;
    box(ctx,"#3e4e54",x,front,door-x-14,4);
    box(ctx,"#3e4e54",door+14,front,x+w-door-14,4);
    box(ctx,"#dad1b2",door-14,front,28,4);
  });
  cabinet(ctx,80,68,56,office.color);
  cabinet(ctx,430,68,47,office.color);
  cabinet(ctx,529,68,44,office.color);
  for (const x of [236,290,344,390]) worktable(ctx,x,87,office.color);
  sofa(ctx,88,111,"#688c87","#4d6366","#9db1a1");
  worktable(ctx,157,92,office.color);
  box(ctx,"#846957",471,106,71,21);
  box(ctx,"#dbc79f",472,107,68,16);
  box(ctx,office.color,487,112,13,6);
  box(ctx,"#f0e3c0",517,112,12,6);
  for (const x of [481,526]) box(ctx,"#54606d",x,133,9,6);
  path(ctx,90,236,163,55,["#a16b68","#c38c7f","#b67e72","#d7aa92"]);
  sofa(ctx,97,251,"#5a7d83","#435c64","#879c99");
  sofa(ctx,198,251,"#5a7d83","#435c64","#879c99");
  cabinet(ctx,190,292,64,office.color);
  box(ctx,"#8c6753",153,253,31,16);
  box(ctx,"#b38c63",154,254,29,11);
  box(ctx,office.color,162,257,7,5);
  for (const [x,y] of [[90,146],[203,75],[580,144],[239,228],[265,303],[414,144],[83,226]]) {
    box(ctx,"#7f6157",x-3,y-1,6,5);
    shrub(ctx,x,y-3,office.color);
  }
}
