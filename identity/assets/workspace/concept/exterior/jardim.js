// Garden of Lighthouse. Original design on the office's native grill, in whole pixels.
import { paintStudioSurface } from '../interior-escritorio.js';
import { paintFarolPaving } from './rua.js';

function box(ctx, color, x, y, w = 1, h = 1) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

function seedAt(x, y) {
  let n = Math.imul(x + 173, 0x1f1f1f1f) ^ Math.imul(y - 53, 0x45d9f3b);
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  return (n ^ (n >>> 16)) >>> 0;
}

function dice(seed) {
  return max => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor(seed / 4294967296 * max);
  };
}

// Filling with pixel lines to preserve the contour steps.
function shape(ctx, color, points) {
  const ys = points.map(p => p[1]);
  ctx.fillStyle = color;
  for (let y = Math.min(...ys); y < Math.max(...ys); y++) {
    const hits = [];
    for (let i = 0; i < points.length; i++) {
      const [x1,y1] = points[i], [x2,y2] = points[(i+1) % points.length];
      if (Math.min(y1,y2) <= y + .5 && y + .5 < Math.max(y1,y2)) {
        hits.push(x1 + (y+.5-y1) * (x2-x1)/(y2-y1));
      }
    }
    hits.sort((a,b) => a-b);
    for (let i=0; i+1<hits.length; i+=2) {
      const start = Math.ceil(hits[i]-.5);
      ctx.fillRect(start,y,Math.ceil(hits[i+1]-.5)-start,1);
    }
  }
}

function stamp(width, height, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  paint(canvas.getContext('2d'));
  return canvas;
}

function tuft(ctx, x, y, color, scale = 1) {
  box(ctx,color,x-2,y-2*scale,1,scale);
  box(ctx,color,x-1,y-scale,2,scale);
  box(ctx,color,x+1,y-3*scale,1,2*scale);
  box(ctx,color,x+2,y-4*scale,1,scale);
}

// The grass pattern repeats on both axes and includes the tips of the tufts next to the limits.
let grass;
const grassPatterns = new WeakMap();
const drawGrassTile = ctx => {
  box(ctx,'#91a66e',0,0,256,256);
  const random = dice(31415);
  for (let i=0;i<1550;i++) {
    const x = random(256), y = random(256), variant = random(12);
    const len = 2 + random(5);
    for (const dx of [-256,0,256]) for (const dy of [-256,0,256]) {
      const u=x+dx,v=y+dy;
      if (u < -7 || u > 260 || v < -2 || v > 260) continue;
      if (variant === 0) tuft(ctx,u,v,'#809969');
      else if (variant === 1) {
        box(ctx,'#879e69',u,v,len);
        box(ctx,'#a6b579',u+2,v-1,2);
      } else if (variant < 5) box(ctx,'#9bac74',u,v,len);
      else box(ctx,variant < 9 ? '#8ba06b' : '#95aa71',u,v,1 + len%3);
    }
  }
};

export function paintFarolGrass(ctx, x, y, width, height) {
  grass ??= stamp(256,256,drawGrassTile);
  if(!grassPatterns.has(ctx)) grassPatterns.set(ctx,ctx.createPattern(grass,'repeat'));
  ctx.fillStyle=grassPatterns.get(ctx);
  ctx.fillRect(x,y,width,height);
}

function branch(ctx, x1,y1,x2,y2,thickness) {
  const steps = Math.max(Math.abs(x1-x2),Math.abs(y1-y2));
  for (let i=0;i<=steps;i++) {
    const x=Math.round(x1+(x2-x1)*i/steps), y=Math.round(y1+(y2-y1)*i/steps);
    box(ctx,'#454e40',x,y,thickness+1,2);
    box(ctx,'#887354',x,y,Math.max(1,thickness-2));
  }
}

const pineColors = ['#344e45','#436459','#527969','#6f8d6a','#91a575'];
const oliveColors = ['#4a5e50','#5d7560','#778c6d','#95a483','#b3b99a'];

function crown(ctx,x,y,w,h,colors,random) {
  const contour = [[0,.63],[.03,.38],[.14,.29],[.16,.18],[.32,.13],[.41,0],[.60,.03],[.66,.12],[.80,.14],[.84,.24],[.94,.33],[1,.50],[.98,.71],[.87,.83],[.74,.84],[.67,.97],[.51,1],[.42,.91],[.28,.94],[.22,.83],[.10,.81]];
  const plot = (color,dx,dy,width,height) => shape(ctx,color,contour.map(([u,v])=>[x+dx+Math.round(u*width),y+dy+Math.round(v*height)]));
  plot(colors[0],0,0,w,h);
  plot(colors[1],1,0,w-3,h-3);
  plot(colors[2],2,0,w-5,Math.max(4,h-6));
  plot(colors[3],3,1,Math.floor(w*.62),Math.floor(h*.48));
  for(let i=0;i<Math.floor(w*.25);i++){
    const u=3+random(w-7), v=3+random(Math.max(1,h-7));
    if (u<5 || u>w-6 || v>h*.7) continue;
    box(ctx,v<h*.40 ? colors[4] : colors[1],x+u,y+v,1+random(4));
    if(i%4===0) box(ctx,colors[2],x+u+1,y+v-1,2);
  }
}

