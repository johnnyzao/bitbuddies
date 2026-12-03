import { tr } from '../../../shared/i18n';
import type { DeliveryAttachment, DeliveryAttachmentKind, DeliveryInfo } from '../../../shared/types';
import { formatDuration } from './format';

export const DELIVERIES_URL = '/api/deliveries';
const seenStorageKey = 'bitbuddies.deliveries.seen';
const attachmentKinds: ReadonlySet<DeliveryAttachmentKind> = new Set(['image', 'pdf', 'video', 'page', 'text', 'file']);
const record = (input: unknown): Record<string, unknown> | undefined =>
  input !== null && typeof input === 'object' && !Array.isArray(input) ? input as Record<string, unknown> : undefined;
const objectId = /^[a-f0-9]{8,64}$/;

export function parseDeliveries(body: unknown): DeliveryInfo[] {
  const received = record(body)?.deliveries;
  if (!Array.isArray(received)) return [];
  const deliveries: DeliveryInfo[] = [];
  for (const raw of received) {
    const data = record(raw);
    if (!data || !Array.isArray(data.attachments) || !Number.isFinite(data.finishedAt)) continue;
    if (!['id', 'headline', 'text'].every(key => typeof data[key] === 'string')) continue;
    const attachments: DeliveryAttachment[] = [];
    for (const rawAttachment of data.attachments) {
      const attachment = record(rawAttachment);
      if (!attachment || typeof attachment.id !== 'string' || !objectId.test(attachment.id)) continue;
      if (typeof attachment.name !== 'string' || !attachmentKinds.has(attachment.kind as DeliveryAttachmentKind)) continue;
      attachments.push(attachment as unknown as DeliveryAttachment);
    }
    deliveries.push({ ...data, attachments } as unknown as DeliveryInfo);
  }
  return deliveries;
}

export function unseenCount(list: readonly DeliveryInfo[], seenAt: number): number {
  let count = 0;
  for (const item of list) if (item.finishedAt > seenAt) count++;
  return count;
}

export function arrivals(list: readonly DeliveryInfo[], known: number): DeliveryInfo[] {
  return known ? list.filter(item => item.finishedAt > known) : [];
}

export function fileUrl({ id }: Pick<DeliveryAttachment, 'id'>): string {
  return '/api/deliveries/file/' + encodeURIComponent(id);
}

export function projectName(path: string | undefined): string {
  return path?.match(/[^\\/]+(?=[\\/]*$)/)?.[0] ?? path ?? '';
}

export function workLine({ tools, edited, startedAt, finishedAt }: Pick<DeliveryInfo, 'tools' | 'edited' | 'startedAt' | 'finishedAt'>): string {
  const steps = tools === 1 ? tr('1 step') : tr('{0} steps', [tools]);
  const files = edited ? edited === 1 ? tr('1 file changed') : tr('{0} files changed', [edited]) : '';
  const duration = finishedAt - startedAt;
  return [steps, files, duration >= 60_000 ? formatDuration(duration) : ''].filter(Boolean).join(' · ');
}

export async function responseError(response: Response, body?: unknown): Promise<string> {
  const raw = record(body === undefined ? await response.json().catch(() => undefined) : body)?.error;
  return typeof raw === 'string' ? raw : tr('error {0}', [response.status]);
}

interface FeedSettings {
  mayRead: () => boolean;
  whenSettled: (arrived: readonly DeliveryInfo[]) => void;
  readSeen: () => number;
  writeSeen: (time: number) => void;
  request?: typeof fetch;
}

export const deliverySeenStorage = {
  readSeen(): number {
    try { return Number(localStorage.getItem(seenStorageKey)) || 0; } catch { return 0; }
  },
  writeSeen(time: number): void {
    try { localStorage.setItem(seenStorageKey, String(time)); } catch {}
  },
};

/** Reading state belongs to the feed, independent of which delivery is open. */
export class DeliveryFeed {
  entries: readonly DeliveryInfo[] = [];
  hasLoaded = false;
  error?: string;
  seenAt: number;
  private latest = 0;
  private outstanding?: { request: Promise<void>; abort: AbortController };

  constructor(private readonly settings: FeedSettings) {
    this.seenAt = settings.readSeen();
  }

  markSeen(): void {
    this.seenAt = Math.max(this.seenAt, this.latest);
    this.settings.writeSeen(this.seenAt);
  }

  find(id: string): DeliveryInfo | undefined {
    if (!this.settings.mayRead()) return;
    return this.entries.find(row => row.id === id);
  }

  refresh(): Promise<void> {
    if (!this.settings.mayRead()) return Promise.resolve();
    if (this.outstanding) return this.outstanding.request;
    const abort = new AbortController();
    const request = Promise.resolve().then(() => {
      if (!abort.signal.aborted) return this.read(abort.signal);
    });
    this.outstanding = { abort, request };
    return request;
  }

  revoke(): void {
    this.outstanding?.abort.abort();
    this.outstanding = undefined;
    this.error = undefined;
    this.entries = [];
    this.hasLoaded = false;
    this.latest = 0;
  }

  private async read(signal: AbortSignal): Promise<void> {
    let newEntries: readonly DeliveryInfo[] = [];
    try {
      const call = this.settings.request ?? fetch;
      const response = await call(DELIVERIES_URL, { credentials: 'same-origin', cache: 'no-store', signal });
      const body = await response.json().catch(() => null);
      if (signal.aborted || !this.settings.mayRead()) return;
      if (!response.ok) throw new Error(await responseError(response, body));
      const entries = parseDeliveries(body);
      if (this.hasLoaded) newEntries = arrivals(entries, this.latest);
      this.entries = entries;
      this.hasLoaded = true;
      this.error = undefined;
      for (const { finishedAt } of entries) this.latest = Math.max(this.latest, finishedAt);
      if (this.seenAt === 0) this.markSeen();
    } catch (reason) {
      if (!signal.aborted) this.error = reason instanceof Error ? reason.message : tr("couldn't load");
    } finally {
      if (!signal.aborted) {
        this.outstanding = undefined;
        if (this.settings.mayRead()) this.settings.whenSettled(newEntries);
      }
    }
  }
}
