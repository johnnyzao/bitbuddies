import { getLocale } from '../../../shared/i18n';
import type { Provider, PreviewInfo, AgentInfo } from '../../../shared/types';
import { access, loadAccess, ownerAccess, onAccessChange } from '../net/access';
import { OfficeStore } from '../net/store';
import { connectOffice } from '../net/office-connection';
import { openPreviewTab, previewLink } from '../net/preview-client';
import { statusLabel } from '../ui/model';
import { normalizeSearch } from '../ui/format';
import { chatWindowUrl, openIntelligenceChat, openNamedTab, OFFICE_WINDOW_NAME, CHAT_WINDOW_NAME } from '../ui/chat-window-link';
import { L } from './labels';
import { reviewTask, receiptKey } from './handoff';
import {
  buildProjects,
  assignAgents,
  descendants,
  tasksFor,
  palette,
  type Folders,
  type Group,
  type Preferences,
  type Project,
  type Catalog,
  type Task,
  type Detail,
} from './model';
import {
  I,
  esc,
  engine,
  sprite,
  button,
  icon,
  star,
  more,
  art,
  dot,
  time,
  panel,
  empty,
  title,
  opts,
  link,
  status,
} from './components';
import '../../../identity/icones/controlos.css';
import './hub.css';

const $ = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const views: Record<string, string> = { dash: L.dash, all: L.all, fav: L.fav, recent: L.recent };
const stages = [L.todo, L.doing, L.done];
const tabs = [
  L.summary,
  L.tasks,
  L.agents,
  L.code,
  'Pull requests',
  'CI/CD',
  L.releases,
  L.previews,
  L.docs,
  L.settings,
];
const storageKey = 'bitbuddies:project-hub:v1';
function preferences(): Preferences {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey) || 'null') as Preferences | null;
    if (data?.groups && data.projects && data.tasks && data.stages && data.open) return data;
  } catch {
    /* A fresh in-memory library remains available. */
  }
  return {
    theme: 'noite',
    mode: 'grid',
    open: [0],
    groups: [L.products, L.games, L.tools, L.web, L.lab, L.archive, L.other].map((name, id) => ({
      id,
      name,
      parent: -1,
    })),
    projects: {},
    tasks: {},
    stages: {},
  };
}
let prefs = preferences();
let store: OfficeStore;
let folders: Folders = { root: '', projects: [], ready: false };
let catalog: Catalog = { status: 'loading', repos: [] };
let projects: Project[] = [],
  previews: PreviewInfo[] = [];
let view = 'all',
  project: Project | undefined,
  tab = 0,
  query = '',
  sort = 'recent',
  filter = '',
  top = 0;
let loading = true,
  folderError = false,
  drag: { project?: number; task?: number } | undefined,
  toastTimer = 0;
const details = new Map<string, Detail>();
const pending = new Set<string>();

const group = (id: number) => prefs.groups.find((g) => g.id === id)!;
const heading = () => views[view] || group(+view.slice(1))?.name || L.all;
const members = (id: number) => projects.filter((p) => p.group === id);
const total = (id: number) => projects.filter((p) => descendants(prefs.groups, id).includes(p.group)).length;
const detailOf = (p: Project) => (p.repo ? details.get(p.repo.fullName) : undefined);
const tasks = syncTasks;
const active = (p: Project) => p.agents.filter((a) => ['working', 'waiting', 'shell'].includes(a.status));
const num = (n: number) => '<span class="num">' + n + '</span>';
const updated = (a: Project, b: Project) => b.updated - a.updated || a.name.localeCompare(b.name);
const label = (p: Project) => p.repo?.language || (p.repo ? 'GitHub' : p.folder ? L.local : L.unlinked);
const description = (p: Project) => p.desc || p.repo?.fullName || p.folder || L.unlinked;
const githubStatus = () =>
  ({ ok: L.connected, partial: L.partial, loading: L.loading, unavailable: L.missing, unauthorized: L.missing })[
    catalog.status
  ];