function treeSprite(kind,variant) {
  const pine=kind==='pinheiro', random=dice(321+variant*767);
  return stamp(96,89,ctx=>{
    // The foot is in (43.77). The pine canopy opens a sun umbrella displaced by the wind.
    shape(ctx,'#758d62',[[25,76],[32,71],[49,69],[65,67],[77,70],[81,74],[76,78],[57,80],[36,80]]);
    shape(ctx,'#667f5c',[[34,76],[44,71],[58,72],[68,75],[57,77],[37,79]]);
    const lean = pine ? 4+variant%4 : -2;
    shape(ctx,'#455548',[[37,78],[41,72],[41,56],[38+lean,45],[41+lean,34],[46+lean,36],[45+lean,47],[47,57],[46,70],[50,77],[45,76],[43,78]]);
    shape(ctx,'#92795a',[[39,76],[43,69],[43,56],[40+lean,47],[41+lean,39],[43+lean,39],[43+lean,47],[45,56],[44,70],[43,74]]);
    branch(ctx,44,60,27,44,3); branch(ctx,28,44,23,36,2);
    branch(ctx,45,53,61,39,3); branch(ctx,58,42,69,38,2);
    branch(ctx,44+lean,44,36,33,2);
    const lobes=pine ? [[13,24,31,15],[33,16,31,16],[53,23,24,14],[10,33,30,15],[23,27,33,18],[45,31,28,14],[35,19,31,15]] :
      [[29,23,23,22],[41,20,21,21],[18,34,22,18],[50,32,22,22],[30,35,24,24],[44,32,19,19]];
    for(const [x,y,w,h] of lobes) crown(ctx,x+random(5)-2,y+random(3)-1,w,h,pine?pineColors:oliveColors,random);
    tuft(ctx,38,77,'#677f59'); box(ctx,'#a0af75',39,75,2);
  });
}

const trees=new Map();

function tree(ctx,x,y,kind,variant=0) {
  const key=kind+':'+variant%3;
  if(!trees.has(key)) trees.set(key,treeSprite(kind,variant%3));
  ctx.drawImage(trees.get(key),x-43,y-77);
}

function lavender(ctx,x,y,random,flower) {
  const leaves=['#556e59','#648264','#849575'];
  for(let i=0;i<8;i++){
    const dx = i-4, height=3+random(5), bend=Math.sign(dx);
    box(ctx,leaves[i%3],x+dx,y-height,1,height);
    box(ctx,leaves[(i+1)%3],x+dx+bend,y-height-2,1,3);
    if(i%2===0) {
      box(ctx,flower,x+dx+bend,y-height-3,2,3);
      box(ctx,flower==='#877199'?'#c2a3ba':'#e8d6a0',x+dx+bend,y-height-4);
    }
  }
}

function island(ctx,x,y,width,seed,bloom=true) {
  const random=dice(seed);
  const h=Math.max(8,Math.round(width*.20));
  const rim=[[0,0],[.07,-.52],[.23,-.72],[.39,-1],[.55,-.79],[.71,-.9],[.87,-.52],[.99,-.38],[1,0],[.87,.30],[.64,.39],[.46,.30],[.27,.43],[.11,.27]];
  shape(ctx,'#819665',rim.map(([u,v])=>[x+Math.round(width*u),y+Math.round(h*v)]));
  for(let i=3;i<width-2;i+=4+random(5)){
    const yy=y-1+random(4);
    if(i%3!==0 && bloom) lavender(ctx,x+i, yy,random,random(5)?'#877199':'#baa260');
    else for (let j=0;j<3;j++) tuft(ctx,x+i+j*2,yy-random(4),'#69855f',1+random(2));
  }
  for(let i=0;i<width/9;i++) box(ctx,'#b4ba86',x+random(width),y+random(3),2);
}

function bench(ctx,x,y) {
  box(ctx,'#809166',x+3,y+2,31,4);
  for(const dx of [3,24]){
    box(ctx,'#485a52',x+dx,y-3,3,8);
    box(ctx,'#8c9680',x+dx,y,1,4);
  }
  box(ctx,'#665c48',x,y-11,31,4);
  box(ctx,'#d0a26c',x+1,y-11,29);
  box(ctx,'#aa7e53',x+1,y-9,29);
  box(ctx,'#504e43',x,y-5,31,5);
  box(ctx,'#bc9365',x+1,y-5,29,2);
  box(ctx,'#d4aa77',x+1,y-2,29);
  for(const dx of [1,28]) box(ctx,'#55645b',x+dx,y-5,2,3);
}

