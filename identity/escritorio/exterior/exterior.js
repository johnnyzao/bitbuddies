import { paintStudio, paintStudioSurface, studioAgents, studioSpawn } from '../../assets/workspace/concept/interior-escritorio.js';
import { createSpriteAtlas, drawRobot } from '../../assets/agents/concept/sprites-escritorio/robots.js';
import { paintFarolBuilding, paintFarolGround } from '../../assets/workspace/concept/exterior/farol.js';
import { loadTraffic, paintTraffic, roadTop, roadHeight } from '../../assets/workspace/concept/exterior/rua.js';

const canvas = document.querySelector('#map');
const ctx = canvas.getContext('2d', { alpha:false });
const scenery = document.createElement('canvas');
const sceneryCtx = scenery.getContext('2d', {alpha:false});
const viewport = document.querySelector('#viewport');
const studio = document.createElement('canvas');
studio.width = 672;
studio.height = 384;
const studioCtx = studio.getContext('2d');
paintStudio(studioCtx,'estudio');
const atlas = createSpriteAtlas();
for (const [index,facing,x,y] of studioAgents) drawRobot(studioCtx,atlas,index,facing,'idle',0,x,y);
drawRobot(studioCtx,atlas,0,'sul','idle',0,...studioSpawn);

// They guard the position of the threshold and the geometry of the approved variant in world pixels.
const places = {
  poente: {x:4,y:68, thumb:[-81,-6]},
  entrada: {x:23,y:200, thumb:[6,178]},
  nascente: {x:668,y:265, thumb:[655,231]},
  rua: {x:135,y:438, thumb:[23,404]},
};
const originalEntrance={x:200,y:342,thumb:[171,326]};
const overview = {x:306,y:220};
const view = {...overview, zoom:1, place:null};
const magnifications = [.75,1,1.5,2,3];
const modeButtons = [...document.querySelectorAll('[data-mode]')];
const placeButtons = [...document.querySelectorAll('[data-place]')];
const status = document.querySelector('#status');
let mode = 'rua', scale = 1, pending = false, bounds;
const trafficButton=document.querySelector('#traffic');
let moving=true, animation=0, previousTime=null, seconds=0;

function paintScene(target,bounds,variant){
  if (variant==='antes') {
    target.fillStyle='#162a39';
    target.fillRect(bounds.left,bounds.top,bounds.right-bounds.left,bounds.bottom-bounds.top);
    target.drawImage(studio,0,0);
    return;
  }
  paintFarolGround(target,bounds,variant==='rua');
  paintFarolBuilding(target,studio,variant==='rua');
  if(variant!=='rua') paintStudioSurface(target,'soleira',176,330,48,17);
}

function redrawTraffic() {
  if(!bounds || mode!=='rua') return;
  const y=Math.max(roadTop,bounds.top), end=Math.min(roadTop+roadHeight,bounds.bottom);
  if(y>=end) return;
  ctx.drawImage(scenery,0,y-bounds.top,canvas.width,end-y,bounds.left,y,canvas.width,end-y);
  paintTraffic(ctx,bounds,seconds);
}

function tick(time){
  if(previousTime===null) previousTime=time;
  if(time-previousTime>=32){
    seconds+=(time-previousTime)/1000;
    previousTime=time;
    redrawTraffic();
  }
  animation=requestAnimationFrame(tick);
}

function syncTraffic(){
  cancelAnimationFrame(animation);
  previousTime=null;
  trafficButton.textContent=moving?'Pausar trânsito':'Retomar trânsito';
  if(moving && mode==='rua' && !document.hidden) animation=requestAnimationFrame(tick);
}
trafficButton.addEventListener('click',()=>{moving=!moving;syncTraffic()});
document.addEventListener('visibilitychange',syncTraffic);

function refresh(){
  const scene = viewport.getBoundingClientRect();
  const plane = canvas.getBoundingClientRect();
  if (!scene.width || !scene.height || !plane.width || !plane.height) return;
  const fit = Math.min(scene.width/852,scene.height/566);
  const desired = fit*magnifications[view.zoom];
  // Detailed magnifications use whole physical pixels whenever they fit.
  const density = window.devicePixelRatio || 1;
  const nearest = Math.round(desired*density)/density;
  scale = view.zoom > 1 && Math.abs(nearest-desired) < desired*.05 ? nearest : desired;
  const w=Math.max(1,Math.ceil(plane.width/scale)),h=Math.max(1,Math.ceil(plane.height/scale));
  if(canvas.width!==w) canvas.width=w;
  if(canvas.height!==h) canvas.height=h;
  if(scenery.width!==w) scenery.width=w;
  if(scenery.height!==h) scenery.height=h;
  // The useful view remains focused on the office. The same map fills the page behind the panels.
  const left=Math.round(view.x-(scene.left-plane.left+scene.width/2)*w/plane.width);
  const top=Math.round(view.y-(scene.top-plane.top+scene.height/2)*h/plane.height);
  bounds={left,top,right:left+w,bottom:top+h};
  sceneryCtx.setTransform(1,0,0,1,-left,-top);
  sceneryCtx.imageSmoothingEnabled=false;
  paintScene(sceneryCtx,bounds,mode);
  ctx.setTransform(1,0,0,1,-left,-top);
  ctx.imageSmoothingEnabled=false;
  ctx.drawImage(scenery,left,top);
  if(mode==='rua') paintTraffic(ctx,bounds,seconds);
  document.querySelector('#out').disabled = view.zoom === 0;
  document.querySelector('#in').disabled = view.zoom === magnifications.length-1;
  for(const button of placeButtons) button.setAttribute('aria-pressed',String(button.dataset.place===view.place));
  for(const button of modeButtons) button.setAttribute('aria-pressed',String(button.dataset.mode===mode));
}