function toast(message: string) {
  clearTimeout(toastTimer);
  $('#toast').textContent = message;
  $('#toast').className = 'show';
  toastTimer = window.setTimeout(() => ($('#toast').className = ''), 3200);
}
function save() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(prefs));
  } catch {
    toast(L.storage);
  }
}
function rebuild() {
  const key = project?.key;
  projects = buildProjects(catalog, folders, prefs);
  if (store.snapshot) assignAgents(projects, store.snapshot);
  project = projects.find((p) => p.key === key);
}
async function request<T>(url: string): Promise<T> {
  const response = await fetch(url, {
    cache: 'no-store',
    credentials: 'same-origin',
    signal: AbortSignal.timeout(35000),
  });
  if (response.status === 401) {
    location.replace('/');
    throw Error('unauthorized');
  }
  if (!response.ok) throw Error(String(response.status));
  return response.json();
}
async function load() {
  loading = true;
  const [workspace, listing, sites] = await Promise.allSettled([
    request<Folders>('/api/bitbuddies/codex/overview').then((workspace) => {
      if (!projects.length && workspace.root && workspace.projects?.length) {
        folders = workspace;
        rebuild();
        render();
      }
      return workspace;
    }),
    request<Catalog>('/api/project-hub'),
    request<{ previews: PreviewInfo[] }>('/api/previews'),
  ]);
  folderError = workspace.status === 'rejected';
  if (workspace.status === 'fulfilled' && workspace.value.root && Array.isArray(workspace.value.projects))
    folders = workspace.value;
  catalog = listing.status === 'fulfilled' ? listing.value : { status: 'unavailable', repos: [] };
  previews = sites.status === 'fulfilled' ? sites.value.previews : [];
  loading = false;
  details.clear();
  rebuild();
  render();
  if (project) void fetchDetail(project);
}
async function fetchDetail(p: Project) {
  const repo = p.repo?.fullName;
  if (!repo || details.has(repo) || pending.has(repo)) return;
  pending.add(repo);
  try {
    const result = await request<Detail>('/api/project-hub/' + repo.split('/').map(encodeURIComponent).join('/'));
    details.set(repo, result);
  } catch {
    details.set(repo, { status: 'unavailable', issues: [], pulls: [], runs: [], files: [], releases: [] });
  } finally {
    pending.delete(repo);
  }
  if (project?.repo?.fullName === repo && !drag) render();
}
function sidebar() {
  const node = (g: Group): string => {
    const id = g.id,
      open = prefs.open.includes(id),
      children = prefs.groups.filter((h) => h.parent === id),
      size = total(id);
    return `<section><div data-drop="${id}" class="group ${view === 'g' + id && !project ? 'active' : ''}">${button('expand:' + id, '<span class="' + (open ? 'rotate' : '') + '">' + I('right', 13) + '</span>', 'toggle', (open ? L.collapse : L.expand) + ' ' + g.name)}${button('view:g' + id, `<span style="color:${palette[id % 6]}">${I('folder', 17, true)}</span><span class="cut">${esc(g.name)}</span>${num(size)}`, 'grow')}</div>
 ${
   open
     ? '<div class="children">' +
       children.map(node).join('') +
       members(id)
         .sort(updated)
         .map(
           (p) =>
             `<div draggable="true" data-p="${p.id}">${button('project:' + p.id, dot(p) + '<span class="cut">' + esc(p.name) + '</span>', 'child ' + (project === p ? 'selected' : ''))}</div>`,
         )
         .join('') +
       (!size && !children.length ? '<small>' + L.noRecords + '</small>' : '') +
       '</div>'
     : ''
 }</section>`;
  };
  $('aside').innerHTML =
    (
      [
        ['dash', 'dashboard'],
        ['all', 'grid'],
        ['fav', 'star'],
        ['recent', 'clock'],
      ] as const
    )
      .map(([v, n]) =>
        button(
          'view:' + v,
          I(n, 17) + views[v] + (v === 'fav' ? num(projects.filter((p) => p.fav).length) : ''),
          'item ' + (v === view && !project ? 'active' : ''),
        ),
      )
      .join('') +
    '<div class="rule"></div><div class="spread eyebrow">' +
    L.groups +
    icon('group', 'plus', L.createGroup) +
    '</div>' +
    prefs.groups
      .filter((g) => g.parent === -1)
      .map(node)
      .join('') +
    '<div class="github">' +
    button(
      'about',
      I('github', 23) +
        '<div class="grow"><strong>GitHub</strong><small>' +
        githubStatus() +
        '</small></div>' +
        I('settings'),
    ) +
    '</div>';
}
function header() {
  const dark = prefs.theme === 'noite';
  document.documentElement.dataset.theme = prefs.theme;
  $('header').innerHTML =
    icon('menu', 'sidebar', L.menu, 'bare mobile') +
    button(
      'view:all',
      '<img alt="" src="/assets/brand/bitbuddies/' +
        (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'icon-32' : 'animated') +
        '.png"><span>BitBuddies</span>',
      'brand',
      'BitBuddies',
    ) +
    '<div class="nav">' +
    (
      [
        ['office', 'office', L.office],
        ['view:all', 'folder', L.projects],
        ['chats', 'chat', L.chats],
        ['intelligence', 'newAgent', L.intelligence],
      ] as const
    )
      .map(([v, n, t]) => button(v, I(n, 18) + '<span>' + t + '</span>', v === 'view:all' ? 'on' : '', t))
      .join('') +
    '</div><div class="end"></div>' +
    button(
      'about',
      'GitHub · ' + githubStatus(),
      'demo ' + (catalog.status === 'ok' ? 'ready' : ''),
      'GitHub · ' + githubStatus(),
    ) +
    icon('refresh', 'reload', L.refresh) +
    icon('theme', dark ? 'sun' : 'moon', dark ? L.day : L.night) +
    button('about', I('profile'), 'profile', L.settings);
}
function matches() {
  const allowed = view.startsWith('g') ? descendants(prefs.groups, +view.slice(1)) : null;
  const needle = normalizeSearch(query);
  const rows = projects
    .filter(
      (p) =>
        (view !== 'fav' || p.fav) &&
        (!allowed || allowed.includes(p.group)) &&
        (!filter ||
          (filter === 'private' && p.repo?.private) ||
          (filter === 'public' && p.repo?.private === false) ||
          (filter === 'error' && p.repo?.ci === 'failure') ||
          (filter === 'active' && active(p).length) ||
          (filter === 'local' && p.folder)) &&
        normalizeSearch(
          [p.name, p.desc, p.repo?.fullName, p.folder, p.tags, label(p), group(p.group)?.name].join(' '),
        ).includes(needle),
    )
    .sort(updated);
  const result = view === 'recent' ? rows.filter((p) => p.updated).slice(0, 12) : rows;
  return result.sort((a, b) =>
    sort === 'name' ? a.name.localeCompare(b.name) : sort === 'fav' ? Number(b.fav) - Number(a.fav) : updated(a, b),
  );
}
function card(p: Project) {
  return `<article tabindex="0" role="link" aria-label="${esc(L.open + ' ' + p.name)}" data-a="project:${p.id}" data-p="${p.id}" draggable="true" class="card">${art(p)}${star(p)}
<div class="info"><div class="row"><h2 class="cut" title="${esc(p.repo?.fullName || p.name)}">${esc(p.name)}</h2>${p.repo?.private ? '<span class="muted" title="' + L.private + '">' + I('lock') + '</span>' : ''}<span class="end"></span>${more(p)}</div><p title="${esc(description(p))}">${esc(description(p))}</p></div>
<div class="foot"><span class="cut">${dot(p)}${esc(label(p))}</span>${status(p.repo?.ci)}<span class="end people">${active(p).slice(0, 2).map(sprite).join('')}</span>${time(p)}</div></article>`;
}
const list = (ps: Project[]) =>
  ps.length
    ? '<div class="list">' +
      ps
        .map(
          (p) =>
            `<div tabindex="0" role="link" draggable="true" data-p="${p.id}" data-a="project:${p.id}" class="line click">${art(p, 'mini')}<div class="grow"><h3 class="cut">${esc(p.name)}</h3><p class="cut">${esc(group(p.group)?.name)} · ${esc(p.repo?.fullName || label(p))}</p></div>${status(p.repo?.ci)}${time(p)}${star(p)}${more(p)}</div>`,
        )
        .join('') +
      '</div>'
    : '';
