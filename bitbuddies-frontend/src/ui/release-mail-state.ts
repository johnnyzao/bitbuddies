import { MAIL_TIMING } from '../world/release-mail-motion';

export const RELEASE_MAIL_STORAGE = 'bitbuddies:release-mail:';
export const RELEASE_REMINDER_MS = 24 * 60 * 60 * 1000;
type Disposition = 'read' | 'later';
export interface MailRecord {
  sentAt: number;
  previousDelivery: number | null;
  disposition?: Disposition;
}

type Memory = Pick<Storage, 'getItem' | 'setItem'>;

export class ReleaseMailMemory {
  private readonly records = new Map<string, MailRecord>();

  private readonly unwritten = new Set<string>();

  constructor(private readonly storage: Memory | null) {}

  read(key: string): MailRecord | undefined {
    if (this.unwritten.has(key)) return this.records.get(key);
    try {
      const raw = this.storage?.getItem(RELEASE_MAIL_STORAGE + key);
      if (raw) {
        const record = JSON.parse(raw) as Partial<MailRecord> | null;
        if (record && typeof record.sentAt === 'number' && Number.isFinite(record.sentAt)
          && (record.previousDelivery === null || (typeof record.previousDelivery === 'number' && Number.isFinite(record.previousDelivery)))
          && (record.disposition === undefined || record.disposition === 'read' || record.disposition === 'later')) {
          return { sentAt: record.sentAt, previousDelivery: record.previousDelivery, disposition: record.disposition };
        }
      }
    } catch { /* The same office tab can continue when storage is unavailable. */ }
    return this.records.get(key);
  }

  write(key: string, record: MailRecord): void {
    this.records.set(key, record);
    try {
      this.storage?.setItem(RELEASE_MAIL_STORAGE + key, JSON.stringify(record));
      this.unwritten.delete(key);
    } catch { this.unwritten.add(key); }
  }
}

export function deliveredAt(record: MailRecord, now: number): number | null {
  const deposit = record.sentAt + MAIL_TIMING.deposit;
  return now >= deposit ? deposit : record.previousDelivery;
}

export function mailIsDue(record: MailRecord | undefined, now: number): boolean {
  return !record || (!record.disposition && now >= record.sentAt + MAIL_TIMING.deposit + RELEASE_REMINDER_MS);
}

export function nextMailRecord(record: MailRecord | undefined, now: number): MailRecord {
  return { sentAt: now, previousDelivery: record ? deliveredAt(record, now) : null };
}