function stone(ctx,x,y) {
  shape(ctx,'#748969',[[x-3,y-2],[x,y-5],[x+4,y-5],[x+7,y-2],[x+6,y+1],[x,y+2],[x-3,y]]);
  box(ctx,'#adb09a',x-1,y-3,5,2); box(ctx,'#c3c1a3',x+1,y-4,3);
}

export function paintFarolProp(ctx,kind,x,y,seed=0) {
  if(kind==='pine'||kind==='tree') tree(ctx,x,y,kind==='pine'?'pinheiro':'oliveira',seed%3);
  else if(kind==='bench') bench(ctx,x-15,y);
  else if(kind==='rock') stone(ctx,x,y);
  else {
    const width=kind==='bush'?24:32;
    island(ctx,x-width/2,y,width,seed,kind!=='hedge');
  }
}

const groups = [
  // Planting beds to the north and west, with clearings between the trees.
  ['canteiro',-73,77,66,2],['pinheiro',-55,59,1],['pinheiro',-5,34,0],
  ['canteiro',9,-22,86,17],['oliveira',173,-17,1],['canteiro',268,-32,80,12],['pinheiro',488,-18,1],
  ['canteiro',566,-18,53,6],['oliveira',666,25,0],['pinheiro',752,71,2],
  ['canteiro',-56,192,47,10],['oliveira',-28,184,2],['pedra',-40,193],
  ['canteiro',-100,310,78,22],['pinheiro',-94,295,1],['pedra',-16,309],
  ['canteiro',665,175,66,3],['pinheiro',707,151,0],['oliveira',745,191,1],
  ['canteiro',653,292,82,7],['oliveira',683,274,0],['pedra',736,293],
  ['canteiro',-72,415,107,2],['pinheiro',-39,433,2],['canteiro',65,413,57,22],
  ['banco',95,386],['canteiro',268,421,93,4],['banco',308,386],['pedra',368,423],
  ['canteiro',445,438,90,33],['oliveira',506,426,2],['canteiro',619,411,96,46],
  ['pinheiro',704,444,1],['pedra',714,420],['canteiro',80,516,82,81],['oliveira',133,506,0],
];

function item(ctx,[kind,x,y,a,b]){
  if(kind==='canteiro') island(ctx,x,y,a,b);
  else if(kind==='banco') bench(ctx,x,y);
  else if(kind==='pedra') stone(ctx,x,y);
  else tree(ctx,x,y,kind,a);
}

let paving;

function studioPromenadePaving(ctx,left,y,width) {
  paving ??= stamp(240,32,ctx=>paintStudioSurface(ctx,'passeio',0,0,240,32));
  const first=Math.floor(left/240)*240;
  for(let x=first;x<left+width;x+=240) ctx.drawImage(paving,x,y);
}

function promenade(ctx,left,right,y=335,paintSurface=studioPromenadePaving) {
  const width=right-left;
  box(ctx,'#758467',left,y-1,width,2);
  paintSurface(ctx,left,y,width,32);
  box(ctx,'#c9c0a4',left,y+32,width,2);
  box(ctx,'#93927b',left,y+34,width,2);
  box(ctx,'#7c9069',left,y+36,width,2);
  // Two rows of dark tesselae describe a low wave on the sidewalk.
  const wave=[0,0,1,1,2,2,3,3,3,3,2,2,1,1,0,0,-1,-1,-2,-2,-3,-3,-3,-3,-2,-2,-1,-1];
  for(let x=Math.floor(left/3)*3;x<right;x+=3){
    const phase=((x/3)%wave.length+wave.length)%wave.length;
    const row=y+23+wave[phase];
    box(ctx,'#758176',x,row,3,2);
    box(ctx,'#dad0b1',x,row+2,2);
  }
}

export function paintFarolPromenade(ctx,left,right,y) {
  // Keep the decorative wave but continue the garden paths at their world tile phase.
  promenade(ctx,left,right,y,paintFarolPaving);
}

export function paintGarden(ctx,{left,top,right,bottom},comRua=false){
  paintFarolGrass(ctx,left,top,right-left,bottom-top);
  promenade(ctx,left,right);
  // The remote plantations extend the garden beyond the central composition.
  for(let cy=Math.floor((top-60)/124);cy<=Math.floor((bottom+85)/124);cy++){
    for(let cx=Math.floor((left-100)/144);cx<=Math.floor((right+90)/144);cx++){
      const seed=seedAt(cx,cy),random=dice(seed),x=cx*144+random(80),y=cy*124+random(62);
      if(x>-170 && x<835 && y>-72 && y<550) continue;
      if(y>321 && y<430) continue;
      island(ctx,x-15,y+9,30+random(30),seed,random(2)===0);
      if(random(4)!==0) tree(ctx,x,y,random(2)?'oliveira':'pinheiro',random(3));
    }
  }
  for(const obj of groups) {
    const [kind,x,y,...details]=obj;
    const base=comRua && y>=410 ? y+130 : y;
    if(x < left-120 || x > right+90 || base < top-20 || base > bottom+85) continue;
    item(ctx,[kind,x,base,...details]);
  }
}
