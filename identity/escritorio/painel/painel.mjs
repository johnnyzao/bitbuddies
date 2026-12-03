import { accounts, agents, projects, states, groupProjects } from './demo.mjs';
import { robots, sprite, createSpriteAtlas, drawRobot } from '../../assets/agents/concept/sprites-escritorio/robots.js';

const $ = id => document.getElementById(id);
const esc = text => String(text ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]);
const glyph = id => `<canvas class="glyph" data-icone="${id}" width="16" height="16" aria-hidden="true"></canvas>`;
const mark = id => `<span class="account-mark ${id}" aria-hidden="true">${accounts.find(a => a.id === id).mark}</span>`;
const portrait = a => `<img class="portrait" src="retratos/${a.art}.png" width="48" height="48" alt="">`;
const nameOf = id => accounts.find(a => a.id === id).name;
const stateNames = { done:'Done', doing:'Ongoing', todo:'Unstarted' };
const formats = {
  doca:'The team of each project accompanies the map in a side column.',
  mesa:'An index of projects and a compact list on the right margin of the map.',
  quadro:'The projects share a bench under the map, with the tasks in sight.',
};
const modes = { projects:['Projects','escritorio'], agents:['Agents','agentes'], activity:['Activity','atividade'], terminal:['Terminal','terminal'] };
const params = new URLSearchParams(location.search);
const state = { variant: Object.hasOwn(formats, params.get('vista')) ? params.get('vista') : 'doca', mode:'projects', scenario:'busy', hidden:new Set(), folded:new Set(), members:[], groups:[], selection:null, focus:null, query:'', drag:null };
const storageKey = 'bitbuddies-escritorio-painel-v1';
let prefs;
try { prefs = JSON.parse(localStorage.getItem(storageKey)) || {}; } catch { prefs = {}; }
prefs.names ??= {}; prefs.order ??= []; prefs.agents ??= {};
const save = () => { try { localStorage.setItem(storageKey, JSON.stringify(prefs)); } catch {} };
const atlas = createSpriteAtlas();
let returnFocus = null;

function ordered(items, ids, key = a => a.id) {
  const rank = item => { const i = ids.indexOf(key(item)); return i === -1 ? ids.length : i; };
  return [...items].sort((a,b) => rank(a) - rank(b));
}

function paint(root = document) {
  root.querySelectorAll('canvas[data-icone]').forEach(c => window.drawSampleIcon(c, getComputedStyle(c).color, 1));
}

function bar(tasks) {
  const completed = 100 * tasks.done / (tasks.total || 1);
  const doing = 100 * tasks.doing / (tasks.total || 1);
  return `<span class="bar" aria-hidden="true"><span style="width:${completed}%"></span><i data-in-progress="${tasks.doing}" style="width:${doing}%"></i></span>`;
}

function progressMarkup(group) {
  const { tasks, project } = group;
  return `<button type="button" class="room__progress" data-tasks="${project.id}" aria-label="View tasks for ${esc(project.name)}: ${tasks.done} of ${tasks.total} completed, ${tasks.doing} in progress">
    <span class="progress-label"><strong>${tasks.done}/${tasks.total} tasks</strong><span>${tasks.doing} in progress</span></span>${bar(tasks)}
    <progress class="sr-only" value="${tasks.done}" max="${tasks.total || 1}" aria-label="Tasks completed"></progress></button>`;
}

function row(a) {
  const s = states[a.state];
  return `<button type="button" data-open-agent="${a.id}" class="agent" data-state="${a.state}" aria-label="${esc(a.name)}, ${esc(a.role)}, ${s.name}, ${esc(a.title)}">
    <span class="portrait-frame" data-art="${a.art}">${portrait(a)}</span>
    <span class="agent-text"><span class="agent-name"><strong>${esc(a.name)}</strong>${mark(a.account)}<span class="agent__role">${esc(a.role)}</span></span>
    <span class="agent-task" title="${esc(a.title)}">${esc(a.title)}</span>
    <span class="agent__activity" title="${esc(a.activity)}">${glyph(a.icon)}<span>${esc(a.activity)}</span></span></span>
    <span class="status ${a.state}" title="${s.name}" aria-label="${s.name}"><i></i><span>${s.name}</span></span></button>`;
}

