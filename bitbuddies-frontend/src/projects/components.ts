import { ICONS, pixelIcon, type IconKey } from '../ui/icons';
import profile from '../../../identity/icones/office-profile.json';
import codex from '../../../identity/icones/motores/codex.svg';
import claude from '../../../identity/icones/motores/claude.svg';
import antigravity from '../../../identity/icones/motores/antigravity.png';
import type { AgentInfo, Provider } from '../../../shared/types';
import { relativeTime } from '../ui/format';
import { L } from './labels';
import { scenery } from './art';
import { safeGitHubUrl, type Project } from './model';

export const engines: Record<Provider, string> = { codex: 'Codex', claude: 'Claude Code', antigravity: 'Antigravity' };
export const engine = (n: Provider) =>
  `<img class="engine" src="${{ codex, claude, antigravity }[n]}" alt="">${engines[n]}`;
export const sprite = (agent: AgentInfo) =>
  `<span aria-label="${esc(agent.name)}" title="${esc(agent.name)}" role="img" class="person" style="--offset:${-Math.abs(agent.seed % 3) * 136}px"></span>`;
export const esc = (v: unknown) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[x]!,
  );
const paths = {
  grid: 'M2 2H10V10H2Z M14 2H22V10H14Z M2 14H10V22H2Z M14 14H22V22H14Z',
  list: 'M3 5H5M3 12H5M3 19H5M9 5H21M9 12H21M9 19H21',
  tree: 'M4 3H10V9H4Z M7 9V19H13 M7 12H13 M14 9H21V15H14Z M14 17H21V22H14Z',
  folder: 'M2 6V4H9L12 7H22V20H2Z',
  star: 'M12 2L15.1 8.5 22 9.5 17 14.4 18.2 21.5 12 18.2 5.8 21.5 7 14.4 2 9.5 8.9 8.5Z',
  plus: 'M12 4V20M4 12H20',
  more: 'M4 12H4.4M11.8 12H12.2M19.6 12H20',
  right: 'M9 5L16 12 9 19',
  back: 'M20 12H4M11 5L4 12 11 19',
  dashboard: 'M3 3H10V14H3Z M14 3H21V9H14Z M3 18H10V21H3Z M14 13H21V21H14Z',
  filter: 'M3 6H8M12 6H21M3 18H12M16 18H21M8 4H12V8H8Z M12 16H16V20H12Z',
  chat: 'M3 4H21V17H10L5 21V17H3Z M7 9H17M7 13H13',
  good: 'M22 12A10 10 0 1 1 2 12A10 10 0 1 1 22 12 M7 12L11 16 17 9',
  bad: 'M22 12A10 10 0 1 1 2 12A10 10 0 1 1 22 12 M8 8L16 16M8 16L16 8',
  sun: 'M17 12A5 5 0 1 1 7 12A5 5 0 1 1 17 12 M12 1V3M12 21V23M1 12H3M21 12H23M4 4L5 5M19 19L20 20M4 20L5 19M19 5L20 4',
  moon: 'M20 16A10 10 0 0 1 8 3A10 10 0 1 0 20 16Z',
  branch: 'M6 4V16M6 17A2 2 0 1 1 6 21A2 2 0 1 1 6 17 M18 3A2 2 0 1 1 18 7A2 2 0 1 1 18 3 M18 7Q18 14 12 14T6 17',
  github:
    'M12 .7a11.5 11.5 0 0 0-3.63 22.42c.58.1.79-.25.79-.55v-2.15c-3.21.7-3.89-1.36-3.89-1.36-.52-1.33-1.28-1.68-1.28-1.68-1.05-.72.08-.71.08-.71 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.71 1.25 3.37.95.1-.74.4-1.25.73-1.54-2.56-.29-5.26-1.28-5.26-5.7 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.47.11-3.06 0 0 .97-.31 3.17 1.18a10.94 10.94 0 0 1 5.78 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.77.11 3.06.74.81 1.19 1.84 1.19 3.1 0 4.43-2.7 5.4-5.27 5.69.42.36.78 1.06.78 2.14v3.18c0 .31.21.66.8.55A11.5 11.5 0 0 0 12 .7Z',
};

export function I(n: keyof typeof paths | IconKey | 'profile', size = 16, fill = false) {
  if (n === 'profile')
    return pixelIcon(
      profile.frames[0],
      document.documentElement.dataset.theme === 'dia' ? profile.colorsDay : profile.colorsNight,
    );
  if (n in ICONS) return ICONS[n as IconKey];
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="${fill || n === 'github' ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="${n === 'github' ? 0 : n === 'more' ? 3.5 : 1.85}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[n as keyof typeof paths]}"/></svg>`;
}
export const button = (act: string, txt: string, cls = '', label = '') =>
  `<button type="button" class="${cls}" data-a="${esc(act)}" ${label ? 'title="' + esc(label) + '" aria-label="' + esc(label) + '"' : ''}>${txt}</button>`;
export const icon = (a: string, n: Parameters<typeof I>[0], label: string, cls = 'bare') =>
  button(a, I(n, 18), cls, label);
export const art = (p: Pick<Project, 'art'>, cls = 'art') => `<img class="${cls}" alt="" src="${scenery(p.art)}">`;
export const star = (p: Project) =>
  button('star:' + p.id, I('star', 17, p.fav), 'star ' + (p.fav ? 'fav' : ''), p.fav ? L.removeFav : L.addFav);
export const more = (p: Project) => icon('edit:' + p.id, 'more', L.edit + ' · ' + p.name, 'bare more');
export const dot = (p: Project) =>
  `<i class="dot" style="background:${/^#[a-f0-9]{6}$/i.test(p.color) ? p.color : '#77cbe9'}"></i>`;
export const time = (p: Project) => (p.updated ? `<time>${relativeTime(p.updated, Date.now())}</time>` : '');
export const panel = (t: string, body: string) => '<div class="panel"><h2>' + esc(t) + '</h2>' + body + '</div>';
export const empty = (msg = L.noRecords) => '<p class="pad">' + esc(msg) + '</p>';
export const title = (name: string, count: number | '', extra = '') =>
  `<div class="title"><h1 class="cut">${esc(name)}</h1>${count !== '' ? '<span class="count">' + count + '</span>' : ''}<div class="end"></div>${extra}</div>`;
export const opts = (entries: ReadonlyArray<readonly [number | string, string]>, val: string | number) =>
  entries
    .map(([v, t]) => `<option value="${esc(v)}" ${String(val) === String(v) ? 'selected' : ''}>${esc(t)}</option>`)
    .join('');
export const link = (url: string, text: string, cls = 'row') => {
  const href = safeGitHubUrl(url);
  return href
    ? `<a class="${cls}" target="_blank" rel="noopener noreferrer" href="${esc(href)}">${esc(text)} ${I('external')}</a>`
    : esc(text);
};
export function status(ci?: string | null) {
  const ok = ci === 'success',
    error = ['failure', 'timed_out', 'action_required', 'startup_failure'].includes(ci || '');
  if (!ok && !error && !['pending', 'queued', 'waiting', 'in_progress', 'requested'].includes(ci || '')) return '';
  const name = ok ? L.ok : error ? L.error : L.running;
  return `<span class="status ${ok ? 'green' : error ? 'red' : 'gold'}" title="${esc(name)}">${I(ok ? 'good' : error ? 'bad' : 'hourglass')}<span class="label">${name}</span></span>`;
}