function results() {
  const ps = matches();
  $('.title .count').textContent = String(ps.length);
  function tree(id: number): string {
    return prefs.groups
      .filter((g) => g.parent === id)
      .map((g) => {
        const local = ps.filter((p) => p.group === g.id),
          sub = tree(g.id);
        return !sub && !local.length
          ? ''
          : `<section class="tree"><h3 data-drop="${g.id}">${button('view:g' + g.id, I('folder') + esc(g.name))}</h3>${list(local)}${sub}</section>`;
      })
      .join('');
  }
  $('#results').innerHTML = !ps.length
    ? `<div class="empty"><h2>${loading ? L.loading : L.noResults}</h2>${loading ? '' : button('clear', filter || query ? L.clear : L.all, 'outline')}</div>`
    : prefs.mode === 'list'
      ? list(ps)
      : prefs.mode === 'tree'
        ? tree(-1)
        : '<div class="gallery">' + ps.map(card).join('') + '</div>';
}
function library() {
  $('main').innerHTML =
    title(heading(), 0, button('new', I('plus', 18) + '<span>' + L.newProject + '</span>', 'primary', L.newProject)) +
    `<div class="tool"><div class="field">${I('search')}<input type="search" aria-label="${L.search}" placeholder="${L.search}" value="${esc(query)}"><kbd>/</kbd></div><div class="end wide"></div>
 ${button('filter', I('filter', 17) + '<span>' + L.filter + (filter ? ' (1)' : '') + '</span>', 'outline ' + (filter ? 'selected' : ''), L.filter)}
 <select aria-label="${L.sort}" id="sort">${opts(
   [
     ['recent', L.latest],
     ['name', L.alpha],
     ['fav', L.favFirst],
   ],
   sort,
 )}</select>
 <div class="switch">${(
   [
     ['grid', L.grid],
     ['list', L.list],
     ['tree', L.tree],
   ] as const
 )
   .map(([k, t]) => icon('mode:' + k, k, t, prefs.mode === k ? 'on' : ''))
   .join('')}</div></div>${folderError ? empty(L.noFolderList) : ''}<div id="results"></div>`;
  results();
}