function projectMarkup(g) {
  const { project:p, members, nodes } = g;
  const present = members.filter(a => a.state !== 'offline').length;
  const projectAccounts = accounts.filter(account => members.some(a => a.account === account.id));
  const isFolded = state.folded.has(p.id) && !state.query;
  return `<article class="room" data-room="${p.id}" data-project="${p.id}"><header class="room-head" draggable="true" data-drag-room="${p.id}">
    <button type="button" class="project-main" data-open-room="${p.id}" aria-label="Project ${esc(p.name)}"><span class="project-icon">${glyph(p.icon)}</span><span><strong>${esc(p.name)}</strong><small>${esc(p.path)}</small></span></button>
    <span class="room-accounts" aria-label="Project accounts: ${projectAccounts.map(a=>a.name).join(', ')}">${projectAccounts.map(a=>`<span title="${a.name}">${mark(a.id)}</span>`).join('')}</span>
    <span class="room__count" title="${present} present">${present}</span>
    <button class="fold" data-fold="${p.id}" aria-expanded="${!isFolded}" aria-label="${isFolded ? 'Expand' : 'Collapse'} team for ${esc(p.name)}">${isFolded ? '＋' : '−'}</button></header>
    ${progressMarkup(g)}
    <ul class="agent-list" ${isFolded ? 'hidden' : ''}>${nodes.map(n => `<li class="node"><div draggable="true" data-drag-agent="${n.agent.id}">${row(n.agent)}</div>
      ${n.children.length ? `<div class="branches"><p><span class="fork-sign">⑂</span>${n.children.length === n.subTotal ? n.subTotal : `${n.children.length} de ${n.subTotal}`} subagents</p><ul>${n.children.map(c => `<li>${row(c)}</li>`).join('')}</ul></div>` : ''}</li>`).join('')}</ul></article>`;
}

function indexMarkup(g) {
  return `<button type="button" class="index-item" data-tasks="${g.project.id}" aria-label="Tasks for ${esc(g.project.name)}, ${g.tasks.done} of ${g.tasks.total} completed, ${g.tasks.doing} in progress"><span class="index-symbol">${glyph(g.project.icon)}</span><strong>${esc(g.project.name)}</strong><span class="index-value">${g.tasks.done}/${g.tasks.total}</span>${bar(g.tasks)}</button>`;
}

function refreshData() {
  state.members = state.scenario === 'empty' ? [] : state.scenario === 'single' ? agents.filter(a => a.account === 'codex') : agents;
  const projectList = state.scenario === 'empty' ? [] : ordered(projects.map(p => ({...p, name:prefs.names[p.id] || p.name})), prefs.order);
  state.groups = groupProjects(projectList, state.members, state.query, state.hidden);
  for (const g of state.groups) g.nodes = ordered(g.nodes, prefs.agents[g.project.id] || [], n => n.agent.id);
  state.visible = state.groups.flatMap(g => g.nodes.flatMap(n => [n.agent,...n.children]));
}

function empty(message) {
  return `<div class="empty">${glyph('escritorio')}<b>${message}</b>${state.query || state.hidden.size ? '<button data-reset>Clear filters</button>' : ''}</div>`;
}

function render() {
  refreshData();
  const list = $('list');
  const activeAccounts = document.activeElement?.closest('#accounts button')?.dataset.account;
  $('accounts').hidden = state.scenario === 'single';
  $('accounts').innerHTML = accounts.map(a => `<button data-account="${a.id}" aria-pressed="${!state.hidden.has(a.id)}">${mark(a.id)}${a.name}</button>`).join('');
  if (activeAccounts) $('accounts').querySelector(`[data-account="${activeAccounts}"]`)?.focus();
  $('panel-title').textContent = modes[state.mode][0];
  $('head-icon').innerHTML = glyph(modes[state.mode][1]);
  $('panel-count').textContent = state.mode === 'projects' ? state.groups.length : state.mode === 'terminal' ? state.visible.filter(a => a.state === 'shell').length : state.visible.length;
  document.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === state.mode)));
  list.dataset.mode = state.mode;
  if (!state.groups.length) list.innerHTML = empty(state.members.length ? 'No results' : 'No open sessions');
  else if (state.mode === 'projects') list.innerHTML = state.groups.map(projectMarkup).join('');
  else if (state.mode === 'agents') list.innerHTML = `<div class="plain-list">${state.visible.map(row).join('')}</div>`;
  else if (state.mode === 'activity') list.innerHTML = `<ol class="events">${state.visible.map(a => `<li><button data-open-agent="${a.id}">${glyph(a.icon)}<span><strong>${esc(a.name)}</strong> ${esc(a.activity)}<small>${esc(a.room)} · ${nameOf(a.account)}</small></span></button></li>`).join('')}</ol>`;
  else {
    const shells = state.visible.filter(a => a.state === 'shell');
    list.innerHTML = shells.length ? shells.map(a => `<section class="command-block"><h3>${glyph('terminal')} ${esc(a.name)}</h3><p>${esc(a.activity)}</p><button data-terminal="${a.id}">Open terminal</button></section>`).join('') : empty('No commands in progress');
  }
  const hits = state.groups.reduce((total,g) => total + g.nodes.reduce((n,v) => n + v.hits,0),0);
  const present = state.members.filter(a => a.state !== 'offline').length;
  $('panel-foot').innerHTML = state.query || state.hidden.size ? `<span>${hits} ${hits === 1 ? 'result' : 'results'}</span>` : `<span><i class="online"></i>${present} present</span><span>${state.members.filter(a => a.state === 'waiting').length} waiting</span>`;
  $('map-index').innerHTML = state.groups.map(indexMarkup).join('');
  paint();
  mapPins();
}

