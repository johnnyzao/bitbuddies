import type { PreviewInfo, PreviewState } from '../../../shared/types';
import { isLoopbackHostname } from '../net/access';

/** Which conversation the chat center shows, as far as previews are concerned. */
export interface PreviewScope {
  sessionId: string;
  teamId?: string;
  previousLeaderSessions?: readonly string[];
  /** Folder of the project, for previews registered without a session. */
  folder?: string;
  /** Archived conversations can have a project without inheriting its current previews. */
  archiveProject?: string;
}

const folderKey = (path: string): string => path.replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase();

/** The previews of a conversation: its own, or those of its project when no session claimed them. */
export function previewsFor(previews: readonly PreviewInfo[], scope: PreviewScope | undefined): PreviewInfo[] {
  if (!scope) return [];
  const folder = scope.folder && folderKey(scope.folder);
  return previews.filter(preview => preview.session ? preview.session === scope.sessionId || scope.previousLeaderSessions?.includes(preview.session)
    : !!folder && !!preview.project && folderKey(preview.project) === folder);
}

/** What the panel and the card show: a reload in progress counts only while the server answers. */
export type PreviewFace = PreviewState | 'updating' | 'compile-error';
export const previewFace = (preview: PreviewInfo, reloading: boolean, diagnostic?: string): PreviewFace =>
  preview.state !== 'ready' ? preview.state : reloading ? 'updating' : diagnostic ? 'compile-error' : 'ready';

export interface PageReport {
  route: string;
  back: boolean;
  forward: boolean;
  annotation?: boolean;
  diagnostic?: string;
}

/** Reads what the previewed page says about itself. The page is the agent's code: nothing in it is trusted. */
export function readPageReport(data: unknown): PageReport | undefined {
  if (typeof data !== 'object' || data === null) return;
  const { bitbuddiesPreview: route, back, forward, annotation, buildDiagnostic } = data as Record<string, unknown>;
  if (typeof route !== 'string' || !route.startsWith('/') || route.startsWith('//') || route.length > 2000) return;
  const diagnostic = typeof buildDiagnostic === 'string'
    ? buildDiagnostic.slice(0, 360).replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, ' ').trim() : '';
  return { route, back: back === true, forward: forward === true, ...(annotation === true && { annotation: true }),
    ...(diagnostic && { diagnostic }) };
}

/** Pasting a URL only navigates a preview already visible to this conversation. */
export function resolvePreviewUrl(input: string, previews: readonly PreviewInfo[], office: URL): { id: string; route: string } | undefined {
  const value = input.trim();
  if (!value || value.length > 2500 || /[\s\\]/.test(value)) return;
  const absolute = /^[a-z][a-z\d+.-]*:\/\//i.test(value);
  let url: URL;
  try { url = new URL(absolute ? value : `${office.protocol}//${value}`); } catch { return; }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return;
  const route = url.pathname + url.search + url.hash;
  if (route.length > 2000 || route.startsWith('//')) return;
  const explicit = previews.filter(p => p.origin ? p.origin === url.origin :
    url.port === String(p.port) && url.protocol === office.protocol && url.hostname === office.hostname);
  const target = (!absolute || url.protocol === 'http:') && isLoopbackHostname(url.hostname)
    ? previews.filter(p => p.target !== undefined && String(p.target) === url.port) : [];
  const candidates = new Set([...explicit, ...target]);
  if (candidates.size !== 1) return;
  const [preview] = candidates;
  return { id: preview.id, route };
}

/** The route as the office accepts it in a link: printable ASCII, without the fragment the server never sees. */
export function linkPath(route: string): string {
  try {
    const url = new URL(route, 'http://preview.invalid');
    return url.host === 'preview.invalid' ? url.pathname + url.search : '/';
  } catch {
    return '/';
  }
}

/** The address the person recognises: their own localhost on the office machine, the office port elsewhere. */
export const previewAddress = (preview: Pick<PreviewInfo, 'port' | 'target'>, host: boolean, hostname: string): string =>
  host && preview.target !== undefined ? `localhost:${preview.target}` : `${hostname}:${preview.port}`;
