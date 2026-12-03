'use strict';

let providerSprites;
function mountProposal(art) { providerSprites = art; }

const duration = 1400;
const impactPixels = [[-34,-12],[-28,17],[-17,-25],[-7,20],[9,-27],[19,19],[29,-14],[40,4]];
const studies = [
  { id: 'pulse', name: 'Pulso de gelo', note: 'Barra contínua, com uma centelha breve no fim.', delay: 82, span: 435, stagger: 98 },
  { id: 'circuit', name: 'Circuito 01', note: 'Os blocos acendem em série. Um impacto marca o ponto de chegada.', delay: 122, span: 555, stagger: 76 },
  { id: 'tape', name: 'Fita métrica', note: 'A escala fica visível e um ponteiro marca a leitura.', delay: 105, span: 540, stagger: 78 },
];
const accounts = {
  claude: { name: 'Claude Code', plan: 'Anthropic · plano Pro', readings: [28, 54] },
  codex: { name: 'Codex', plan: 'OpenAI · plano Plus', readings: [38, 67] },
  antigravity: { name: 'Antigravity', plan: 'Gemini · plano Google AI Pro', readings: [42, 71] },
};
const windows = [{ label: 'Sessão de 5 h', reset: 'Reinicia às 20:29' }, { label: 'Semana', reset: 'Reinicia quarta às 15:29' }];
const mark = (id, header = false) => id === 'antigravity'
  ? '<img src="antigravity-mark-pixel.png" width="24" height="24" alt="">'
  : `<canvas width="24" height="24" aria-hidden="true" data-mark="${id}"${header ? ' data-hero="true"' : ''}></canvas>`;
const $ = id => document.getElementById(id);
const root = document.documentElement;
const limit = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const ease = p => 1 - (1 - p) ** 3;
const state = [];
let time = 0, clock = 0, raf = 0, active = true;

function setup() {
  for (const [i, design] of studies.entries()) {
    const node = document.createElement('article');
    node.className = 'study';
    node.dataset.style = design.id;
    if (design.id==='circuit') node.id='circuito-01';
    node.innerHTML = `
      <header class="study-heading"><div class="study-top"><div class="index">PROPOSTA / 0${i + 1}</div>${design.id==='circuit'?'<div class="circuit-controls"><button class="slow-demo" aria-label="Ver Circuito 01 em câmara lenta">▶ Rever a ½×</button><button class="spot-demo">Ver impacto</button></div>':''}</div><h2>${design.name}</h2><p>${design.note}</p></header>
      <div class="stage">
        <div class="dock" role="group" aria-label="Quotas por serviço">
          ${Object.entries(accounts).map(([id,a]) => `<button class="trigger" data-account="${id}" aria-label="${a.name}" aria-expanded="false" aria-controls="quota-${design.id}" title="${a.name}">${mark(id)}</button>`).join('')}
          <div class="tool" aria-hidden="true">···</div>
        </div>
        <section class="quota" id="quota-${design.id}" aria-labelledby="title-${design.id}">
          <div class="quota-head"><div class="panel-icon" aria-hidden="true"></div><div><h3 id="title-${design.id}"></h3><p class="account"></p></div><button class="dismiss" aria-label="Fechar cartão">×</button></div>
          <div class="reads">${windows.map(({label})=>`<div class="reading"><div class="read-head"><span>${label}</span><span class="metric" aria-hidden="true"><span class="count">0%</span><small>usado</small></span></div><div class="read-track"><div class="fill" aria-hidden="true"></div><canvas class="fx" width="12" height="12" aria-hidden="true"></canvas></div><div class="reset"></div></div>`).join('')}</div>
          <details class="details"><summary>Detalhes da leitura</summary><dl><dt>Conta</dt><dd class="detail-account"></dd><dt>Origem</dt><dd>Demonstração local</dd><dt>Atualização</dt><dd>Leitura de exemplo</dd></dl></details>
        </section>
      </div>`;
    $('studies').append(node);
    const panel = node.querySelector('.quota');
    const result = {
      design, node, panel, provider: 'antigravity', portrait: panel.querySelector('.panel-icon'),
      title: panel.querySelector('h3'), account: panel.querySelector('.account'), detail: panel.querySelector('.detail-account'),
      triggers: [...node.querySelectorAll('.trigger')], rows: [...panel.querySelectorAll('.reading')].map((row,idx)=>({
        row, track: row.querySelector('.read-track'), fill: row.querySelector('.fill'), count: row.querySelector('.count'),
        fx: row.querySelector('.fx'), reset: row.querySelector('.reset'), spec: windows[idx], target: null,
      })),
    };
    result.triggers.forEach(trigger => trigger.addEventListener('click', () => {
      if (!panel.hidden && trigger.dataset.account === result.provider) return close(result);
      setProvider(result, trigger.dataset.account);
      restart();
    }));
    panel.querySelector('.dismiss').addEventListener('click', () => close(result, true));
    node.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !panel.hidden) { e.preventDefault(); close(result, true); }
    });
    result.triggers.forEach(trigger => paintProvider(trigger.querySelector('canvas'),0));
    if (design.id==='circuit') {
      result.rows.forEach(row => {
        const cells = document.createElement('div');
        cells.className='circuit-cells';
        cells.setAttribute('aria-hidden','true');
        cells.innerHTML='<i><span></span></i>'.repeat(10);
        row.track.prepend(cells);
        row.cells=[...cells.querySelectorAll('span')];
        row.hit=document.createElement('span');
        row.hit.className='terminal-hit';
        row.hit.setAttribute('aria-hidden','true');
        row.hit.innerHTML='<i></i>'.repeat(impactPixels.length);
        row.impactPixels=[...row.hit.children];
        row.bits=document.createElement('span');
        row.bits.className='terminal-bits';
        row.bits.setAttribute('aria-hidden','true');
        row.bits.innerHTML='<b>0</b><i>→</i><b>1</b>';
        row.fx.remove();
        row.track.append(row.hit,row.bits);
      });
      const prepareCircuit=() => {
        if (['zero','none'].includes($('scenario').value)) {
          $('scenario').value='mixed';
          state.forEach(updateReadings);
        }
        setOpen(result,true);
      };
      node.querySelector('.slow-demo').addEventListener('click', () => {
        prepareCircuit();
        $('speed').value='0.5';
        restart();
      });
      node.querySelector('.spot-demo').addEventListener('click', () => {
        prepareCircuit();
        render(design.delay+design.span+design.stagger+58);
        stop();
      });
    }
    state.push(result);
    setProvider(result,'antigravity');
  }
  $('replay').addEventListener('click', () => { state.forEach(s => setOpen(s,true)); restart(); });
  $('play').addEventListener('click', () => { if (active) stop(); else if (time >= duration) restart(); else start(); });
  $('seek').addEventListener('input', e => { stop(); render(Number(e.target.value)); });
  $('scenario').addEventListener('change', () => { state.forEach(updateReadings); restart(); });
  document.querySelectorAll('.themes button').forEach(button => button.addEventListener('click', () => {
    root.dataset.theme = button.dataset.theme;
    document.querySelectorAll('.themes button').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));
  }));
  restart();
}