function mapPins() {
  const visible = state.visible.filter(a => a.x && !state.hidden.has(a.account));
  $('pins').innerHTML = visible.map(a => `<button class="pin" style="--x:${a.x}%;--y:${a.y}%" data-pin="${a.id}" title="${esc(a.name)} · ${esc(a.room)}" aria-label="Localizar ${esc(a.name)} no mapa" aria-pressed="${state.focus === a.id}"><canvas width="${sprite.width}" height="${sprite.height}"></canvas><span>${esc(a.name)}</span></button>`).join('');
  for (const b of $('pins').children) {
    const a = visible.find(v => v.id === b.dataset.pin);
    drawRobot(b.querySelector('canvas').getContext('2d'), atlas, robots.findIndex(r => r.id === a.art), 'sul', 'idle', 0, sprite.footX, sprite.footY);
  }
  const a = visible.find(a => a.id === state.focus);
  if (!a) state.focus = null;
  $('map-focus').hidden = !a;
  $('map-focus').textContent = a ? `${a.name} · ${a.room}` : '';
  panMap(a);
}

function panMap(a) {
  const art = $('map-inner');
  const view = art.parentElement;
  const restY = state.variant === 'quadro' && view.clientWidth > 760 ? 39 : 50;
  for (const [axis,extent,coord] of [['x','width',a?.x ?? 50],['y','height',a?.y ?? restY]]) {
    const size = art.getBoundingClientRect()[extent];
    const spare = Math.max(0,(size - view.getBoundingClientRect()[extent]) / 2);
    const offset = Math.max(-spare, Math.min(spare, size * (.5 - coord / 100)));
    art.style.setProperty('--pan-' + axis, Math.round(offset) + 'px');
  }
  const viewport = view.getBoundingClientRect();
  for (const pin of $('pins').children) {
    const rect = pin.getBoundingClientRect();
    pin.tabIndex = rect.left >= viewport.left && rect.right <= viewport.right && rect.top >= viewport.top && rect.bottom <= viewport.bottom ? 0 : -1;
  }
}
new ResizeObserver(() => panMap(state.members.find(a => a.id === state.focus))).observe($('map-inner').parentElement);

function setVariant(id, push = true) {
  state.variant = id;
  $('workspace').dataset.variant = id;
  $('variant-desc').textContent = formats[id];
  document.querySelectorAll('[data-variant]').forEach(b => { if (b.tagName === 'BUTTON') b.setAttribute('aria-pressed',String(b.dataset.variant === id)); });
  if (push) setParam('vista',id);
}
function setParam(key,value) {
  const u = new URL(location.href); u.searchParams.set(key,value); history.replaceState(null,'',u);
}
function setTheme(theme, push = true) {
  document.documentElement.dataset.theme = theme;
  $('brand').src = $('brand').src.split('#')[0] + '#' + theme;
  document.querySelectorAll('[data-theme-choice]').forEach(b => b.setAttribute('aria-pressed',String(b.dataset.themeChoice === theme)));
  if (push) setParam('tema',theme);
  paint();
}

