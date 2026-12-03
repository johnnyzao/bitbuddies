import { drawProp, props, rect } from "./catalogo/pieces.js";
import { studioSurfaces } from "./catalogo/astra-surfaces.js";

export const interiors = {
  estudio: {
    title: "Adapted old building",
    description: "Pine floors, tile, and workshop furniture in a repurposed building.",
    color: "#e8b988",
    wall: ["#655b50", "#e7ddc7", "#cdbda0", "#f1e6cc"],
    surface: ["#795840", "#b78658", "#d9ac78", "#edc591"],
    accent: "#52746a",
    fabric: "#6a8590",
    paper: "#e9dbc2",
    stone: ["#c9bca5", "#afa28b", "#ded1ba"],
    floor: ["#ba9167", "#c29a70", "#b18a63", "#ab825a", "#d0aa80"],
    kitchen: ["#b4beb0", "#889f93", "#ccd2bb"],
    rug: ["#9b6257", "#a97063", "#cc9c78"],
  },
  atual: {
    title: "Current office",
    description: "Lioz limestone, birch, and cork in a bright interior with glass partitions.",
    color: "#afd8d9",
    wall: ["#414d51", "#eae8dc", "#a9b8b8", "#f0efe3"],
    surface: ["#716453", "#ba9a6d", "#d6b887", "#f4d6a1"],
    accent: "#58857b",
    fabric: "#587497",
    paper: "#edf1e5",
    stone: ["#d5c2b9", "#bdaba2", "#e8d7ce"],
    floor: ["#c7bbab", "#d2c6b6", "#cec4b8", "#beb4a5", "#e8dbce"],
    kitchen: ["#94b2a2", "#6f9585", "#acc1af"],
    rug: ["#526f84", "#63849a", "#8da8b7"],
  },
};

export const studioRooms = [
  { name: "BitBuddies Project", x: 116, y: 24 },
  { name: "Atlas Project", x: 410, y: 24 },
  { name: "Reception", x: 104, y: 226 },
  { name: "Copa comum", x: 402, y: 226 },
];

export const studioSpawn = [200, 318];
export const farolSpawn = [60, 204];
export const farolExit = [12, 364];

export const studioAgents = [
  [1, "norte", 123, 129],
  [2, "norte", 266, 129],
  [3, "sul", 450, 95],
  [4, "este", 112, 286],
  [5, "este", 552, 286],
];

const doorGap = x => (x >= 176 && x < 224) || (x >= 464 && x < 512);

function roomAt(x) { return x < 336 ? 1 : 2; }

export function canWalkStudio(x, y, roomMask = 3) {
  if (y >= 330) return x >= 176 && x < 224 && y < 380;
  if (x < 56 || x >= 618 || y < 48) return false;
  if ((y < 177 && roomMask !== 0 || y >= 224) && x >= 331 && x < 342) return false;
  const crossesWall = (y >= 170 && y < 178 && (roomMask & roomAt(x))) || (y >= 221 && y < 232);
  if (crossesWall && !doorGap(x)) return false;
  return !props.some(([,left,top,w,h]) => (top >= 170 || roomMask & roomAt(left)) && x >= left && x < left+w && y >= top && y < top+h);
}

export function canWalkFarol(x, y, roomMask = 3) {
  if (x >= 0 && x < 56 && y >= 188 && y < 212) return true;
  if (x >= 0 && x < 22 && y >= 212 && y < 368) return true;
  return y < 330 && canWalkStudio(x, y, roomMask);
}

function paving(ctx, x, y, w, h, colors, tileW, tileH) {
  const [base, seam, glow] = colors;
  rect(ctx, base, x,y,w,h);
  for (let j = 0; j < h; j += tileH) {
    const offset = (j / tileH) % 2 ? Math.floor(tileW / 2) : 0;
    rect(ctx, seam, x,y+j,w,1);
    for (let i = offset; i < w; i += tileW) {
      rect(ctx, seam, x+i,y+j,1,Math.min(tileH,h-j));
      if ((i+j)%5 > 1 && i+2 < w) rect(ctx, glow, x+i+2,y+j+1, Math.min(5,w-i-2),1);
    }
  }
}

function rug(ctx, x,y,w,h,theme) {
  const [border, fill, trim] = theme.rug;
  rect(ctx,border,x,y,w,h);
  rect(ctx,fill,x+2,y+2,w-4,h-4);
  for (const yy of [3,h-4]) rect(ctx,trim,x+4,y+yy,w-8,1);
  for (const xx of [3,w-4]) rect(ctx,trim,x+xx,y+4,1,h-8);
}

function casement(ctx, x, y, w, theme) {
  rect(ctx,theme.wall[0],x,y,w,16);
  rect(ctx,"#a6c4c3",x+2,y+2,w-4,11);
  rect(ctx,"#d0dfd4",x+3,y+2,w-6,3);
  for (let dx = 19; dx < w-3; dx += 19) {
    rect(ctx,theme.wall[0],x+dx,y+1,1,12);
  }
  rect(ctx,theme.wall[3],x-2,y+14,w+4,2);
}

