'use strict';

const data = window.BITBUDDIES_PREVIEW;
const root = document.documentElement;
const main = document.querySelector('#conteudo');
const $ = (selector, node = main) => node.querySelector(selector);
const $$ = (selector, node = main) => [...node.querySelectorAll(selector)];
let route = 'inicio';
let dirty = true;
const theme = () => root.dataset.theme;
const pad = n => String(n).padStart(2, '0');
const formatNumber = new Intl.NumberFormat('pt-PT');

const entries = [
  ['selecao', 'Agente selecionado', 'Ao selecionar, a etiqueta que já existe ganha Gelo e mostra o 01 completo.', 'Mapa', 'Aprovado'],
  ['passagem', 'Passagem do rato', 'O 0 aparece de imediato na etiqueta do agente sob o cursor, sem o selecionar.', 'Mapa', 'Aprovado'],
  ['tostoes', 'Tostões', 'Moeda com o selo 01, à escala da carteira e numa recompensa interativa.', 'Sistema visual', 'Aprovado'],
];
const byRoute = Object.fromEntries(entries.map((e, i) => [e[0], { title: e[1], copy: e[2], category: e[3], status: e[4], no: i + 1 }]));
const button = (text, action, attrs = '', cls = '') => `<button type="button" class="button ${cls}" data-action="${action}" ${attrs}>${text}</button>`;
const panel = (title, body, extra = '') => `<section class="panel"><header class="panel-title"><h2>${title}</h2>${extra}</header><div class="panel-body">${body}</div></section>`;
const directionOptions = '<option value="0">Sul</option><option value="1">Oeste</option><option value="2">Norte</option><option value="3">Este</option>';
const map = new Image();
map.onload = () => { dirty = true; };
map.src = '../assets/workspace/concept/escritorio-bitbuddies-tilemap.png';
const atlas = new Image();
atlas.onload = () => { dirty = true; };
atlas.src = '../assets/agents/human-previews/cast.png';
const sprite = { width: 24, height: 34, footX: 12, footY: 31 };
const samples = [0, 120, 240, 480, 760, 1400, 2100, data.legacyPeriod];
const mapState = { agent: 0, selected: 0, intent: null, hoverSince: 0, profile: null, dir: 3, pose: 'stand', terrain: 'office', elapsed: 0, playing: false, last: 0 };
const agentStates = ['A trabalhar','Precisa de uma resposta','À espera do comando'];
const agentTag = (index,legacy=false) => {
  const codex=index!==1;
  return `<span class="agent-tag" aria-hidden="true"><span class="account-chip ${codex?'codex':'claude'}">${codex?'X':'C'}</span><span class="agent-tag-text">${data.cast[index].name}</span>${codex?'<span class="provider-mark">CODEX</span>':''}${legacy?'':'<span class="bit-slot"><i class="bit-zero"></i><i class="bit-one"></i></span>'}</span>`;
};
const wallet = { balance: 2450, size: 32, earned: false };
function renderHome() {
  return `<section class="intro" aria-labelledby="page-title">
    <div class="intro-copy"><p class="eyebrow"><span class="marker">■</span> Prévias aprovadas · Selo 01</p><h1 id="page-title">O 01 <span>no escritório.</span></h1><p class="lede">O 0 dá sinal de presença. O 01 confirma a seleção. Experimenta os dois estados na etiqueta de sempre e testa a moeda BitBuddies.</p><a class="button primary" href="#passagem">Experimentar o 0 e o 01 <span aria-hidden="true">↗</span></a></div>
    <figure class="art-window"><div class="window-bar"><strong><span class="led"></span> Escritório de demonstração</strong><span>MAPA / 01</span></div><div class="window-art" data-stage="hero"><canvas width="384" height="185" data-scene="hero" role="img" aria-label="Planta do escritório. A etiqueta que já existe em Crisóstomo está em Gelo e tem o selo 01."></canvas>${data.cast.map((_,i)=>`<span class="map-hit label-only" data-agent="${i}" aria-hidden="true">${agentTag(i)}</span>`).join('')}</div><figcaption class="window-meta"><span>0 ao passar · 01 ao selecionar</span><span class="tag focus">Selo 01</span></figcaption></figure>
  </section>
  <section class="index-section" aria-labelledby="index-title"><div class="index-head"><h2 id="index-title">Índice da revisão</h2><p class="lede">O estado de cada ponto aparece na respetiva ficha.</p></div><ol class="preview-index">${entries.map(([key,title,copy,_,state],i)=>`<li><a class="index-card" href="#${key}"><span class="card-num">${pad(i+1)}</span><div><h3>${title}</h3><p>${copy}</p><small class="index-state ${state==='Aprovado'?'accepted':''}">${state}</small></div><span class="card-arrow" aria-hidden="true">↗</span></a></li>`).join('')}</ol></section>
  <p class="archive">Os efeitos antigos aparecem só para comparação. A carteira e a recompensa desta página usam valores fictícios.</p>`;
}