function agentRows(rows: { p: Project; a: AgentInfo }[]) {
  return (
    rows
      .map(
        ({ p, a }) =>
          `<div class="line click" data-a="chat:${p.id}:${p.agents.indexOf(a)}" tabindex="0" role="button">${sprite(a)}<div class="grow"><strong>${esc(a.name)}</strong> · ${esc(p.name)}<p class="cut">${esc(a.title || a.task || a.role)}</p></div><div class="stack"><div class="row">${engine(a.provider || 'claude')}</div><small class="${a.status === 'working' ? 'green' : a.status === 'waiting' ? 'gold' : ''}">${statusLabel(a.status)}</small></div>${I('right')}</div>`,
      )
      .join('') || empty(L.noAgents)
  );
}
function activity(ps: Project[]) {
  return (
    ps
      .map(
        (p) =>
          `<div class="line click" role="link" tabindex="0" data-a="project:${p.id}">${art(p, 'mini')}<div class="grow"><strong>${esc(p.name)}</strong><p class="cut">${esc(p.repo?.fullName || p.folder)}</p></div>${status(p.repo?.ci)}${time(p)}</div>`,
      )
      .join('') || empty()
  );
}
function dashboard() {
  const failed = projects.filter((p) => p.repo?.ci === 'failure');
  const working = projects
    .flatMap((p) => active(p).map((a) => ({ a, p })))
    .sort((a, b) => Number(b.a.status === 'waiting') - Number(a.a.status === 'waiting'));
  const counts: [number, string, string][] = [
    [projects.length, L.projects, 'view:all'],
    [working.length, L.agents, 'active'],
    [projects.filter((p) => p.fav).length, L.fav, 'view:fav'],
    [failed.length, L.error, 'failed'],
  ];
  return (
    title(L.dash, '') +
    '<div class="numbers">' +
    counts.map(([n, t, a]) => button(a, '<b>' + n + '</b>' + t, 'panel')).join('') +
    '</div><div class="columns">' +
    panel(L.activity, activity([...projects].sort(updated).slice(0, 10))) +
    '<div class="stack">' +
    panel(L.agents, agentRows(working)) +
    panel(L.attention, activity(failed)) +
    '</div></div>'
  );
}
const ticket = (t: Task, i: number) =>
  `<div class="ticket" tabindex="0" role="button" draggable="true" data-t="${i}" data-a="task:${i}"><small>${t.issue ? '#' + t.issue.number : 'BitBuddies'}</small><p>${esc(t.title)}</p><div class="row">${t.engine ? engine(t.engine) : ''}${t.stage !== 2 && project?.folder ? button('delegate:' + i, I('newAgent') + L.delegate, 'outline') : ''}${t.agent ? button('linked:' + i, I('chat'), 'bare', L.openChat) : ''}</div></div>`;
