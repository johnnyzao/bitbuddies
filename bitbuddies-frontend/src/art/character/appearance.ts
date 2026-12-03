import { PART_KEYS } from '../../../../shared/appearance';
import type { Appearance } from '../api';

/** Cache identity includes overrides and the badge, even when two agents share a cast profile. */
export function appearanceKey(appearance: Appearance): string {
  return JSON.stringify([...PART_KEYS.map(key => appearance[key]), appearance.look, appearance.lanyard]);
}
