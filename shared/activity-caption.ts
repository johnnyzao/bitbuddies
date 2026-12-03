import type { ActivityKind, AskQuestion } from './types';
import { maskSecrets } from './activity-redaction';

export interface ActivityDescription {
  kind: ActivityKind;
  icon: string;
  text: string;
  detail?: string;
  questions?: AskQuestion[];
}

export const CAPTION_WIDTH = 46;
export const DETAIL_WIDTH = 300;

export const field = (value: unknown): string => typeof value === 'string' ? value : '';
export const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' ? value as Record<string, unknown> : {};

export function truncate(value: string, width: number): string {
  const words = value.trim().split(/\s+/);
  const line = words.join(' ');
  if (line.length <= width) return line;
  const end = Math.max(1, width - 1);
  const splitsPair = /[\ud800-\udbff]/.test(line[end - 1]);
  return line.substring(0, end - Number(splitsPair)).trimEnd() + '…';
}

export const safeLabel = (value: unknown, width: number): string => truncate(maskSecrets(field(value)), width);
export const basename = (path: string): string => path.match(/[^\\/]+(?=[\\/]*$)/)?.[0] ?? '';

export function domainOf(value: string): string {
  try {
    const host = new URL(value).hostname;
    return host.startsWith('www.') ? host.slice(4) : host;
  } catch {
    return safeLabel(value, 30);
  }
}

export function caption(kind: ActivityKind, icon: string, text: string, detail?: string): ActivityDescription {
  const short = safeLabel(text, CAPTION_WIDTH);
  return detail ? { kind, icon, text: short, detail: safeLabel(detail, DETAIL_WIDTH) } : { kind, icon, text: short };
}
