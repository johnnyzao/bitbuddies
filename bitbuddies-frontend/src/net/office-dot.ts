export type DotRequest = {
  requestId: string;
  dot: string;
  sessionId: string | null;
  status: string;
  createdAt: number;
};

export type OfficeDotView = {
  name: string;
  linkedAt: number;
  requests: readonly DotRequest[];
  appearance?: DotAppearance;
};

export function readOfficeDot(value: unknown): OfficeDotView | null {
  if (!value || typeof value !== 'object') return null;
  const { linked, dot, linkedAt, requests, appearance } = value as Record<string, unknown>;
  if (linked !== true || typeof dot !== 'string' || !dot.trim() || dot.length > 80 ||
      typeof linkedAt !== 'number' || !Number.isFinite(linkedAt) || !Array.isArray(requests)) return null;
  return {
    name: dot,
    linkedAt,
    appearance: readDotAppearance(appearance),
    requests: requests.flatMap((request: unknown): DotRequest[] => {
      if (!request || typeof request !== 'object') return [];
      const { requestId, sessionId, status, createdAt, dot: from } = request as Record<string, unknown>;
      return typeof requestId === 'string' && /^dot_[a-f0-9]{24}$/.test(requestId) &&
        (sessionId === null || typeof sessionId === 'string') && typeof status === 'string' &&
        typeof createdAt === 'number' && Number.isFinite(createdAt) && from === dot && createdAt >= linkedAt
        ? [{ requestId, sessionId, status, createdAt, dot }] : [];
    }),
  };
}

/** Reuse the local office endpoint without exposing it through the public connector. */
export function watchOfficeDot(accept: (dot: OfficeDotView | null) => void, signal: AbortSignal): void {
  let timer: ReturnType<typeof setTimeout>;
  signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
  async function poll() {
    if (signal.aborted) return;
    try {
      const response = await fetch('/api/dot', {
        cache: 'no-store', credentials: 'same-origin',
        signal: AbortSignal.any([signal, AbortSignal.timeout(4500)]),
      });
      if (response.ok && !signal.aborted) accept(readOfficeDot(await response.json()));
      else if (!signal.aborted && (response.status === 401 || response.status === 403)) accept(null);
    } catch { /* A temporary outage does not unlink the resident. */ }
    if (!signal.aborted) timer = setTimeout(poll, 2400);
  }
  void poll();
}
import { readDotAvatarPixels } from '../art/dot-avatar-pixels';
import { parseAppearanceParts, partsKey, type AppearanceParts } from '../../../shared/appearance';

export type DotBody = { look: 'm' | 'f'; parts: AppearanceParts };
export type DotAppearance = { kind: 'salazar' | 'neutral' } | { kind: 'custom'; body: DotBody } |
  { kind: 'imported'; pixels: string; body?: DotBody };

export function dotBody(style?: DotAppearance): DotBody | undefined {
  return style?.kind === 'imported' || style?.kind === 'custom' ? style.body : undefined;
}

export function dotStyleKey(style?: DotAppearance): string {
  const body = dotBody(style);
  return [style?.kind ?? 'salazar', body?.look, partsKey(body?.parts), style?.kind === 'imported' ? style.pixels : ''].join('|');
}

export function readDotAppearance(value: unknown): DotAppearance | undefined {
  if (!value || typeof value !== 'object') return;
  const { kind, pixels, body: rawBody } = value as Record<string, unknown>;
  if (kind === 'neutral' || kind === 'salazar') return { kind };
  let body: DotBody | undefined;
  if (rawBody && typeof rawBody === 'object') {
    const { look, parts } = rawBody as Record<string, unknown>;
    const parsed = parseAppearanceParts(parts);
    if (parsed && (look === 'm' || look === 'f')) body = { look, parts: parsed };
  }
  if (kind === 'custom' && body) return { kind, body };
  if (kind === 'imported' && typeof pixels === 'string' && readDotAvatarPixels(pixels) && (!rawBody || body)) return { kind, pixels, body };
}