function detail(p: Project) {
  const repo = p.repo,
    data = detailOf(p),
    rows = tasks(p);
  const waiting = repo && !data;
  const note = waiting
    ? empty(L.loading)
    : data?.status === 'partial'
      ? empty(L.partial)
      : data && data.status !== 'ok'
        ? empty(L.missing)
        : '';
  const groupName = group(p.group)?.name || '';
  const taskLines = rows
    .map(
      (t, i) =>
        `<div class="line click" role="button" tabindex="0" data-a="task:${i}">${t.issue ? '<small>#' + t.issue.number + '</small>' : ''}<div class="grow">${esc(t.title)}</div><small>${stages[t.stage]}</small>${I('right')}</div>`,
    )
    .join('');
  const agents = agentRows(p.agents.map((a) => ({ a, p })));
  const repoPanel = panel(
    L.repo,
    '<div class="pad stack"><span class="row">' +
      I('folder') +
      esc(groupName) +
      '</span>' +
      (repo
        ? link(repo.url, repo.fullName) +
          '<span class="row">' +
          I('branch') +
          esc(repo.branch) +
          '</span><span class="row">' +
          I(repo.private ? 'lock' : 'github') +
          (repo.private ? L.private : L.public) +
          '</span>'
        : empty(L.noRepo)) +
      '<span class="row">' +
      dot(p) +
      esc(label(p)) +
      '</span>' +
      (p.localPath ? '<small>' + esc(p.localPath) + '</small>' : '') +
      (p.tags ? '<small>' + esc(p.tags) + '</small>' : '') +
      '</div>',
  );
  let content = '';
  if (tab === 0)
    content =
      '<div class="columns"><div class="stack">' +
      panel(L.agents, agents) +
      panel(L.tasks, taskLines || empty()) +
      '</div><div class="stack">' +
      repoPanel +
      (repo ? panel('GitHub Actions', button('tab:5', status(repo.ci) + esc(repo.branch) + I('right'), 'line')) : '') +
      '</div></div>';
  if (tab === 1)
    content =
      '<div class="spread wrap" style="margin-bottom:16px"><h2>' +
      L.taskBoard +
      '</h2>' +
      button('addtask', I('plus') + L.newTask, 'outline') +
      '</div><div class="board">' +
      stages
        .map(
          (s, k) =>
            `<div class="lane" data-lane="${k}"><h3>${s} · ${rows.filter((t) => t.stage === k).length}</h3>${rows.map((t, i) => (t.stage === k ? ticket(t, i) : '')).join('')}</div>`,
        )
        .join('') +
      '</div>' +
      empty(L.localHelp);
  if (tab === 2) content = panel(L.agents, agents) + '<br>' + button('tab:1', L.choose, 'outline');
  if ([3, 4, 5, 6, 8].includes(tab)) {
    const contentRows: string[] = [];
    if (data && repo) {
      if (tab === 3)
        for (const f of data.files)
          contentRows.push(
            '<div class="line">' + I(f.type === 'dir' ? 'folder' : 'copy') + link(f.url, f.name) + '</div>',
          );
      if (tab === 4)
        for (const pr of data.pulls)
          contentRows.push(
            '<div class="line">' + I('branch') + link(pr.url, '#' + pr.number + ' · ' + pr.title) + '</div>',
          );
      if (tab === 5)
        for (const run of data.runs)
          contentRows.push(
            '<div class="line">' +
              link(run.url, run.name) +
              '<span class="end"></span>' +
              (status(run.conclusion || run.status) || esc(run.conclusion || run.status)) +
              '</div>',
          );
      if (tab === 6)
        for (const release of data.releases)
          contentRows.push('<div class="line">' + I('delivery') + link(release.url, release.name) + '</div>');
      if (tab === 8 && data.readme) contentRows.push('<pre class="pad readme">' + esc(data.readme) + '</pre>');
    }
    const path: Record<number, string> = { 3: '', 4: '/pulls', 5: '/actions', 6: '/releases', 8: '#readme' };
    content = panel(
      tabs[tab],
      !repo
        ? empty(L.noRepo)
        : (contentRows.join('') || (waiting ? '' : empty())) +
            '<div class="pad">' +
            link(repo.url + path[tab], L.issueLink) +
            '</div>',
    );
  }
  if (tab === 7) {
    const sites = previews
      .map((site, i) => ({ site, i }))
      .filter(
        ({ site }) =>
          (!!site.project &&
            [p.folder, p.localPath].some((n) => n && n.toLowerCase() === site.project!.toLowerCase())) ||
          p.agents.some((a) => a.sessionId === site.session),
      );
    content = panel(
      L.previews,
      sites
        .map(
          ({ site, i }) =>
            '<div class="line"><strong class="grow">' +
            esc(site.label) +
            '</strong>' +
            (site.state === 'offline' ? L.unavailable : button('preview:' + i, I('external') + L.open, 'outline')) +
            '</div>',
        )
        .join('') || empty(),
    );
  }
  if (tab === 9)
    content =
      '<div class="columns">' +
      panel(
        L.edit,
        '<div class="pad stack"><p>' + L.localOnly + '</p>' + button('edit:' + p.id, L.edit, 'outline') + '</div>',
      ) +
      repoPanel +
      '</div>';
  return (
    '<section class="detail">' +
    button('back', I('back') + esc(heading()), 'back') +
    '<div class="row">' +
    art(p, 'cover') +
    '<div class="grow"><div class="row"><h1 class="cut">' +
    esc(p.name) +
    '</h1>' +
    star(p) +
    '</div><p>' +
    esc(description(p)) +
    '</p></div>' +
    button('choose', I('newAgent') + L.delegate, 'primary') +
    '</div><div class="tabs">' +
    tabs.map((t, i) => button('tab:' + i, t, i === tab ? 'on' : '')).join('') +
    '</div>' +
    note +
    content +
    '</section>'
  );
}
function render() {
  const focus = document.activeElement;
  const target = focus instanceof HTMLElement ? focus.dataset.a : undefined;
  const search = focus instanceof HTMLInputElement && focus.type === 'search' ? focus.selectionStart : null;
  header();
  sidebar();
  if (project) {
    $('main').innerHTML = detail(project);
    const strip = $('.tabs');
    const selected = $('.tabs .on');
    strip.scrollLeft = selected.offsetLeft - strip.offsetLeft - strip.clientWidth / 2;
  } else if (view === 'dash') $('main').innerHTML = dashboard();
  else library();
  if (dialog.open) return;
  if (search !== null && document.querySelector('[type=search]')) {
    const input = $<HTMLInputElement>('[type=search]');
    input.focus({ preventScroll: true });
    input.setSelectionRange(search, search);
  } else if (target)
    document.querySelector<HTMLElement>('[data-a="' + CSS.escape(target) + '"]')?.focus({ preventScroll: true });
}

const dialog = document.createElement('dialog');
function modal(t: string, body: string) {
  dialog.innerHTML =
    '<div class="spread"><h2>' +
    esc(t) +
    '</h2>' +
    icon('close', 'close', L.close) +
    '</div><div class="stack">' +
    body +
    '</div>';
  if (!dialog.open) dialog.showModal();
}
function form(name: string, fields: string, fn: (v: Record<string, string>) => void) {
  modal(
    name,
    '<form class="stack">' +
      fields +
      '<div class="actions">' +
      button('close', L.cancel, 'outline') +
      '<button type="submit" class="primary">' +
      L.save +
      '</button></div></form>',
  );
  const form = $<HTMLFormElement>('dialog form');
  form.onsubmit = (e) => {
    e.preventDefault();
    const values = Object.fromEntries(new FormData(form)) as Record<string, string>;
    if (values.name && !values.name.trim()) return;
    dialog.close();
    fn(values);
    save();
    rebuild();
    render();
    if (project) void fetchDetail(project);
  };
}
const field = (label: string, name: string, val = '', limit = 54, required = false) =>
  `<label class="stack">${label}<input ${required ? 'required pattern=".*\\S.*"' : ''} maxlength="${limit}" name="${name}" value="${esc(val)}"></label>`;
const select = (label: string, name: string, entries: [number | string, string][], val: string | number) =>
  `<label class="stack">${label}<select name="${name}">${opts(entries, val)}</select></label>`;