function reorderButtons(ids,id) {
  const i = ids.indexOf(id);
  if (i < 0 || ids.length < 2) return '';
  return `<div class="order"><button data-move="-1" ${i === 0 ? 'disabled' : ''}>↑ Subir</button><button data-move="1" ${i === ids.length - 1 ? 'disabled' : ''}>↓ Descer</button></div>`;
}

function detail(type,id,initial=true) {
  const g = state.groups.find(g => g.project.id === id);
  const a = state.members.find(a => a.id === id);
  if (initial && !state.selection) returnFocus = document.activeElement;
  state.selection = {type,id};
  const group = g || state.groups.find(g => g.project.id === a?.project);
  const label = g ? 'Project' : type === 'terminal' ? 'demo\'s terminal' : a.parent ? 'Subagent' : 'Main agent';
  const title = g ? g.project.name : a.name;
  let body;
  if (g) {
    const tasks = g.members.flatMap(m => m.tasks.map(t => ({...t,owner:m.name})));
    body = `<div class="detail-summary"><span>${esc(g.project.path)}</span>${progressMarkup(g)}</div>
      <h4>Project tasks</h4><ul class="tasks">${tasks.map(t => `<li data-task-state="${t.state}"><i></i><div><strong>${esc(t.name)}</strong><small>${esc(t.owner)} · ${stateNames[t.state]}</small></div></li>`).join('')}</ul>
      <h4>Organisation</h4>${reorderButtons(state.groups.map(g=>g.project.id),id)}
      <form id="rename"><label>New project name<input name="name" value="${esc(g.project.name)}" maxlength="60" required></label><button>Rename</button></form>`;
  } else if (type === 'terminal') {
    body = `<h4>Last session log</h4><pre>$ ${a.state === 'shell' ? 'bitbuddies check routes' : 'status bitbuddies'}\n${esc(a.activity)}</pre><p>Simulated log for ${esc(a.name)}.</p>`;
  } else {
    const parent = agents.find(p => p.id === a.parent);
    body = `<div class="detail-id"><span class="portrait-frame" data-art="${a.art}">${portrait(a)}</span><div><strong>${esc(a.role)}</strong><small>${mark(a.account)} ${nameOf(a.account)} · ${esc(a.room)}</small></div></div>
      <h4>${esc(a.title)}</h4><p class="detail-state">${glyph(states[a.state].icon)} ${states[a.state].name}</p><p>${esc(a.activity)}</p>
      ${parent ? `<p>Called by <strong>${parent.name}</strong></p>` : ''}
      ${a.state === 'waiting' ? '<p class="waiting-note"><strong>Waiting for a response</strong><br>Latina is waiting for permission to test the connection.</p>' : ''}
      ${a.state !== 'offline' ? `<button data-terminal="${id}">View terminal for ${esc(a.name)}</button>` : ''}
      ${reorderButtons(group?.nodes.map(n=>n.agent.id) || [],id)}`;
    state.focus = a.x ? id : null; mapPins();
  }
  const panel = $('detail');
  panel.hidden = false;
  for (const el of [$('list'), $('panel-foot'), document.querySelector('.panel-head')]) el.inert = true;
  panel.innerHTML = `<header><div><small>${label}</small><h3>${esc(title)}</h3></div><button data-close aria-label="Back to list">×</button></header><div class="detail-content">${body}</div>`;
  paint(panel);
  if (initial) panel.querySelector('[data-close]').focus({preventScroll:true});
}

function close(focus=true) {
  if (!state.selection) return;
  state.selection = null;
  $('detail').hidden = true;
  for (const el of [$('list'), $('panel-foot'), document.querySelector('.panel-head')]) el.inert = false;
  if (focus) (returnFocus?.isConnected ? returnFocus : $('search')).focus({preventScroll:true});
}
function switchMode(mode) {
  close(false); state.mode = mode; render(); $('list').scrollTop = 0;
}
function move(key, project, id, target, after) {
  const g = state.groups.find(g => g.project.id === project);
  const ids = key === 'room' ? state.groups.map(g => g.project.id) : g?.nodes.map(n => n.agent.id) || [];
  if (!ids.includes(id) || !ids.includes(target) || id === target) return;
  const next = ids.filter(v => v !== id); next.splice(next.indexOf(target)+Number(after),0,id);
  const saved = key === 'room' ? prefs.order : prefs.agents[project] || [];
  const updated = [...next,...saved.filter(n => !next.includes(n))];
  if (key === 'room') prefs.order = updated; else prefs.agents[project] = updated;
  save(); render();
}