function renderMapDemo() {
  const selection = route === 'selecao';
  const stage=(kind)=>`<div class="map-stage" data-stage="${kind}"><canvas class="stage-canvas" width="256" height="128" data-scene="${kind}" aria-hidden="true"></canvas>${data.cast.map((a,i)=>`<button class="map-hit" type="button" data-action="inspect-agent" data-agent="${i}" data-id="${i}" aria-label="${selection?'Selecionar':'Abrir perfil de'} ${a.name}" aria-pressed="false">${agentTag(i,kind==='legacy')}</button>`).join('')}</div>`;
  return `<div class="layout two">
    <figure class="panel"><div class="panel-title"><h2>Anterior</h2><span class="tag">Referência</span></div>${stage('legacy')}<figcaption class="map-readout"><span class="label">${selection?'Seleção':'Passagem do rato'}</span><strong>${selection?'Duas velas latinas e espuma':'Anel com fecho em degraus'}</strong></figcaption></figure>
    <figure class="panel"><div class="panel-title"><h2>${selection?'01 · Seleção':'0 · Passagem'}</h2><span class="tag focus">Na etiqueta de sempre</span></div>${stage('proposal')}<figcaption class="map-readout" aria-live="polite" id="map-readout"><span class="label" id="map-readout-kind"></span><strong id="map-readout-name"></strong><span id="map-readout-state" class="note"></span></figcaption></figure>
  </div>
  <section class="panel subcopy" id="demo-profile" hidden aria-live="polite"></section>
  <div class="motion-tools" aria-label="Controlos da comparação">
    <div class="toolbar">${selection?button('Ver a caminhar','walk-map','id="map-walk"','primary'):button('Simular passagem em Urraca','sim-hover','data-id="1" aria-pressed="false"','primary')+button('Ver a caminhar','walk-map','id="map-walk"')}${button('Reproduzir','play-map','id="map-play"')}${button('← Fase','prev-map')}${button('Fase →','next-map')}${button('Repor','reset-map')}${button('Limpar seleção','clear-selection')}</div>
    <label class="phase-bar" for="map-time"><span>Tempo sincronizado</span><input id="map-time" type="range" min="0" max="${data.legacyPeriod}" value="0" step="10"><output id="map-ms" for="map-time">0 ms</output></label>
    <div class="toolbar"><label>Agente <select id="map-agent">${data.cast.map((a,i)=>`<option value="${i}">${a.name}</option>`).join('')}</select></label><label>Direção <select id="map-dir">${directionOptions}</select></label><label>Pose <select id="map-pose"><option value="stand">Em repouso</option><option value="walk">A caminhar</option></select></label><label>Fundo <select id="map-terrain"><option value="office">Escritório</option><option value="contrast">Contraste neutro</option></select></label></div>
  </div>
  <div class="layout two"><section class="panel subcopy"><strong>Elenco humano</strong><div class="native-line"><canvas class="native" width="48" height="42" data-scene="native" role="img" aria-label="Agente humano BitBuddies à escala nativa, sem decoração por cima"></canvas><span>Agente ${sprite.width} × ${sprite.height} px · âncora fixa (${sprite.footX}, ${sprite.footY}) · 1×<br><span id="map-phase"></span></span></div></section><section class="panel subcopy"><strong>${selection?'O 01 confirma a escolha':'O 0 aparece no primeiro contacto'}</strong><p>${selection?'É o mesmo nome no mesmo sítio. A placa fica em Gelo e o 1 entra no encaixe ao lado do 0. A escolha mantém-se depois de tirares o cursor.':'Passa sobre a personagem ou sobre a etiqueta. A placa escurece e o 0 Gelo aparece imediatamente. Quando saíres, volta ao repouso. O 01 do agente já selecionado não muda. Também podes testar com Tab ou com o botão de simulação.'}</p></section></div>`;
}

