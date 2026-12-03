import { studioDetails } from "./astra-pieces.js";
import { studioObjects } from "./astra-objects.js";

// The bases are common to the two proposals and also serve as obstacles.
export const props = [
  ["shelf",64,50,75,20], ["shelf",562,50,46,20], ["pinboard",367,47,58,15],
  ["materials",168,49,88,19], ["printer",277,52,28,19], ["materials",453,48,83,18],
  ["desk",91,100,63,22], ["desk",234,100,63,22],
  ["stool",117,134,13,11], ["stool",259,134,13,11],
  ["drawer",64,113,15,35], ["plant",306,142,12,15],
  ["review",431,102,110,30], ["stool",440,83,13,11], ["stool",510,83,13,11],
  ["stool",440,138,13,11], ["stool",510,138,13,11], ["drawer",572,104,17,31],
  ["plant",351,143,12,15], ["bench",552,151,45,15],
  ["counter",76,260,64,22], ["drawer",72,296,25,20],
  ["bench",251,252,58,15], ["side",269,280,22,15],
  ["shelf",241,313,61,13],
  ["plant",315,311,12,15], ["plant",58,313,12,15],
  ["kitchen",570,249,37,77], ["shelf",512,239,43,16],
  ["coffee",396,267,71,25], ["stool",420,299,13,11], ["stool",445,299,13,11],
  ["cupboard",353,239,64,18], ["shelf",497,310,47,16],
  ["plant",350,310,12,15],
  ["plant",65,193,12,15], ["plant",603,183,12,15],
];

export function rect(ctx, color, x, y, w, h) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

function furniture(ctx, theme, x, y, w, h) {
  rect(ctx, "#262b3649", x+2,y+4,w,h-1);
  rect(ctx, theme.wall[0], x,y,w,h);
  const [trim, body, worktop, lip] = theme.surface;
  const inside = w - 2;
  // Old-building furniture has a one-pixel frame and a six-row visible skirt.
  const bands = [
    [1, 1, inside, 1, body],
    [1, 2, inside, h - 9, worktop],
    [1, h - 7, inside, 1, lip],
    [1, h - 6, inside, 1, body],
    [1, h - 5, inside - 1, 3, body],
    [w - 2, h - 5, 1, 3, trim],
    [1, h - 2, inside, 1, trim],
  ];
  for (const [left, top, width, height, color] of bands) {
    rect(ctx, color, x + left, y + top, width, height);
  }
}

export function azulejo(ctx, x, y, w, h, ink, ground) {
  rect(ctx, ground,x,y,w,h);
  for (let yy=0; yy<=h-4; yy+=4) for (let xx=0; xx<=w-5; xx+=5) {
    rect(ctx, ink, x+xx+2,y+yy,1,3);
    rect(ctx, ink, x+xx+1,y+yy+1,3,1);
  }
}

function monitor(ctx, x, y, tone) {
  rect(ctx,"#344653",x,y,15,10);
  rect(ctx,tone,x+1,y+1,13,6);
  rect(ctx,"#d6e7de",x+2,y+2,8,1);
  rect(ctx,"#344653",x+5,y+10,5,1);
}

function mug(ctx,x,y,color) {
  rect(ctx,"#504d50",x,y,6,5);
  rect(ctx,color,x+1,y,4,4);
  rect(ctx,"#ead9bd",x+1,y,3,1);
}

function paper(ctx,x,y,w,h,theme) {
  rect(ctx,theme.paper,x,y,w,h);
  for (let j=2;j<h-1;j+=2) rect(ctx,"#9e9a85",x+2,y+j,Math.max(1,w-4-(j%3)),1);
}

