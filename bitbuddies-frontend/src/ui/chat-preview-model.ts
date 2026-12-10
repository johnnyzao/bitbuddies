import type { PreviewInfo, PreviewState } from '../../../shared/types';

/** Which conversation the chat center shows, as far as previews are concerned. */
export interface PreviewScope {
  sessionId: string;
  /** Folder of the project, for previews registered without a session. */
  folder?: string;
}

const folderKey = (path: string): string => path.replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase();

/** The previews of a conversation: its own, or those of its project when no session claimed them. */
export function previewsFor(previews: readonly PreviewInfo[], scope: PreviewScope | undefined): PreviewInfo[] {
  if (!scope) return [];
  const folder = scope.folder && folderKey(scope.folder);
  return previews.filter(preview => preview.session ? preview.session === scope.sessionId
    : !!folder && !!preview.project && folderKey(preview.project) === folder);
}

/** What the panel and the card show: a reload in progress counts only while the server answers. */
export type PreviewFace = PreviewState | 'updating';
export const previewFace = (preview: PreviewInfo, reloading: boolean): PreviewFace =>
  preview.state === 'ready' && reloading ? 'updating' : preview.state;

export interface PageReport {
  route: string;
  back: boolean;
  forward: boolean;
  annotation?: boolean;
}

/** Reads what the previewed page says about itself. The page is the agent's code: nothing in it is trusted. */
export function readPageReport(data: unknown): PageReport | undefined {
  if (typeof data !== 'object' || data === null) return;
  const { bitbuddiesPreview: route, back, forward, annotation } = data as Record<string, unknown>;
  if (typeof route !== 'string' || !route.startsWith('/') || route.startsWith('//') || route.length > 2000) return;
  return { route, back: back === true, forward: forward === true, ...(annotation === true && { annotation: true }) };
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
