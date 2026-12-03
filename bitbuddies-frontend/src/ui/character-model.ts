// Character editor, pure part (without DOM ): when the drawer offers editing, as the pieces group together, labels
// in Portuguese and what goes to the server in `parts` . The interface is in character-editor.ts .
import { PART_KEYS, type AppearanceParts, type PartKey } from '../../../shared/appearance';
import type { AgentInfo } from '../../../shared/types';
import type { Appearance } from '../art/api';
import { tr } from '../../../shared/i18n';
import { isEditableOfficeTarget } from './local-edit-access';

export interface EditGate {
  /** The agent's still in the office. */
  live: boolean;
  /** meta.terminal: BitBuddies is only accessible by the computer itself (local bind). */
  terminal: boolean;
  /** The page was opened by localhost/127.x (the server refuses the rest). */
  local: boolean;
  replaying: boolean;
  mock: boolean;
}

/**
 * The pencil "Edit character" appears? Only for the main real, live, which is not leaving (offline: the server
 * would respond 404 ) and with local access (the lock of the terminal).
 */
export function canEditCharacter(a: Pick<AgentInfo, 'id' | 'kind' | 'status'>, g: EditGate): boolean {
  if (!g.live || a.kind !== 'main' || a.status === 'offline') return false;
  return isEditableOfficeTarget(a.id, g, () => g.local);
}

/** Parts that differ from the appearance drawn by the seed (which goes in `parts`), in the order of PART_KEYS. */
export function changedParts(base: Appearance, edited: Appearance): AppearanceParts {
  return Object.fromEntries(PART_KEYS.flatMap(key => {
    const selection = edited[key];
    return selection !== undefined && base[key] !== selection ? [[key, selection]] : [];
  }));
}

export interface EditorRow {
  key: PartKey;
  label: string;
  kind: 'style' | 'color';
}

export const EDITOR_GROUPS: readonly { title: string; rows: readonly EditorRow[] }[] = [
  { title: tr("Skin"), rows: [{ key: 'skin', label: tr("Tone"), kind: 'color' }] },
  {
    title: tr("Hair"),
    rows: [
      { key: 'hairStyle', label: tr("Style"), kind: 'style' },
      { key: 'hair', label: tr("Color"), kind: 'color' },
    ],
  },
  { title: tr("Beard"), rows: [{ key: 'facialHair', label: tr("Style"), kind: 'style' }] },
  { title: tr("Eyes"), rows: [{ key: 'eyes', label: tr("Color"), kind: 'color' }] },
  {
    title: tr("Top"),
    rows: [
      { key: 'topStyle', label: tr("Style"), kind: 'style' },
      { key: 'top', label: tr("Color"), kind: 'color' },
      { key: 'topAccent', label: tr("Detail"), kind: 'color' },
    ],
  },
  {
    title: tr("Bottom"),
    rows: [
      { key: 'bottomStyle', label: tr("Style"), kind: 'style' },
      { key: 'bottom', label: tr("Color"), kind: 'color' },
    ],
  },
  { title: tr("Shoes"), rows: [{ key: 'shoes', label: tr("Color"), kind: 'color' }] },
  {
    title: tr("Accessory"),
    rows: [
      { key: 'accessory', label: tr("Type"), kind: 'style' },
      { key: 'accessoryColor', label: tr("Color"), kind: 'color' },
    ],
  },
];

const STYLE_LABELS: Partial<Record<PartKey, Readonly<Record<string, string>>>> = {
  hairStyle: {
    short: tr("Short"), buzz: tr("Buzz cut"), spiky: tr("Spiky"), side_part: tr("Side part"), curly: tr("Curly"), afro: tr("Afro"),
    bob: tr("Bob"), long: tr("Long"), ponytail: tr("Ponytail"), bun: tr("Bun"), pigtails: 'Maria-chiquinha', mohawk: tr("Mohawk"),
    bald: tr("Bald"), wavy: tr("Wavy"),
  },
  topStyle: {
    tshirt: tr("T-shirt"), hoodie: tr("Hoodie"), shirt_tie: tr("Shirt and tie"), sweater: tr("Sweater"), jacket: tr("Jacket"),
    blouse: tr("Blouse"), polo: 'Polo',
  },
  bottomStyle: { pants: tr("Pants"), shorts: tr("Shorts"), skirt: tr("Skirt") },
  accessory: {
    none: tr("None"), glasses: tr("Glasses"), sunglasses: tr("Sunglasses"), headphones: tr("Headphones"), cap: tr("Cap"), beanie: tr("Beanie"),
    earrings: tr("Earrings"), bow: tr("Bow"),
  },
  facialHair: { none: tr("No beard"), stubble: tr("Stubble"), beard: tr("Beard"), mustache: tr("Mustache"), goatee: tr("Goatee") },
};

/** Label in Portuguese of a style (hair, clothing, accessory...). */
export function styleLabel(key: PartKey, value: string): string {
  return STYLE_LABELS[key]?.[value] ?? value;
}

/** Does the line appear with this appearance? (no accessory, no accessory color to choose from) */
export function rowVisible(r: EditorRow, a: Pick<Appearance, 'accessory'>): boolean {
  return !(r.key === 'accessoryColor' && a.accessory === 'none');
}