function paint(canvas, sprite, phase) {
  if (!canvas || !sprite) return;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0,0,canvas.width,canvas.height);
  sprite.frames[phase].forEach((row,y)=>[...row].forEach((key,x)=>{
    if (key !== '.') { ctx.fillStyle = sprite.palette[key]; ctx.fillRect(x,y,1,1); }
  }));
}
function paintProvider(canvas, phase) { if (canvas) paint(canvas, providerSprites?.[canvas.dataset.mark], phase); }
function setOpen(s, open) {
  s.panel.hidden = !open;
  s.triggers.forEach(b => b.setAttribute('aria-expanded',String(open && b.dataset.account===s.provider)));
}
function close(s, focus = false) {
  setOpen(s,false);
  if (focus) s.triggers.find(b => b.dataset.account===s.provider).focus();
}
function setProvider(s, provider) {
  s.provider = provider;
  s.title.textContent = accounts[provider].name;
  s.account.textContent = accounts[provider].plan;
  s.detail.textContent = accounts[provider].name;
  s.portrait.innerHTML = mark(provider,true);
  s.panel.querySelector('details').open = false;
  updateReadings(s);
  setOpen(s,true);
}
function updateReadings(s) {
  const preset = $('scenario').value;
  const values = preset==='none' ? [null,null] : preset==='zero' ? [0,0] : preset==='high' ? [98,100] : accounts[s.provider].readings;
  for (const [i,row] of s.rows.entries()) {
    const value = values[i];
    row.target = value;
    row.row.dataset.missing = String(value===null);
    row.track.setAttribute('role',value===null?'img':'meter');
    row.track.setAttribute('aria-label',`${row.spec.label} · ${value===null?'sem dados':'quota usada'}`);
    for (const [key,val] of Object.entries({'aria-valuenow':value,'aria-valuemin':value===null?null:0,'aria-valuemax':value===null?null:100,'aria-valuetext':value===null?null:`${value}% usado`})) {
      if (val===null) row.track.removeAttribute(key); else row.track.setAttribute(key,val);
    }
    row.reset.textContent = value===null?'Sem leitura desta janela':row.spec.reset;
  }
}