const groupList = (): [number, string][] => prefs.groups.map((g) => [g.id, g.name]);
function editor(p?: Project) {
  const artIndex = p?.art ?? 5;
  const key = p?.key || 'custom:' + crypto.randomUUID();
  const custom = key.startsWith('custom:'),
    old = prefs.projects[key] || {};
  const local =
    custom || key.startsWith('repo:')
      ? select(
          L.local,
          'folder',
          [['', L.none], ...folders.projects.map((n): [string, string] => [n, n])],
          p?.folder || '',
        )
      : '';
  const binding =
    custom || key.startsWith('folder:')
      ? select(
          L.repo,
          'repo',
          [
            [custom ? '' : 'auto', custom ? L.none : L.auto],
            ...(old.repo && !catalog.repos.some((r) => r.fullName === old.repo)
              ? [[old.repo, old.repo] as [string, string]]
              : []),
            ...(!custom ? [['', L.none] as [string, string]] : []),
            ...catalog.repos.map((r) => [r.fullName, r.fullName] as [string, string]),
          ],
          old.repo ?? (custom ? '' : 'auto'),
        )
      : '';
  form(
    p ? L.edit : L.newProject,
    (p ? '' : '<p>' + L.addHint + '</p>') +
      field(L.name, 'name', p?.name, 72, true) +
      field(L.desc, 'desc', p?.desc, 350) +
      select(L.group, 'group', groupList(), p?.group ?? (view.startsWith('g') ? +view.slice(1) : 0)) +
      local +
      binding +
      field(L.tags, 'tags', p?.tags, 128) +
      '<label class="row">' +
      L.color +
      '<input type="color" name="color" value="' +
      esc(p?.color || palette[0]) +
      '"></label>' +
      '<div>' +
      L.cover +
      '</div><div class="swatches">' +
      Array.from({ length: 12 }, (_, i) =>
        button('art:' + i, art({ art: i }), i === artIndex ? 'on' : '', L.cover + ' ' + (i + 1)),
      ).join('') +
      '</div><input name="art" type="hidden" value="' +
      artIndex +
      '"><small>' +
      L.localOnly +
      '</small>',
    (v) => {
      prefs.projects[key] = {
        ...old,
        name: v.name.trim(),
        desc: v.desc.trim(),
        tags: v.tags.trim(),
        color: v.color,
        art: +v.art,
        group: +v.group,
        folder: v.folder || undefined,
        repo: v.repo === 'auto' ? undefined : v.repo,
        created: old.created || (!p ? Date.now() : undefined),
      };
      if (!p) {
        go('all');
        sort = 'recent';
      }
      toast(L.saved);
    },
  );
}
function changeStage(t: Task, k: number) {
  if (t.issue) prefs.stages[t.key] = k;
  else t.stage = k;
}
function taskDialog(p: Project, t: Task, i: number) {
  form(
    t.issue ? '#' + t.issue.number + ' · ' + p.name : L.editTask,
    (t.issue
      ? '<h3>' +
        esc(t.title) +
        '</h3>' +
        link(t.issue.url, L.issueLink) +
        '<p class="readme">' +
        esc(t.issue.body) +
        '</p>'
      : field(L.title, 'name', t.title, 240, true)) +
      select(
        L.stage,
        'stage',
        stages.map((s, i) => [i, s]),
        t.stage,
      ) +
      button('delegate:' + i, I('newAgent') + L.delegate, 'outline') +
      (t.agent ? button('linked:' + i, L.openChat, 'outline') : '') +
      '<small>' +
      L.localHelp +
      '</small>',
    (v) => {
      if (!t.issue) t.title = v.name.trim();
      changeStage(t, +v.stage);
    },
  );
}
function delegate(p: Project, t: Task, i: number) {
  if (!p.folder) return modal(L.delegate, '<p>' + L.noFolder + '</p>' + button('edit:' + p.id, L.edit, 'outline'));
  const enabled = { codex: folders.ready, claude: access().spawn, antigravity: access().antigravity };
  modal(
    L.delegate,
    '<small>' +
      esc(p.localPath) +
      '</small><h3>' +
      esc(t.title) +
      '</h3>' +
      (['codex', 'claude', 'antigravity'] as const)
        .map((n) =>
          enabled[n]
            ? button('assign:' + i + ':' + n, engine(n) + '<span class="end">' + I('right') + '</span>', 'choice')
            : '<div class="row muted">' + engine(n) + ' · ' + L.unavailable + '</div>',
        )
        .join('') +
      '<small>' +
      L.review +
      '</small>',
  );
}

