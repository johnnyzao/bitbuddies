import { ACCESSORIES, BOTTOM_STYLES, FACIAL_HAIR, HAIR_STYLES, TOP_STYLES, type PartKey } from '../../../../shared/appearance';
import { tr } from '../../../../shared/i18n';
import type { Appearance } from '../api';
import swatches from './editor-swatches.json';

export type EditorOptions = Readonly<Record<PartKey, readonly string[]>>;

const commonAccent = [...new Set([...swatches.accent, ...swatches.top])];
const commonClothes = [swatches.top, commonAccent] as const;
const clothes: Partial<Record<Appearance['topStyle'], readonly [readonly string[], readonly string[]]>> = {
  shirt_tie: [swatches.shirt, swatches.tie],
  jacket: [swatches.jacket, commonAccent],
};
const baseChoices = {
  skin: swatches.skin, hair: swatches.hair, eyes: swatches.eye, bottom: swatches.bottom, shoes: swatches.shoes,
  hairStyle: HAIR_STYLES, topStyle: TOP_STYLES, bottomStyle: BOTTOM_STYLES, accessory: ACCESSORIES, facialHair: FACIAL_HAIR,
};

/** Swatch order is stable for keyboard navigation and for existing style defaults. */
export function editorOptions(appearance: Appearance): EditorOptions {
  const [top, topAccent] = clothes[appearance.topStyle] ?? commonClothes;
  return { ...baseChoices, top, topAccent, accessoryColor: swatches.accessory[appearance.accessory] };
}

const blockedHair: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ['cap', new Set(['afro', 'bun', 'mohawk', 'pigtails'])],
  ['beanie', new Set(['afro', 'bun', 'mohawk', 'pigtails'])],
  ['bow', new Set(['bald', 'buzz'])],
]);

export function editorConflict(appearance: Appearance, key: PartKey, proposed: string): string | undefined {
  if (key === 'accessory' && blockedHair.get(proposed)?.has(appearance.hairStyle)) return tr("Doesn't go with this hair");
  if (key === 'hairStyle' && blockedHair.get(appearance.accessory)?.has(proposed)) {
    return appearance.accessory === 'bow'
      ? tr("Doesn't go with the bow")
      : tr("Doesn't go with the cap or beanie");
  }
}

const dependentColors = {
  topStyle: ['top', 'topAccent'],
  accessory: ['accessoryColor'],
} as const;

/** Refit only the group whose shape changed. Unrelated saved colors stay untouched. */
export function fitToOptions(appearance: Appearance, changed?: PartKey): Appearance {
  const group = Object.entries(dependentColors).flatMap(([key, fields]) => changed === undefined || changed === key ? fields : []);
  if (!group.length) return appearance;
  const options = editorOptions(appearance);
  const fitted = { ...appearance };
  for (const field of group) {
    if (!options[field].includes(fitted[field])) fitted[field] = options[field][0];
  }
  return fitted;
}
