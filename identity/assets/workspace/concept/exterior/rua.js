// Extension of the Lighthouse Garden. Grid and light shared with the office scenery.
import { CAR_HEIGHT, CAR_WIDTH, carProfiles, carWheelPhase, loadCarProfiles, paintCar } from './carros/frota.js';

function rect(g, color, x, y, width, height=1) {
  g.fillStyle=color;
  g.fillRect(x,y,width,height);
}

export const roadHeight=88;
let surface;
function streetTile() {
  if(surface) return surface;
  const tile = document.createElement('canvas');
  tile.width=192;
  tile.height=roadHeight;
  const ink=tile.getContext('2d');
  rect(ink,'#606e71',0,0,192,88);
  rect(ink,'#536367',0,0,192,3);
  rect(ink,'#59686b',0,3,192,3);
  rect(ink,'#58676a',0,84,192,4);
  let seed=1987;
  function next(limit) {
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return Math.floor(seed/4294967296*limit);
  }
  for(let i=0;i<245;i++) {
    rect(ink,i%3===0?'#697678':'#59696c',next(192),next(88),1+next(3));
  }
  rect(ink,'#c3bea3',6,43,30,2);
  rect(ink,'#b9b69d',102,43,30,2);
  rect(ink,'#9ca399',31,44,5);
  rect(ink,'#9ca399',104,43,3);
  surface=tile;
  return surface;
}

// The slabs share the origin of the world along all the way.
let limestone;
function pavingTile() {
  if(limestone) return limestone;
  const tile=document.createElement('canvas');
  tile.width=32;
  tile.height=16;
  const stone=tile.getContext('2d');
  rect(stone,'#b5ad96',0,0,32,16);
  for (let row=0;row<2;row++) for(let col=-1;col<3;col++){
    const x=col*16+row*8,y=row*8;
    rect(stone,(row+col)%2?'#cfc5a9':'#d5cbb1',x+1,y+1,15,7);
    rect(stone,'#e3d8ba',x+2,y+1,10);
    rect(stone,'#c6bca3',x+9,y+6,6);
  }
  limestone=tile;
  return limestone;
}

export function paintFarolPaving(g,x,y,w,h){
  g.fillStyle=g.createPattern(pavingTile(),'repeat');
  g.fillRect(x,y,w,h);
}

function kerb(g,left,right,y) {
  rect(g,'#6f7c73',left,y,right-left,5);
  for(let x=Math.floor(left/24)*24;x<right;x+=24) {
    rect(g,'#d3cbb3',x+1,y,23,2);
    rect(g,'#aaa58f',x+1,y+2,23);
    rect(g,'#8a8c7f',x+1,y+3,23);
  }
}

function drain(g,x,y) {
  rect(g,'#919a91',x,y,15,6);
  rect(g,'#4a5b60',x,y+1,15,5);
  for(let i=2;i<14;i+=3) rect(g,'#7b8580',x+i,y+2,1,3);
}

export const roadTop=402;

export function paintFarolRoad(g,x,y,w,h,crossing) {
  g.save();
  g.translate(0,y);
  g.scale(1,h/roadHeight);
  g.fillStyle=g.createPattern(streetTile(),'repeat');
  g.fillRect(x,0,w,roadHeight);
  g.restore();
  kerb(g,x,x+w,y-4);
  kerb(g,x,x+w,y+h);
  for(let stripe=y+8;stripe<y+h-5;stripe+=11) {
    rect(g,'#c2c1aa',crossing,stripe,30,5);
    rect(g,'#cdcab2',crossing+1,stripe+1,27,3);
    rect(g,'#b0b3a2',crossing+26,stripe+4,4);
  }
  for(let drainX=Math.floor((x-45)/384)*384+45;drainX<x+w;drainX+=384) {
    if(drainX>=x) drain(g,drainX,y+2);
    if(drainX+138>=x&&drainX+153<=x+w) drain(g,drainX+138,y+h-8);
  }
}

export function paintStreet(g,{left,right,top,bottom}){
  // The horizontal arm enters the corridor; the long branch spills onto the treadmill.
  rect(g,'#788c6c',-13,182,62,37);
  rect(g,'#82936e',-13,210,37,124);
  paintFarolPaving(g,-11,183,60,33);
  paintFarolPaving(g,-11,215,33,120);
  rect(g,'#e4d9bb',-11,183,59);
  rect(g,'#e3d7b8',-11,184,1,151);
  rect(g,'#9b9a81',22,216,1,118);
  rect(g,'#a6a189',22,215,26);

  if(bottom<365 || top>515) return;
  paintFarolPaving(g,-11,366,33,32);
  rect(g,'#a7a58b',-12,370,1,23);
  rect(g,'#a7a58b',22,370,1,23);
  rect(g,'#bbc0a2',left,395,right-left,2);
  kerb(g,left,right,397);
  g.save();
  g.translate(0,roadTop);
  g.fillStyle=g.createPattern(streetTile(),'repeat');
  g.fillRect(left,0,right-left,roadHeight);
  g.restore();
  kerb(g,left,right,490);
  paintFarolPaving(g,left,495,right-left,17);
  rect(g,'#92977f',left,512,right-left,2);
  // The worn paint reveals the bitumen between the traces, the sidewalk joints reach the lancil.
  for (let y=410;y<486;y+=11) {
    rect(g,'#c2c1aa',-9,y,30,5);
    rect(g,'#cdcab2',-8,y+1,27,3);
    rect(g,'#b0b3a2',17,y+4,4);
  }
  for(let x=Math.floor((left-45)/384)*384+45;x<right;x+=384) {
    drain(g,x,404);
    drain(g,x+138,482);
  }
}

export function paintSideDoor(g,studio) {
  // The cut affects only the copy of the facade: closes the southern threshold and opens 33 px to the west.
  g.drawImage(studio,120,330,48,7,176,330,48,7);
  g.drawImage(studio,60,183,8,33,48,183,8,33);
  rect(g,'#d7ccb0',47,184,4,31);
  for(const y of [181,215]) {
    rect(g,'#655b50',46,y,9,3);
    rect(g,'#e7ddc7',46,y,8);
  }
  // Two glazed leaves collected against the shoulder pads leave the center free.
  for(const y of [184,212]) {
    rect(g,'#47625f',47,y,12,2);
    rect(g,'#a5c4b6',49,y,8);
  }
  rect(g,'#516e65',32,191,12,17);
  rect(g,'#789488',33,192,10,15);
  for(let x=35;x<43;x+=3) rect(g,'#547568',x,193,1,13);
}

const spacing=1060;
let trafficImages;
export async function loadTraffic() {
  trafficImages=loadCarProfiles();
  await Promise.all(trafficImages.map(image=>image.decode()));
}

export function paintTraffic(g,bounds,seconds){
  if(bounds.bottom<roadTop || bounds.top>roadTop+roadHeight) return;
  for(let i=0;i<carProfiles.length;i++) {
    const image=trafficImages?.[i];
    if(!image) continue;
    const dir=i%2===0?1:-1;
    const start=Math.floor(i/2)*spacing/(carProfiles.length/2)+(dir===1?180:15);
    const distance=seconds*(dir===1?39:34);
    const phase=carWheelPhase(distance);
    const x0=Math.round(start+dir*distance);
    const laneCenter=roadTop+(dir===1?3:1)*roadHeight/4;
    const y=Math.round(laneCenter-CAR_HEIGHT/2);
    let x=x0+Math.ceil((bounds.left-CAR_WIDTH-x0)/spacing)*spacing;
    for(;x<bounds.right;x+=spacing) paintCar(g,image,phase,dir,x,y);
  }
}