function renderCoins() {
  return `<div class="layout two">${panel('Moeda à escala de uso',`<div class="coins"><section class="coin-case"><span class="tag">Arquivo</span><figure><img src="../tostoes/tostao.png" alt="Tostão original com a letra T" width="72" height="72" data-coin-image></figure><strong>T01 original</strong></section><section class="coin-case"><span class="tag focus">BitBuddies</span><figure><img src="../tostoes/adaptacao/bitbuddies-64.png" alt="Tostão BitBuddies com o selo 01" width="72" height="72" data-coin-image></figure><strong>Selo 01</strong></section></div><div class="toolbar" style="margin-top:10px">${[15,32,96].map(n=>button(`${n} px`,'coin-size',`data-id="${n}" aria-pressed="${n===wallet.size}"`)).join('')}</div><div class="coin-wallet"><img src="../tostoes/adaptacao/bitbuddies-64.png" width="22" height="22" alt=""><span class="label">Carteira</span><b id="wallet-balance" aria-live="polite"></b><span>tostões</span></div>`)}${panel('Recompensa',`<div class="reward-stage"><div class="reward-content" id="reward" role="status"><img src="../tostoes/adaptacao/bitbuddies-64.png" alt=""><strong>Pronto</strong><span class="note">Simula uma entrega para testar.</span></div></div><div class="toolbar" style="margin-top:10px">${button('Receber +50','gain-coins','','primary')}${button('Repor carteira','reset-coins')}</div><p class="note" style="margin-top:9px">O valor e o saldo atualizado ficam visíveis depois da animação.</p>`)}</div>`;
}
function renderWallet() {
  const b=$('#wallet-balance'); if(!b)return;
  b.textContent = formatNumber.format(wallet.balance);
  $$('[data-action="coin-size"]').forEach(e=>e.setAttribute('aria-pressed',String(Number(e.dataset.id)===wallet.size)));
  $$('[data-coin-image]').forEach(e=>{e.width=wallet.size;e.height=wallet.size;});
  const reward=$('#reward');
  reward.classList.remove('is-active');
  reward.innerHTML= wallet.earned ? '<img src="../tostoes/adaptacao/bitbuddies-64.png" alt=""><strong>+50</strong><span>Entrega concluída · Saldo atualizado</span>' : '<img src="../tostoes/adaptacao/bitbuddies-64.png" alt=""><strong>Pronto</strong><span class="note">Simula uma entrega para testar.</span>';
  if(wallet.earned){void reward.offsetWidth;reward.classList.add('is-active');}
}