document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const d = b.dataset;
  if (d.variant) { close(false); switchMode('projects'); setVariant(d.variant); }
  else if (d.themeChoice) setTheme(d.themeChoice);
  else if (d.mode) switchMode(d.mode);
  else if (d.account) { if (!state.hidden.delete(d.account)) state.hidden.add(d.account); render(); }
  else if (d.reset !== undefined) { state.query = $('search').value = ''; state.hidden.clear(); render(); $('search').focus(); }
  else if (d.fold) { if (!state.folded.delete(d.fold)) state.folded.add(d.fold); render(); $('list').querySelector(`[data-fold="${d.fold}"]`)?.focus({preventScroll:true}); }
  else if (d.tasks || d.openRoom) detail('room',d.tasks || d.openRoom);
  else if (d.openAgent || d.pin) detail('agent',d.openAgent || d.pin);
  else if (d.terminal) detail('terminal',d.terminal);
  else if (d.close !== undefined) close();
  else if (d.move) {
    const {type,id} = state.selection;
    const p = state.members.find(a=>a.id === id)?.project;
    const ids = type === 'room' ? state.groups.map(g=>g.project.id) : state.groups.find(g=>g.project.id===p).nodes.map(n=>n.agent.id);
    const direction = Number(d.move);
    move(type,p,id,ids[ids.indexOf(id)+direction],direction > 0);
    detail(type,id,false); ($('detail').querySelector(`[data-move="${direction}"]:enabled`) || $('detail').querySelector('[data-move]:enabled'))?.focus();
  } else if (b.id === 'center') { close(false); state.focus = null; mapPins(); }
});

document.addEventListener('submit',e => {
  if (e.target.id !== 'rename') return;
  e.preventDefault(); const name = new FormData(e.target).get('name').trim();
  if (!name) return;
  prefs.names[state.selection.id] = name; save(); close(false); render(); $('search').focus();
});
$('search').addEventListener('input', e => { state.query = e.target.value; render(); });
$('scenario').addEventListener('change',e => { close(false); state.scenario = e.target.value; state.hidden.clear(); state.folded.clear(); state.query = $('search').value = ''; render(); });
document.addEventListener('keydown',e => {
  if (e.key === 'Escape') { if (state.selection) close(); else if (document.activeElement === $('search')) { state.query = $('search').value = ''; render(); } }
  if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.target.closest('input,select,textarea')) { e.preventDefault(); close(false); $('search').focus(); }
});
$('list').addEventListener('dragstart',e => {
  const n = e.target.closest('[draggable]'); if (!n) return;
  state.drag = { key:n.dataset.dragRoom ? 'room' : 'agent', id:n.dataset.dragRoom || n.dataset.dragAgent, project:n.closest('[data-project]').dataset.project };
  e.dataTransfer.setData('text/plain',state.drag.id); e.dataTransfer.effectAllowed = 'move';
});
function hit(e) {
  const d = state.drag; if (!d) return null;
  const target = e.target.closest(d.key === 'room' ? '[data-drag-room]' : '[data-drag-agent]');
  if (!target || d.key === 'agent' && target.closest('[data-project]').dataset.project !== d.project) return null;
  const id = target.dataset.dragRoom || target.dataset.dragAgent;
  if (id === d.id) return null;
  const rect = target.getBoundingClientRect(); return { id, after:e.clientY > rect.top + rect.height/2, target };
}
$('list').addEventListener('dragover', e => { const h = hit(e); document.querySelector('[data-drop]')?.removeAttribute('data-drop'); if (h) { e.preventDefault(); h.target.dataset.drop = h.after ? 'after' : 'before'; } });
$('list').addEventListener('drop', e => { const h = hit(e); if (h) { e.preventDefault(); const d = state.drag; move(d.key,d.project,d.id,h.id,h.after); } state.drag = null; });
$('list').addEventListener('dragend', () => { state.drag = null; document.querySelector('[data-drop]')?.removeAttribute('data-drop'); });

document.querySelector('.rail').innerHTML = Object.entries(modes).map(([id,[label,icon]]) => `<button type="button" data-mode="${id}" title="${label}" aria-label="${label}">${glyph(icon)}<span>${label}</span></button>`).join('');
$('center').innerHTML = glyph('centrar');
setVariant(state.variant,false); setTheme(params.get('tema') === 'dia' ? 'dia' : 'noite',false); render();