function go(v: string) {
  project = undefined;
  view = v;
  query = filter = '';
  window.scrollTo(0, 0);
  document.body.classList.remove('menu');
}
function openProject(p: Project, k = 0) {
  if (!project) top = window.scrollY;
  project = p;
  tab = k;
  document.body.classList.remove('menu');
  window.scrollTo(0, 0);
  void fetchDetail(p);
}
function receipt(t: Task) {
  try {
    const raw = localStorage.getItem(receiptKey + ':' + t.key);
    if (!raw) return;
    const data = JSON.parse(raw);
    if (data.taskKey !== t.key || !['codex', 'claude', 'antigravity'].includes(data.engine)) return;
    t.engine = data.engine;
    t.agent = typeof data.agent === 'string' ? data.agent : undefined;
    if (!prefs.stages['sent:' + t.key] || prefs.stages['sent:' + t.key] < data.at) {
      prefs.stages['sent:' + t.key] = data.at;
      prefs.stages[t.key] = 1;
      t.stage = 1;
      save();
    }
  } catch {
    /* No session shortcut in private browsing. */
  }
}
function syncTasks(p: Project) {
  const rows = tasksFor(p, prefs, detailOf(p));
  for (const t of rows) receipt(t);
  return rows;
}
function run(action: string) {
  const [a, b, c] = action.split(':'),
    p = projects[+b],
    item = project && tasks(project)[+b];
  if (a === 'menu') {
    document.body.classList.toggle('menu');
    return;
  }
  if (a === 'close') return dialog.close();
  if (a === 'intelligence') {
    if (!openIntelligenceChat()) toast(L.blocked);
    return;
  }
  if (a === 'office' || a === 'chats') {
    if (!openNamedTab(a === 'office' ? OFFICE_WINDOW_NAME : CHAT_WINDOW_NAME, a === 'office' ? '/' : chatWindowUrl()))
      toast(L.blocked);
    return;
  }
  if (a === 'chat' || a === 'linked') {
    const id = a === 'chat' ? p.agents[+c]?.id : item?.agent;
    if (!id || !store.snapshot?.agents.some((a) => a.id === id)) return toast(L.unavailable);
    if (id && !window.open(chatWindowUrl(id), '_blank')) toast(L.blocked);
    return;
  }
  if (a === 'preview') {
    const site = previews[+b];
    if (site) void openPreviewTab(() => previewLink(site.id, '/')).catch(() => toast(L.failedPreview));
    return;
  }
  if (a === 'refresh') {
    if (!loading) {
      void load();
      toast(L.loading);
    }
    return;
  }
  if (a === 'theme') prefs.theme = prefs.theme === 'noite' ? 'dia' : 'noite';
  if (a === 'view') go(b);
  if (a === 'project' && p) openProject(p, +c || 0);
  if (a === 'back') {
    project = undefined;
    render();
    window.scrollTo(0, top);
    return;
  }
  if (a === 'tab') tab = +b;
  if (a === 'mode' && (b === 'grid' || b === 'list' || b === 'tree')) prefs.mode = b;
  if (a === 'star') (prefs.projects[p.key] ??= {}).fav = p.fav = !p.fav;
  if (a === 'expand') {
    prefs.open = prefs.open.includes(+b) ? prefs.open.filter((x) => x !== +b) : [...prefs.open, +b];
    save();
    sidebar();
    return;
  }
  if (a === 'clear') {
    if (query || filter) query = filter = '';
    else go('all');
  }
  if (a === 'filter')
    return form(
      L.filter,
      select(
        L.projects,
        'filter',
        [
          ['', L.all],
          ['active', L.active],
          ['error', L.error],
          ['private', L.private],
          ['public', L.public],
          ['local', L.local],
        ],
        filter,
      ),
      (v) => (filter = v.filter),
    );
  if (a === 'group')
    return form(
      L.createGroup,
      field(L.name, 'name', '', 36, true) +
        select(L.inside, 'parent', [[-1, L.root], ...groupList()], view.startsWith('g') ? +view.slice(1) : -1),
      (v) => {
        const id = prefs.groups.length;
        prefs.groups.push({ name: v.name.trim(), parent: +v.parent, id });
        if (+v.parent !== -1 && !prefs.open.includes(+v.parent)) prefs.open.push(+v.parent);
        go('g' + id);
        toast(L.saved);
      },
    );
  if (a === 'new' || a === 'edit') return editor(p);
  if (a === 'art') {
    $<HTMLInputElement>('[name=art]').value = b;
    document.querySelectorAll('.swatches button').forEach((el, j) => el.classList.toggle('on', j === +b));
    return;
  }
  if (a === 'failed' || a === 'active') {
    go('all');
    filter = a === 'failed' ? 'error' : 'active';
  }
  if (a === 'addtask' && project) {
    const target = project;
    return form(L.newTask, field(L.title, 'name', '', 240, true), (v) => {
      (prefs.tasks[target.key] ??= []).push({ key: 'task:' + crypto.randomUUID(), title: v.name.trim(), stage: 0 });
      tab = 1;
    });
  }
  if (a === 'choose' && project) {
    if (!project.folder)
      return modal(L.delegate, '<p>' + L.noFolder + '</p>' + button('edit:' + project.id, L.edit, 'outline'));
    return modal(
      L.choose,
      tasks(project)
        .map((t, j) => (t.stage === 0 ? button('delegate:' + j, esc(t.title), 'choice') : ''))
        .join('') + button('addtask', I('plus') + L.newTask, 'outline'),
    );
  }
  if (a === 'task' && project && item) return taskDialog(project, item, +b);
  if (a === 'delegate' && project && item) return delegate(project, item, +b);
  if (a === 'assign' && project?.folder && item) {
    const text = item.issue
      ? [L.issueContext, item.issue.url, item.title, item.issue.body].filter(Boolean).join('\n\n').slice(0, 7900)
      : item.title;
    if (!reviewTask({ project: project.folder, engine: c as Provider, text, taskKey: item.key }))
      return toast(L.blocked);
    dialog.close();
    return;
  }
  if (a === 'about')
    return modal(
      L.center,
      '<p>' +
        L.localOnly +
        '</p><p>' +
        L.githubHelp +
        '</p><div class="row">' +
        I('github') +
        'GitHub · ' +
        githubStatus() +
        ' · ' +
        catalog.repos.length +
        '</div>',
    );
  save();
  render();
}
function dragClear() {
  document.querySelectorAll('.target').forEach((el) => el.classList.remove('target'));
}
function events() {
  document.addEventListener('click', (e) => {
    const target = e.target as Element;
    const el = target.closest<HTMLElement>('[data-a]');
    if (el) run(el.dataset.a!);
    else if (target.id === 'shade') document.body.classList.remove('menu');
    else if (target === dialog) {
      const box = dialog.getBoundingClientRect();
      if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom)
        dialog.close();
    }
  });
  document.addEventListener('input', (e) => {
    if (e.target instanceof HTMLInputElement && e.target.type === 'search') {
      query = e.target.value;
      results();
    }
  });
  document.addEventListener('change', (e) => {
    if (e.target instanceof HTMLSelectElement && e.target.id === 'sort') {
      sort = e.target.value;
      results();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !dialog.open) {
      if (document.body.classList.contains('menu')) document.body.classList.remove('menu');
      else if (project) run('back');
    }
    if (!(e.target instanceof HTMLElement) || e.target.matches('input,select,textarea')) return;
    if (e.key === '/' && !dialog.open && $('[type=search]')) {
      e.preventDefault();
      $('[type=search]').focus();
    }
    if (['Enter', ' '].includes(e.key) && e.target.matches('[tabindex="0"][data-a]')) {
      e.preventDefault();
      e.target.click();
    }
  });
  document.addEventListener('dragstart', (e) => {
    const item = (e.target as Element).closest<HTMLElement>('[data-p],[data-t]');
    if (!item || dialog.open || !e.dataTransfer) return e.preventDefault();
    drag = item.dataset.p != null ? { project: +item.dataset.p } : { task: Number(item.dataset.t) };
    e.dataTransfer.setData('text/plain', JSON.stringify(drag));
    e.dataTransfer.effectAllowed = 'move';
  });
  document.addEventListener('dragover', (e) => {
    if (!drag) return;
    const target = (e.target as Element).closest(drag.project != null ? '[data-drop]' : '[data-lane]');
    dragClear();
    if (target) {
      e.preventDefault();
      target.classList.add('target');
    }
  });
  document.addEventListener('drop', (e) => {
    if (!drag) return;
    const target = (e.target as Element).closest<HTMLElement>(drag.project != null ? '[data-drop]' : '[data-lane]');
    if (!target) return;
    e.preventDefault();
    if (drag.project != null) {
      const p = projects[drag.project];
      (prefs.projects[p.key] ??= {}).group = p.group = Number(target.dataset.drop);
    } else if (project && drag.task !== undefined) {
      const t = tasks(project)[drag.task];
      if (t) changeStage(t, Number(target.dataset.lane));
    }
    drag = undefined;
    dragClear();
    save();
    render();
  });
  document.addEventListener('dragend', () => {
    drag = undefined;
    dragClear();
  });
  window.addEventListener('storage', (e) => {
    if (e.key === storageKey || e.key?.startsWith(receiptKey + ':')) {
      if (dialog.open) return;
      prefs = preferences();
      rebuild();
      render();
    }
  });
}