const drawPixel = (ctx, x, y, w, h, fill) => {ctx.fillStyle=fill;ctx.fillRect(x,y,w,h);};
const mapCrops={hero:[267,124,915,460],bench:[474,300,520,260]};
const officeAgentPixels=[[598,394],[922,361],[655,328]];
function showFloor(ctx, w, h, type) {
  const night=theme()==='noite';
  drawPixel(ctx,0,0,w,h,night?'#26363e':'#dce8ed');
  if(type==='contrast'){
    const tones=night?['#33404a','#424d55']:['#cedae0','#e8f1f3'];
    for(let cy=0;cy<h;cy+=12){for(let cx=0;cx<w;cx+=12){drawPixel(ctx,cx,cy,12,12,tones[((cx+cy)/12)%2]);}}
    return;
  }
  if(!map.complete || !map.naturalWidth)return;
  ctx.imageSmoothingEnabled=false;
  ctx.drawImage(map,...mapCrops[type],0,0,w,h);
  if(night)drawPixel(ctx,0,0,w,h,type==='hero'?'#17213243':'#1721323b');
}
function drawAgent(ctx,x,y,agent=0,dir=0,column=0) {
  if (!atlas.complete || !atlas.naturalWidth) return;
  const { width, height, footX, footY } = sprite;
  ctx.imageSmoothingEnabled=false;
  ctx.drawImage(atlas,column*width,(agent*4+dir)*height,width,height,Math.round(x-footX),Math.round(y-footY),width,height);
}
const isBench = () => route==='selecao'||route==='passagem';
const spritePhase = () => mapState.pose==='walk'?2+Math.floor(mapState.elapsed/95)%8:0;
function benchPoints(){
  const points=[[47,98],[125,101],[212,101]];
  if(spritePhase()>=2){const [dx,dy]=[[0,1],[-1,0],[0,-1],[1,0]][mapState.dir];const step=mapState.elapsed/data.legacyPeriod;points[mapState.agent][0]+=Math.round(dx*step*32);points[mapState.agent][1]+=Math.round(dy*step*17);}
  return points;
}
function alignHits(stage,canvas,points){
  const sx=canvas.clientWidth/canvas.width,sy=canvas.clientHeight/canvas.height;
  const agentBoxes=points.map(([x,y])=>({x:(x-sprite.footX)*sx,y:(y-sprite.footY)*sy,w:sprite.width*sx,h:sprite.height*sy}));
  const placed=[];
  const overlap=(a,b)=>a.x+a.w+2>b.x&&b.x+b.w+2>a.x&&a.y+a.h>b.y&&b.y+b.h>a.y;
  $$('[data-agent]',stage).forEach((hit,i)=>{
    const box=agentBoxes[i],tag=$('.agent-tag',hit);
    hit.style.cssText=`left:${box.x}px;top:${box.y}px;width:${box.w}px;height:${box.h}px`;
    const w=tag.offsetWidth,h=tag.offsetHeight,clamp=(n,lo,hi)=>Math.min(hi,Math.max(lo,n));
    const x=clamp(box.x+(box.w-w)/2,3,canvas.clientWidth-w-3);
    const below=box.y+box.h+1,above=box.y-h-2;
    const choices=[below,above].map(y=>({x,y,w,h}));
    const region=choices.find(a=>a.y>=2&&a.y+h<=canvas.clientHeight-2&&![...placed,...agentBoxes].some(b=>overlap(a,b))) ?? {x,y:clamp(below,2,canvas.clientHeight-h-2),w,h};
    placed.push(region);
    tag.style.left=`${region.x-box.x}px`;tag.style.top=`${region.y-box.y}px`;
  });
  paintTagStates(stage);
}
function paintTagStates(stage){
  const hero=stage.dataset.stage==='hero';
  $$('[data-agent]',stage).forEach(hit=>{
    const i=Number(hit.dataset.agent),selected=i===(hero?0:mapState.selected);
    const state=selected?'selected':!hero&&i===mapState.intent?'hover':'idle';
    if(hit.dataset.plate!==state)hit.dataset.plate=state;
    if(!hero)hit.setAttribute('aria-pressed',String(selected));
  });
}
function drawLegacy(ctx,x,y,mode,elapsed,fore) {
  if(mode==='selection'){
    const frames=data.legacySelection[theme()];const i=Math.floor(elapsed/data.legacyPeriod*frames.length)%frames.length;
    for(const p of frames[i])if(p.foreground===fore)drawPixel(ctx,x+p.x,y+p.y,1,1,p.color);
  }else if(mode==='hover'){
    const shapes=data.legacyHover[theme()][Math.min(2,Math.floor(elapsed/60))];
    for(const [dx,dy,w,h,fill,isFore] of shapes)if(fore===isFore)drawPixel(ctx,x+dx,y+dy,w,h,fill);
  }
}
function drawScene(canvas) {
  const w=canvas.width,h=canvas.height,ctx=canvas.getContext('2d'),kind=canvas.dataset.scene;
  if(kind==='native'){
    showFloor(ctx,w,h,'contrast');drawAgent(ctx,w/2,36,mapState.agent,mapState.dir,spritePhase());
    return;
  }
  if(kind==='legacy'||kind==='proposal'){
    showFloor(ctx,w,h,mapState.terrain==='office'?'bench':'contrast');
    const points=benchPoints();
    const hoverAge=Math.max(0,performance.now()-mapState.hoverSince);
    for(const [i,[x,y]] of points.entries()){
      const effect= i===mapState.selected?'selection':i===mapState.intent?'hover':null;
      const age=effect==='hover'?hoverAge:mapState.elapsed;
      if(kind==='legacy')drawLegacy(ctx,x,y,effect,age,false);
      drawAgent(ctx,x,y,i,i===mapState.agent?mapState.dir:0,i===mapState.agent?spritePhase():0);
      if(kind==='legacy')drawLegacy(ctx,x,y,effect,age,true);
    }
    alignHits(canvas.parentElement,canvas,points);
    return;
  }
  showFloor(ctx,w,h,kind);
  const [left,top,cropW,cropH]=mapCrops[kind];
  const points=officeAgentPixels.map(([x,y])=>[Math.round((x-left)*w/cropW),Math.round((y-top)*h/cropH)]);
  for(const [i,[x,y]] of points.entries())drawAgent(ctx,x,y,i,i===1?1:0);
  alignHits(canvas.parentElement,canvas,points);
}
function updateMapReadout(){
  if(!$('#map-readout-name'))return;
  const hoverView=route==='passagem',i=hoverView?mapState.intent:mapState.selected;
  const title=i===null?(hoverView?'Passa o rato sobre um agente':'Nenhum agente selecionado'):data.cast[i].name;
  const note=i===null?(hoverView?'Ou experimenta com Tab ou Simular passagem.':'Clica num agente para ver o 01 na etiqueta.'):hoverView?`${agentStates[i]} · ${i===mapState.selected?'01 mantém a seleção':'0 Gelo na etiqueta'} · Clicar para abrir o perfil`:`${agentStates[i]} · 01 na etiqueta que já existia`;
  for(const [id,value] of [['kind',hoverView?'SOB O CURSOR':'SELEÇÃO'],['name',title],['state',note]]){const el=$(`#map-readout-${id}`);if(el.textContent!==value)el.textContent=value;}
  $('[data-action="sim-hover"]')?.setAttribute('aria-pressed',String(i===1));
}
function updateProfile(){
  const profile=$('#demo-profile');if(!profile)return;
  const i=mapState.profile;
  profile.hidden=i===null;
  if(i===null)return;
  profile.innerHTML=`<div class="section-title"><strong>Perfil de demonstração · ${data.cast[i].name}</strong>${button('Fechar','close-demo-profile')}</div><p>${agentStates[i]} · Ação de teste. O perfil do cliente não foi alterado.</p>`;
}
function setHoverIntent(id){
  if(id===mapState.intent)return;
  mapState.intent=id;mapState.hoverSince=performance.now();
  $$('[data-stage]').forEach(paintTagStates);
  updateMapReadout();
  dirty=true;
}
function wireMapStages(){
  $$('[data-stage]').forEach(stage=>{
    const track=ev=>{if(ev.pointerType!=='touch'){const hit=ev.target.closest('.map-hit');setHoverIntent(hit?Number(hit.dataset.agent):null);}};
    stage.addEventListener('pointerover',track);
    stage.addEventListener('pointermove',track);
    stage.addEventListener('pointerleave',()=>{const focused=stage.querySelector('.map-hit:focus-visible');setHoverIntent(focused?Number(focused.dataset.agent):null);});
    stage.addEventListener('focusin',ev=>{const hit=ev.target.closest('.map-hit');if(hit)setHoverIntent(Number(hit.dataset.agent));});
    stage.addEventListener('focusout',ev=>{if(!stage.contains(ev.relatedTarget))setHoverIntent(null);});
  });
}
function syncMapControls() {
  if(!$('#map-time'))return;
  const t=Math.round(mapState.elapsed);
  $('#map-time').value=String(t);$('#map-ms').textContent=`${t} ms`;
  $('#map-play').textContent=mapState.playing?'Pausar':'Reproduzir';
  for(const [id,value] of [['agent',mapState.agent],['dir',mapState.dir],['pose',mapState.pose],['terrain',mapState.terrain]])$(`#map-${id}`).value=value;
  $('[data-action="clear-selection"]').disabled=mapState.selected===null;
  $('#map-phase').textContent=spritePhase()>=2?`Caminhada · fase ${spritePhase()-1} / 8`:'Pose de repouso';
  updateMapReadout();
}
function redraw() {
  $$('canvas[data-scene]').forEach(drawScene);
  if(isBench())syncMapControls();
}
const views = {selecao:renderMapDemo,passagem:renderMapDemo,tostoes:renderCoins};
function renderRoute({focus=false}={}) {
  const key=location.hash.slice(1);
  if(key==='conteudo')return;
  setHoverIntent(null);
  route=byRoute[key]?key:'inicio';
  const item=byRoute[route];
  document.title=route==='inicio'?'BitBuddies · Selo 01':`BitBuddies · ${item.title}`;
  if(!item)main.innerHTML=renderHome();
  else {
    const prev=entries[item.no-2],next=entries[item.no];
    main.innerHTML=`<nav class="crumb" aria-label="Localização"><a href="#inicio">← Índice</a><span aria-hidden="true">/</span><span>${item.category}</span><span>${pad(item.no)} / ${pad(entries.length)}</span></nav><header class="sample-head"><p class="eyebrow ${item.status==='Aprovado'?'accepted':''}"><span class="marker">■</span> ${item.status}</p><h1>${item.title}</h1><p class="lede">${item.copy}</p></header>${views[route]()}<nav class="route-foot" aria-label="Outras previews"><a href="#${prev?.[0]||'inicio'}">← ${prev?.[1]||'Índice'}</a><a href="#${next?.[0]||'inicio'}">${next?.[1]||'Índice'} →</a></nav>`;
    switch(route){
      case 'tostoes':renderWallet();break;
      case 'selecao':case 'passagem':
        mapState.playing=false;mapState.profile=null;
        wireMapStages();
        break;
    }
  }
  dirty=true;
  if(focus){window.scrollTo(0,0);main.focus({preventScroll:true});}
}