function renderCircuit(row, amount, elapsed, span) {
  const age=elapsed-span;
  const hit=Boolean(row.target)&&age>=0&&age<620;
  const rebound=age<0||!row.target?1:age<75?1-0.38*(1-age/75):age<137?1+0.29*Math.sin(Math.PI*(age-75)/62):1;
  for (const [i,cell] of row.cells.entries()) {
    const threshold=i*10;
    const fraction=limit((amount-threshold)/10);
    // Invert the bar's quadratic ease to time each flash to the arrival of the fill.
    const arrives=span*(1-Math.sqrt(1-limit(threshold/(row.target||1))));
    const fillAge=elapsed-arrives;
    const returnAge=age-Math.max(0,(row.target??0)-threshold-10)*3.2;
    const echo=hit&&returnAge>=0?limit(1-returnAge/130):0;
    const flash=fraction>0&&fillAge>=0?Math.max(limit(1-fillAge/146),echo):0;
    cell.style.transform=`scale(${fraction},${rebound})`;
    cell.style.setProperty('--flash',String(flash));
  }
  row.hit.hidden=!hit;
  row.bits.hidden=!hit;
  if (!hit) return;
  const endpoint=`${row.target}%`;
  row.hit.style.left=endpoint;
  row.bits.style.setProperty('--impact-at',endpoint);
  row.hit.style.setProperty('--ring-scale',String(0.4+1.35*ease(limit(age/205))));
  row.hit.style.setProperty('--ring-opacity',String(1-limit(age/215)));
  row.hit.style.setProperty('--pin-opacity',String(1-limit((age-170)/280)));
  const outward=ease(limit(age/225));
  for (const [i,pixel] of row.impactPixels.entries()) {
    const [x,y]=impactPixels[i];
    pixel.style.opacity=String(1-limit((age-100)/190));
    pixel.style.transform=`translate(${Math.round(x*outward)}px,${Math.round(y*outward)}px)`;
  }
  row.bits.style.opacity=String(1-limit((age-470)/150));
  row.bits.style.setProperty('--impact-lift',`${Math.round(11*ease(limit(age/124)))}px`);
}

function render(next) {
  time=limit(next,0,duration);
  $('seek').value=String(Math.round(time));
  $('time').value=`${Math.round(time)} ms`;
  for (const s of state) {
    if (s.panel.hidden) continue;
    const {id,delay,span,stagger}=s.design;
    const entrance=ease(limit(time/(id==='circuit'?210:174)));
    s.panel.style.opacity=String(0.64+0.36*entrance);
    s.panel.style.transform=`translateY(${(1-entrance)*-5}px) scale(${0.985+.015*entrance})`;
    const phase=time<110?0:time<205?1:time<330?2:time<450?3:time<550?4:5;
    paintProvider(s.panel.querySelector('[data-hero]'),phase);
    for (const [i,row] of s.rows.entries()) {
      const elapsed=time-delay-i*stagger;
      const progress=limit(elapsed/span);
      const amount=(row.target ?? 0)*(id==='circuit'?progress*(2-progress):ease(progress));
      row.count.textContent=row.target===null?'—':`${Math.round(amount)}%`;
      row.fill.style.transform=`scaleX(${amount/100})`;
      if (row.cells) { renderCircuit(row,amount,elapsed,span); continue; }
      row.fx.style.left=`${limit(amount,3,97)}%`;
      if (!row.target || time<delay+i*stagger) { row.fx.style.opacity='0'; continue; }
      const age=time-(delay+i*stagger+span);
      const tape=id==='tape';
      const onset=tape?-span:-45;
      const fxPhase=tape && age<0 ? Math.min(2,Math.floor(progress*3)) : age<0 ? 0 : age<50?1:age<111?2:3;
      const opacity=age<onset?0:tape?1:limit(1-Math.max(0,age-70)/138);
      row.fx.style.opacity=String(opacity);
      paint(row.fx,window.quotaFxArt?.[id],fxPhase);
    }
  }
}
function tick(now) {
  if (!active) return;
  const step = clock ? now-clock : 0;
  clock=now;
  render(time+step*Number($('speed').value));
  if (time>=duration) stop(); else raf=requestAnimationFrame(tick);
}
function start() {
  cancelAnimationFrame(raf);
  clock=0; active=true;
  $('play').textContent='Pausar'; $('play').setAttribute('aria-pressed','true');
  raf=requestAnimationFrame(tick);
}
function stop() {
  cancelAnimationFrame(raf); active=false; clock=0;
  $('play').textContent=time>=duration?'Reproduzir':'Retomar'; $('play').setAttribute('aria-pressed','false');
}
function restart() { render(0); start(); }
document.addEventListener('DOMContentLoaded',setup,{once:true});
