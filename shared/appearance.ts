// Wire IDs used by the character editor, room preferences and replay.
// The approved BitBuddies sprite catalog maps these IDs to the current drawings.

export const HAIR_STYLES = [
  'short', 'buzz', 'spiky', 'side_part', 'curly', 'afro', 'bob', 'long', 'ponytail', 'bun', 'pigtails', 'mohawk', 'bald', 'wavy',
] as const;
export const TOP_STYLES = ['tshirt', 'hoodie', 'shirt_tie', 'sweater', 'jacket', 'blouse', 'polo'] as const;
export const ACCESSORIES = ['none', 'glasses', 'sunglasses', 'headphones', 'cap', 'beanie', 'earrings', 'bow'] as const;
export const FACIAL_HAIR = ['none', 'stubble', 'beard', 'mustache', 'goatee'] as const;
export const BOTTOM_STYLES = ['pants', 'shorts', 'skirt'] as const;

/** Optional overrides for the seeded character. Each color is a six-digit RGB string. */
export interface AppearanceParts {
  skin?: string;
  hair?: string;
  hairStyle?: (typeof HAIR_STYLES)[number];
  eyes?: string;
  top?: string;
  topAccent?: string;
  topStyle?: (typeof TOP_STYLES)[number];
  bottom?: string;
  bottomStyle?: (typeof BOTTOM_STYLES)[number];
  shoes?: string;
  accessory?: (typeof ACCESSORIES)[number];
  accessoryColor?: string;
  facialHair?: (typeof FACIAL_HAIR)[number];
}

/** Canonical serialization order for appearance updates and replay comparisons. */
export const PART_KEYS = [
  'skin', 'hair', 'hairStyle', 'eyes', 'top', 'topAccent', 'topStyle', 'bottom', 'bottomStyle', 'shoes', 'accessory',
  'accessoryColor', 'facialHair',
] as const satisfies readonly (keyof AppearanceParts)[];
export type PartKey = (typeof PART_KEYS)[number];

const STYLE_VALUES: Partial<Record<PartKey, readonly string[]>> = {
  hairStyle: HAIR_STYLES,
  topStyle: TOP_STYLES,
  bottomStyle: BOTTOM_STYLES,
  accessory: ACCESSORIES,
  facialHair: FACIAL_HAIR,
};
const COLOR_DIGITS = '0123456789abcdefABCDEF';
export const NAME_MAX = 24;

function normalizePart(key: PartKey, value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const styles = STYLE_VALUES[key];
  if (styles) return styles.includes(value) ? value : null;
  if (value.length !== 7 || value[0] !== '#') return null;
  for (const digit of value.slice(1)) {
    if (!COLOR_DIGITS.includes(digit)) return null;
  }
  return value.toLowerCase();
}

/** Validate an appearance input and emit it in the order used by saved snapshots. */
export function parseAppearanceParts(raw: unknown): AppearanceParts | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (Object.keys(raw).some(key => !PART_KEYS.some(part => part === key))) return null;
  const source = raw as Partial<Record<PartKey, unknown>>;
  const fields: [PartKey, string][] = [];
  for (const key of PART_KEYS) {
    const supplied = source[key];
    if (supplied === undefined) continue;
    const parsed = normalizePart(key, supplied);
    if (parsed === null) return null;
    fields.push([key, parsed]);
  }
  return Object.fromEntries(fields);
}

/** Stable `parts` signature (avatar cache and change detection). */
export function partsKey(parts: AppearanceParts | undefined): string {
  return parts ? PART_KEYS.map((k) => parts[k] ?? '').join(',') : '';
}
