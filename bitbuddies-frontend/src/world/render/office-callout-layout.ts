import type { BubbleContent } from './office-bubble-policy';

type Frame = { x: number; y: number; w: number; h: number };
type Fits = (x: number, y: number, w: number, h: number) => boolean;

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** Canvas text metrics are font-relative and invalidated when the face finishes loading. */
export class OfficeInk {
  private readonly widths = new Map<string, number>();
  private readonly trimmed = new Map<string, string>();
  constructor(private readonly sample: (font: string, value: string) => number) {}

  reset(): void { this.widths.clear(); this.trimmed.clear(); }

  width(font: string, value: string): number {
    return this.memo(this.widths, 4000, font + '\0' + value, () => this.sample(font, value));
  }

  span(font: string, value: string, allowance: number): string {
    return this.memo(this.trimmed, 2000, [font, allowance, value].join('\0'), () => {
      if (this.width(font, value) <= allowance) return value;
      const ends = [...graphemes.segment(value)].map(({ index, segment }) => index + segment.length);
      let left = 0, right = ends.length;
      while (left < right) {
        const i = left + Math.floor((right - left) / 2);
        const text = value.slice(0, ends[i]).trimEnd() + '…';
        if (this.width(font, text) <= allowance) left = i + 1;
        else right = i;
      }
      return left === 0 ? '' : value.slice(0, ends[left - 1]).trimEnd() + '…';
    });
  }

  private memo<T>(pool: Map<string, T>, cap: number, key: string, fill: () => T): T {
    const stored = pool.get(key);
    if (stored !== undefined) return stored;
    if (pool.size >= cap) {
      const oldest = pool.keys().next();
      if (!oldest.done) pool.delete(oldest.value);
    }
    const next = fill();
    pool.set(key, next);
    return next;
  }
}

type Skin = {
  fonts: { voice: string; caption: string };
  width: { voice: number; notice: number; alert: number };
  height: { voice: number; chip: number };
};
type BubbleRequest = Pick<BubbleContent, 'tone' | 'icon' | 'text'> & {
  small: boolean; headX: number; headY: number; lift: number; span: number;
};
type Proposal = Frame & { compact: boolean; raised: boolean; text: string };

function box(request: BubbleRequest, skin: Skin, ink: OfficeInk, compact: boolean): Proposal {
  const { tone, text, icon } = request;
  const voice = tone === 'say';
  const iconWidth = icon || voice ? ink.width(skin.fonts.caption, icon) + 4 : 0;
  const limit = voice ? skin.width.voice : tone === 'alert' ? skin.width.alert : skin.width.notice;
  const font = voice ? skin.fonts.voice : skin.fonts.caption;
  const trailing = voice ? 0 : iconWidth;
  const content = compact || !text ? '' : ink.span(font, text, limit - (voice ? 14 : 16) - trailing);
  const natural = compact || !text ? Math.max(20, iconWidth + 10) : Math.min(limit, ink.width(font, content) + trailing + 14);
  const w = Math.round(natural);
  const h = voice && !compact ? skin.height.voice : skin.height.chip;
  const centered = Math.round(request.headX - w / 2);
  return {
    x: Math.max(4, Math.min(centered, request.span - w - 4)),
    y: Math.round(request.headY - request.lift - h - 6),
    w, h, text: content, compact, raised: false,
  };
}

/** The selection of fallback slots is separate from measuring and painting the bubble. */
export function placeOfficeCallout(request: BubbleRequest, skin: Skin, ink: OfficeInk, fits: Fits): Proposal | undefined {
  const first = box(request, skin, ink, request.small);
  if (fits(first.x, first.y, first.w, first.h)) return first;
  if (request.tone === 'alert') {
    const raised = first.y - first.h - 6;
    return fits(first.x, raised, first.w, first.h) ? { ...first, y: raised, raised: true } : first;
  }
  if (request.small) return;
  const chip = box(request, skin, ink, true);
  if (fits(chip.x, chip.y, chip.w, chip.h)) return chip;
}

export function chooseNameplate<T extends Frame>(preferred: T, alternateY: number, persistent: boolean, fits: Fits): T | undefined {
  if (fits(preferred.x, preferred.y, preferred.w, preferred.h)) return preferred;
  if (fits(preferred.x, alternateY, preferred.w, preferred.h)) return { ...preferred, y: alternateY };
  if (persistent) return preferred;
}
