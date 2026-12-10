import type { PreviewInfo } from '../../../shared/types';
import { isLoopbackHostname } from './access';

/** Each opening needs a fresh address: it works once and for this preview only. */
export async function previewLink(id: string, path: string, request: typeof fetch = fetch): Promise<string> {
  const response = await request(`/api/previews/${encodeURIComponent(id)}/link`, {
    method: 'POST', credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(10_000),
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path }),
  });
  if (!response.ok) throw new Error(String(response.status));
  return (await response.json() as { url: string }).url;
}

/** The link names a dev server on the office machine, not a port on the office proxy. */
export async function registeredPreviewLink(url: URL, request: typeof fetch = fetch): Promise<string | undefined> {
  const port = Number(url.port);
  if (!['http:', 'https:'].includes(url.protocol) || !isLoopbackHostname(url.hostname) ||
      port < 1024 || url.username || url.password) return;
  const path = url.pathname + url.search;
  if (path.startsWith('//') || path.length > 2000) return;
  const response = await request('/api/previews', {
    credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(String(response.status));
  const { previews } = await response.json() as { previews: PreviewInfo[] };
  const preview = previews.find(item => item.target === port);
  if (preview) return await previewLink(preview.id, path, request) + url.hash;
}

/** Reserve the tab during the click, before the one-use address exists. */
export async function openPreviewTab(address: () => Promise<string | undefined>): Promise<boolean> {
  const tab = open('about:blank', '_blank');
  if (!tab) throw new Error('preview tab blocked');
  try {
    tab.opener = null;
    const url = await address();
    if (!url) {
      tab.close();
      return false;
    }
    tab.location.replace(url);
    return true;
  } catch (reason) {
    tab.close();
    throw reason;
  }
}