function wallWithDoors(ctx, x, y, w, gaps, theme, modern, depth) {
  let from = x;
  for (const [left, right] of [...gaps,[x+w,x+w]]) {
    if (left > from) {
      rect(ctx, theme.wall[0],from,y,left-from,depth);
      rect(ctx, modern ? "#a6c3c0" : theme.wall[3],from,y,left-from,2);
      if (modern) {
        rect(ctx,"#719398",from+1,y+2,left-from-2,depth-3);
        for (let pane = from+5; pane < left-3; pane+=22) {
          rect(ctx,theme.wall[2],pane,y+2,1,depth-2);
          rect(ctx,"#c7dbd4",pane+2,y+3,4,1);
        }
      }
    }
    if (right>left) rect(ctx,theme.stone[2],left,y+depth-2,right-left,2);
    from = right;
  }
}

const passeio = ["#b9ae94","#a19884","#d7c6a5"];

function limeWall(ctx, x, y, w, theme) {
  rect(ctx,theme.wall[1],x,y+3,w,20);
  rect(ctx,theme.wall[2],x,y+22,w,3);
  rect(ctx,theme.wall[0],x,y,w,3);
}

function threshold(ctx, x, y, theme) {
  rect(ctx,theme.wall[0],x,y,3,7);
  rect(ctx,theme.wall[0],x+45,y,3,7);
  rect(ctx,theme.stone[2],x+3,y+5,42,3);
  rect(ctx,theme.accent,x+9,y+10,30,7);
  rect(ctx,theme.wall[3],x+12,y+12,24,1);
}

export function paintStudioSurface(ctx, kind, x, y, w, h) {
  if (Object.hasOwn(studioSurfaces,kind)) studioSurfaces[kind](ctx,x,y,w,h,interiors.estudio);
}

export function paintStudio(ctx, interior, roomMask = 3) {
  const theme = interiors[interior];
  const modern = interior === "atual";
  rect(ctx,"#647075",0,0,672,384);
  if (modern) paving(ctx,0,335,672,49,passeio,15,8);
  else paintStudioSurface(ctx,"passeio",0,335,672,49);
  rect(ctx,"#384b5063",53,22,582,323);
  rect(ctx,theme.wall[0],48,16,576,320);
  if (modern) {
    paving(ctx,53,38,565,294,theme.stone,35,22);
    paving(ctx,340,227,278,105,theme.kitchen,14,10);
  } else {
    paintStudioSurface(ctx,"soalho",53,38,565,294);
    paintStudioSurface(ctx,"calcario",53,178,565,49);
    paintStudioSurface(ctx,"ceramica",340,228,278,104);
    paintStudioSurface(ctx,"calcario-rececao",171,228,60,106);
  }
  for (const [x,y,w,h] of [[75,85,95,66],[215,85,95,66],[417,80,143,75],[243,244,71,65]]) {
    if (y < 170 && !(roomMask & roomAt(x))) continue;
    if (modern) rug(ctx,x,y,w,h,theme);
    else paintStudioSurface(ctx,"tapete",x,y,w,h);
  }
  if (modern) {
    limeWall(ctx,53,16,565,theme);
    for (const x of [91,213,389,514]) casement(ctx,x,21,77,theme);
  } else {
    paintStudioSurface(ctx,"parede-de-cal",53,16,565,25);
    for (const x of [87,209,385,510]) paintStudioSurface(ctx,"janela-com-portadas",x,21,52,16);
    paintStudioSurface(ctx,"azulejo",52,249,8,73);
  }

  const gaps = [[176,224],[464,512]];
  if (roomMask === 3) wallWithDoors(ctx,48,169,576,gaps,theme,modern,8);
  else if (roomMask === 1) wallWithDoors(ctx,48,169,288,[gaps[0]],theme,modern,8);
  else if (roomMask === 2) wallWithDoors(ctx,336,169,288,[gaps[1]],theme,modern,8);
  wallWithDoors(ctx,48,222,576,gaps,theme,modern,8);
  wallWithDoors(ctx,48,330,576,[[176,224]],theme,modern,7);
  for (const [y,h] of [[18,153],[230,102]]) {
    if (y === 18 && roomMask === 0) continue;
    rect(ctx,theme.wall[0],332,y,7,h);
    rect(ctx,modern?"#acd0d0":theme.wall[2],333,y,2,h);
  }
  for (const x of [52,618]) rect(ctx,theme.wall[0],x,35,3,296);
  for (const y of [181,214]) for (const x of [90,259,395,563]) {
    rect(ctx,theme.stone[2],x,y,22,2);
  }
  if (modern) threshold(ctx,176,330,theme);
  else paintStudioSurface(ctx,"soleira",176,330,48,17);
  for (const prop of props) if (prop[2] >= 170 || roomMask & roomAt(prop[1])) drawProp(ctx,prop,theme,modern);
}