function selectMapAgent(id){mapState.selected=id;mapState.agent=id;mapState.elapsed=0;mapState.playing=false;$$('[data-stage]').forEach(paintTagStates);updateMapReadout();}
const actions = {
  'inspect-agent':id=>{selectMapAgent(id);if(route==='passagem'){mapState.profile=id;setHoverIntent(id);updateProfile();}},
  'close-demo-profile':()=>{mapState.profile=null;updateProfile();},
  'clear-selection':()=>{mapState.selected=null;mapState.profile=null;updateProfile();},
  'sim-hover':id=>setHoverIntent(mapState.intent===id?null:id),
  'walk-map':()=>{if(mapState.selected===null)mapState.selected=mapState.agent;mapState.pose='walk';mapState.elapsed=0;mapState.playing=true;mapState.last=0;},
  'play-map':()=>{mapState.playing=!mapState.playing;if(mapState.elapsed>=data.legacyPeriod)mapState.elapsed=0;mapState.last=0;},
  'prev-map':()=>{mapState.playing=false;mapState.elapsed=samples.findLast(t=>t<Math.round(mapState.elapsed))??0;},
  'next-map':()=>{mapState.playing=false;mapState.elapsed=samples.find(t=>t>Math.round(mapState.elapsed))??data.legacyPeriod;},
  'reset-map':()=>{selectMapAgent(0);mapState.pose='stand';mapState.dir=3;mapState.terrain='office';mapState.profile=null;setHoverIntent(null);updateProfile();},
  'coin-size':id=>{wallet.size=id;renderWallet();},
  'gain-coins':()=>{wallet.balance+=50;wallet.earned=true;renderWallet();},
  'reset-coins':()=>{wallet.balance=2450;wallet.earned=false;renderWallet();},
};
main.addEventListener('click',ev=>{const el=ev.target.closest('button[data-action]');if(!el)return;actions[el.dataset.action]?.(Number(el.dataset.id),el);dirty=true;});
main.addEventListener('input',ev=>{
  const el=ev.target;
  if(el.id==='map-time'){mapState.elapsed=Number(el.value);mapState.playing=false;dirty=true;}
});
main.addEventListener('change',ev=>{
  const el=ev.target;
  const key=el.id.match(/^map-(agent|dir|pose|terrain)$/)?.[1];
  if(!key)return;
  if(key==='agent')selectMapAgent(Number(el.value));
  else mapState[key]=key==='dir'?Number(el.value):el.value;
  dirty=true;
});
main.addEventListener('keydown',ev=>{if(ev.key==='Escape'&&isBench()&&mapState.profile!==null)actions['close-demo-profile']();});
addEventListener('resize',()=>{dirty=true;});
document.querySelectorAll('.top [data-theme]').forEach(button=>button.addEventListener('click',()=>{
  root.dataset.theme=button.dataset.theme;
  document.querySelectorAll('.top [data-theme]').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));
  dirty=true;
}));
addEventListener('hashchange',()=>renderRoute({focus:true}));

function tick(now) {
  if(mapState.playing&&(route==='selecao'||route==='passagem')){
    if(mapState.last)mapState.elapsed=Math.min(data.legacyPeriod,mapState.elapsed+Math.min(80,now-mapState.last));
    mapState.last=now;
    if(mapState.elapsed>=data.legacyPeriod)mapState.playing=false;
    dirty=true;
  }
  if(isBench()&&mapState.intent!==null&&now-mapState.hoverSince<130)dirty=true;
  if(dirty){dirty=false;redraw();}
  requestAnimationFrame(tick);
}
renderRoute(); requestAnimationFrame(tick);