export function drawProp(ctx, prop, theme, modern) {
  const [kind,x,y,w,h] = prop;
  if (!modern) {
    const paint = studioDetails[kind] ?? studioObjects[kind];
    if (paint) {
      paint(ctx,x,y,w,h,theme);
      return;
    }
  }
  if (kind === "plant") {
    rect(ctx,"#6e574f",x+2,y+9,8,6);
    rect(ctx,"#bb795c",x+3,y+9,6,4);
    rect(ctx,"#385b4f",x,y+3,12,6);
    rect(ctx,"#54866a",x+2,y+1,8,8);
    rect(ctx,"#8eac7c",x+3,y,4,5);
    return;
  }
  if (kind === "stool" || kind === "bench") {
    rect(ctx,"#323b45",x,y,w,h);
    rect(ctx,theme.fabric,x+1,y+1,w-2,h-4);
    rect(ctx,modern?"#9fb6bc":"#b0b4a3",x+2,y+1,w-4,2);
    rect(ctx,theme.surface[0],x+2,y+h-3,2,2);
    rect(ctx,theme.surface[0],x+w-4,y+h-3,2,2);
    return;
  }

  furniture(ctx,theme,x,y,w,h);
  switch (kind) {
    case "shelf":
      for (let dx=4;dx<w-5;dx+=8) {
        rect(ctx,["#446b77","#d0ad71",theme.accent,"#b17764"][(dx/4|0)%4],x+dx,y+4,4,h-10);
        rect(ctx,theme.paper,x+dx+4,y+5,2,h-11);
      }
      break;
    case "desk":
      rect(ctx,"#596565",x+3,y+2,w-6,2);
      monitor(ctx,x+24,y+4,"#82aeb8");
      rect(ctx,"#c7c1ae",x+26,y+15,11,2);
      paper(ctx,x+6,y+4,12,9,theme);
      mug(ctx,x+w-10,y+7,theme.accent);
      break;
    case "materials":
      if (modern) rect(ctx,"#789496",x+3,y+1,w-6,3);
      for (let dx=7;dx<w-13;dx+=17) {
        rect(ctx,"#6c716c",x+dx,y+4,12,9);
        rect(ctx,["#81a6a6","#d1a587","#b9b38b"][Math.floor(dx/17)%3],x+dx+1,y+4,10,7);
        rect(ctx,theme.wall[3],x+dx+2,y+4,8,1);
      }
      break;
    case "printer":
      rect(ctx,"#526267",x+4,y+2,w-8,h-6);
      rect(ctx,"#b4b5a5",x+6,y+2,w-12,h-8);
      rect(ctx,"#374b55",x+8,y+6,w-16,2);
      paper(ctx,x+9,y+9,w-18,6,theme);
      break;
    case "counter":
      rect(ctx,"#9d7657",x+w-15,y+1,14,h-2);
      for(let step=0;step<12;step+=3) rect(ctx,"#c49b72",x+w-13+step,y+8+(step%5),2,1);
      monitor(ctx,x+12,y+5,"#8fb5bd");
      paper(ctx,x+36,y+5,13,8,theme);
      break;
    case "review":
      rect(ctx,theme.wall[0],x+54,y+2,1,h-4);
      for (let i=0;i<3;i++) rect(ctx,["#8baca6","#bd9d7f","#7796af"][i],x+13+i*13,y+8,10,9);
      paper(ctx,x+80,y+7,17,12,theme);
      break;
    case "pinboard":
      rect(ctx,modern?"#e2dfcf":"#74836e",x+2,y+1,w-4,h-4);
      for (const dx of [7,23,39]) paper(ctx,x+dx,y+2,10,8,theme);
      break;
    case "kitchen":
      azulejo(ctx,x+1,y+1,w-2,10,theme.accent,theme.kitchen[2]);
      rect(ctx,"#a9b8b8",x+2,y+13,w-4,41);
      rect(ctx,"#657a79",x+6,y+18,17,17);
      rect(ctx,"#acbab3",x+8,y+20,13,11);
      rect(ctx,"#4f6465",x+13,y+14,3,9);
      for(let j=0;j<5;j++) rect(ctx,"#889d97",x+7,y+39+j*2,18,1);
      mug(ctx,x+26,y+42,"#d7e0cd");
      rect(ctx,"#4b585c",x+7,y+55,22,14);
      rect(ctx,"#778d8e",x+9,y+57,18,3);
      break;
    case "coffee":
      rect(ctx,modern?"#98a9a8":"#91664c",x+8,y+6,26,10);
      mug(ctx,x+11,y+7,theme.paper);
      mug(ctx,x+22,y+8,theme.accent);
      paper(ctx,x+48,y+4,12,10,theme);
      break;
    case "cupboard":
      azulejo(ctx,x+1,y+1,w-2,5,theme.accent,theme.kitchen[2]);
      for (let dx=7;dx<w-7;dx+=9) mug(ctx,x+dx,y+8,dx%2?theme.paper:theme.accent);
      break;
    default:
      rect(ctx,theme.surface[0],x+Math.floor(w/2)-2,y+h-4,4,1);
  }
}