function renderSoon(){
  if(pending) return;
  pending=true;
  requestAnimationFrame(()=>{pending=false;refresh()});
}

for(const button of modeButtons) button.addEventListener('click',()=>{
  mode=button.dataset.mode;
  view.place=null;
  status.textContent={antes:'Exterior anterior.',jardim:'View with garden.',rua:'Wear it with street.'}[mode];
  updatePlaces();
  syncTraffic();
  refresh();
});
function placeFor(button) {
  return button.dataset.place==='entrada' && mode!=='rua' ? originalEntrance : places[button.dataset.place];
}
function updatePlaces(){
  const withStreet=mode==='rua';
  document.querySelector('[data-place="rua"]').hidden=!withStreet;
  document.querySelector('#street-tools').hidden=!withStreet;
  const entry=document.querySelector('#entry-name');
  entry.firstChild.textContent=withStreet?'Entrance':'South entrance';
  entry.querySelector('small').textContent=withStreet?'Lioz path':'Stone-paved sidewalk';
  for(const button of placeButtons){
    if(button.hidden) continue;
    const thumb=button.querySelector('canvas'), brush=thumb.getContext('2d');
    const [left,top]=placeFor(button).thumb;
    brush.setTransform(1,0,0,1,-left,-top);
    const area={left,top,right:left+thumb.width,bottom:top+thumb.height};
    paintScene(brush,area,withStreet?'rua':'jardim');
    if(withStreet) paintTraffic(brush,area,0);
  }
}
for(const button of placeButtons){
  button.addEventListener('click',()=>{
    const place=placeFor(button);
    Object.assign(view,{x:place.x,y:place.y,zoom:3,place:button.dataset.place});
    status.textContent=button.querySelector('span').firstChild.textContent;
    refresh();
  });
}

function fit(){
  Object.assign(view,overview,{zoom:1,place:null});
  status.textContent='General view of the office.';
  refresh();
}
function zoom(delta){
  view.zoom=Math.max(0,Math.min(magnifications.length-1,view.zoom+delta));
  status.textContent='Escala '+(view.zoom+1)+' de '+magnifications.length+'.';
  refresh();
}
document.querySelector('#out').addEventListener('click',()=>zoom(-1));
document.querySelector('#in').addEventListener('click',()=>zoom(1));
document.querySelector('#fit').addEventListener('click',fit);
function move(dx,dy){
  view.place=null;
  view.x+=dx;
  view.y+=dy;
  renderSoon();
}
viewport.addEventListener('keydown',event=>{
  if(event.target!==viewport) return;
  const steps={ArrowUp:[0,-32],ArrowDown:[0,32],ArrowLeft:[-32,0],ArrowRight:[32,0]};
  if(Object.hasOwn(steps,event.key)){ event.preventDefault();move(...steps[event.key]); }
  else if(event.key==='Home') {event.preventDefault();fit()}
});
let drag=null;
viewport.addEventListener('pointerdown',event=>{
  if(event.target!==viewport || event.button!==0 || !event.isPrimary) return;
  viewport.focus({preventScroll:true});
  drag={id:event.pointerId,x:event.clientX,y:event.clientY};
  viewport.setPointerCapture(event.pointerId);
});
viewport.addEventListener('pointermove',event=>{
  if(!drag || drag.id!==event.pointerId) return;
  move((drag.x-event.clientX)/scale,(drag.y-event.clientY)/scale);
  drag.x=event.clientX;drag.y=event.clientY;
});
viewport.addEventListener('lostpointercapture',()=>{ drag=null });
const resize = new ResizeObserver(renderSoon);
resize.observe(viewport);
resize.observe(canvas);
updatePlaces();
refresh();
loadTraffic().then(()=>{updatePlaces();refresh();syncTraffic()}).catch(()=>{
  trafficButton.disabled=true;
  trafficButton.textContent='Transit unavailable';
});