export function start(entryUrl: string) {
  document.documentElement.dataset.palette = 'bitbuddies';
  document.documentElement.lang = getLocale();
  document.title = L.center + ' · BitBuddies';
  if (!window.name) window.name = 'bitbuddies-projects';
  document.body.innerHTML =
    '<header></header><aside></aside><div id="shade" hidden></div><main></main><div role="status" id="toast"></div>';
  document.body.append(dialog);
  store = new OfficeStore({ mock: false, entryUrl });
  onAccessChange(() => {
    if (!ownerAccess()) location.replace('/');
  });
  events();
  render();
  void load();
  let latest = '';
  store.on('snapshot', (snapshot) => {
    const signature = snapshot.agents.map((a) => [a.id, a.roomId, a.status, a.title]).join('|');
    if (signature === latest || drag || dialog.open || document.activeElement?.matches('input,select')) return;
    latest = signature;
    assignAgents(projects, snapshot);
    if (!loading && !document.hidden) render();
  });
  void connectOffice(store, loadAccess);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !dialog.open) {
      if (store.snapshot) assignAgents(projects, store.snapshot);
      render();
    }
  });
  window.setInterval(() => {
    if (!document.hidden && !loading && !drag && !dialog.open && !project && !query) void load();
  }, 180000);
}
