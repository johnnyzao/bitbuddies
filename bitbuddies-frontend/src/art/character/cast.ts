import approvedCast from '../../../../shared/bitbuddies-human-cast.json';
import { PART_KEYS, type AppearanceParts } from '../../../../shared/appearance';
import { BITBUDDIES_SUBAGENT_LANYARD, type Appearance } from '../api';

const skin = {
  ivory: '#f3d3bc', peach: '#eeb68f', olive: '#c99b72', honey: '#bb8258',
};

const pigment = {
  charcoal: '#242b33', ink: '#263950', storm: '#394557', ultramarine: '#405c8a',
  slate: '#566d82', fog: '#b4c7c6', paper: '#eee1c4', sand: '#c8ad7f',
  sea: '#147377', teal: '#355f5b', moss: '#657044', spruce: '#36564a',
  jade: '#4f9185', coral: '#bc6054', enamel: '#cc805f', clay: '#925347',
  oxblood: '#79384c', plum: '#655172', heath: '#a07996', mustard: '#ba893b',
  lamp: '#e5b760', rust: '#a75533', copper: '#b86643', cocoa: '#51352d',
  walnut: '#694131', auburn: '#833d37', ash: '#727986', silver: '#d2d0c6',
};

// The BitBuddies cast was composed as complete silhouettes. Each entry supplies its own
// skin, hair, clothing and accessories. The comparison seed only indexes this list.
interface CastProfile {
  name: string;
  look: Appearance['look'];
  skin: keyof typeof skin;
  hair: [Appearance['hairStyle'], keyof typeof pigment];
  top: [Appearance['topStyle'], keyof typeof pigment, keyof typeof pigment];
  bottom: [NonNullable<Appearance['bottomStyle']>, keyof typeof pigment];
  shoes?: keyof typeof pigment;
  accessory?: [Appearance['accessory'], keyof typeof pigment];
  facialHair?: Appearance['facialHair'];
  eyes?: keyof typeof pigment;
}

const appearances: readonly Omit<CastProfile, 'name' | 'look'>[] = [
  { skin: 'honey', hair: ['wavy', 'charcoal'], top: ['jacket', 'sea', 'paper'], bottom: ['shorts', 'ink'], shoes: 'rust', facialHair: 'goatee' },
  { skin: 'olive', hair: ['side_part', 'walnut'], top: ['polo', 'mustard', 'paper'], bottom: ['pants', 'spruce'], accessory: ['glasses', 'fog'], facialHair: 'mustache' },
  { skin: 'peach', hair: ['mohawk', 'heath'], top: ['sweater', 'teal', 'fog'], bottom: ['shorts', 'oxblood'], accessory: ['headphones', 'copper'], shoes: 'sand' },
  { skin: 'ivory', hair: ['bun', 'ash'], top: ['hoodie', 'plum', 'lamp'], bottom: ['skirt', 'teal'], accessory: ['earrings', 'silver'], shoes: 'ink' },
  { skin: 'peach', hair: ['bald', 'charcoal'], top: ['hoodie', 'rust', 'ink'], bottom: ['pants', 'slate'], accessory: ['earrings', 'paper'], facialHair: 'beard' },
  { skin: 'honey', hair: ['short', 'auburn'], top: ['jacket', 'clay', 'fog'], bottom: ['skirt', 'ink'], accessory: ['beanie', 'spruce'], shoes: 'charcoal' },
  { skin: 'honey', hair: ['pigtails', 'cocoa'], top: ['polo', 'fog', 'sea'], bottom: ['shorts', 'clay'], accessory: ['bow', 'coral'], shoes: 'paper' },
  { skin: 'honey', hair: ['spiky', 'charcoal'], top: ['polo', 'ultramarine', 'enamel'], bottom: ['shorts', 'spruce'], accessory: ['headphones', 'paper'], facialHair: 'none' },
  { skin: 'olive', hair: ['wavy', 'silver'], top: ['shirt_tie', 'sand', 'plum'], bottom: ['pants', 'ink'], accessory: ['glasses', 'sea'], facialHair: 'stubble' },
  { skin: 'honey', hair: ['curly', 'copper'], top: ['blouse', 'jade', 'mustard'], bottom: ['pants', 'charcoal'], accessory: ['glasses', 'enamel'], shoes: 'oxblood' },
  { skin: 'peach', hair: ['ponytail', 'charcoal'], top: ['sweater', 'ultramarine', 'paper'], bottom: ['shorts', 'sand'], accessory: ['sunglasses', 'storm'], facialHair: 'goatee' },
  { skin: 'peach', hair: ['buzz', 'sea'], top: ['shirt_tie', 'fog', 'rust'], bottom: ['skirt', 'plum'], accessory: ['earrings', 'lamp'], shoes: 'rust' },
  { skin: 'olive', hair: ['bob', 'auburn'], top: ['hoodie', 'clay', 'fog'], bottom: ['pants', 'teal'], accessory: ['bow', 'heath'], shoes: 'paper' },
  { skin: 'ivory', hair: ['long', 'cocoa'], top: ['tshirt', 'moss', 'lamp'], bottom: ['shorts', 'ink'], accessory: ['cap', 'oxblood'], facialHair: 'stubble' },
  { skin: 'honey', hair: ['bun', 'cocoa'], top: ['blouse', 'sand', 'sea'], bottom: ['shorts', 'storm'], accessory: ['earrings', 'copper'], facialHair: 'beard' },
  { skin: 'olive', hair: ['curly', 'auburn'], top: ['sweater', 'oxblood', 'sand'], bottom: ['skirt', 'ink'], accessory: ['headphones', 'sand'], shoes: 'sea' },
  { skin: 'peach', hair: ['buzz', 'silver'], top: ['jacket', 'spruce', 'fog'], bottom: ['shorts', 'charcoal'], accessory: ['glasses', 'paper'], facialHair: 'mustache' },
  { skin: 'ivory', hair: ['long', 'charcoal'], top: ['polo', 'enamel', 'paper'], bottom: ['skirt', 'slate'], accessory: ['cap', 'teal'], shoes: 'oxblood' },
  { skin: 'honey', hair: ['short', 'ink'], top: ['shirt_tie', 'fog', 'heath'], bottom: ['pants', 'clay'], accessory: ['glasses', 'copper'], facialHair: 'goatee' },
  { skin: 'peach', hair: ['mohawk', 'rust'], top: ['jacket', 'ultramarine', 'lamp'], bottom: ['shorts', 'moss'], accessory: ['earrings', 'fog'], shoes: 'charcoal' },
  { skin: 'olive', hair: ['curly', 'copper'], top: ['hoodie', 'plum', 'fog'], bottom: ['pants', 'ink'], accessory: ['cap', 'mustard'], facialHair: 'beard' },
  { skin: 'peach', hair: ['side_part', 'walnut'], top: ['tshirt', 'moss', 'lamp'], bottom: ['shorts', 'oxblood'], accessory: ['sunglasses', 'storm'], shoes: 'sand' },
  { skin: 'olive', hair: ['wavy', 'ink'], top: ['polo', 'jade', 'sand'], bottom: ['shorts', 'plum'], accessory: ['beanie', 'clay'], facialHair: 'mustache' },
  { skin: 'olive', hair: ['spiky', 'ash'], top: ['jacket', 'rust', 'sand'], bottom: ['shorts', 'ink'], accessory: ['glasses', 'teal'], shoes: 'charcoal' },
  { skin: 'honey', hair: ['bald', 'cocoa'], top: ['sweater', 'clay', 'fog'], bottom: ['pants', 'ultramarine'], accessory: ['headphones', 'fog'], facialHair: 'goatee' },
  { skin: 'honey', hair: ['ponytail', 'silver'], top: ['hoodie', 'sea', 'paper'], bottom: ['skirt', 'spruce'], accessory: ['bow', 'lamp'], shoes: 'clay' },
  { skin: 'peach', hair: ['pigtails', 'walnut'], top: ['polo', 'spruce', 'lamp'], bottom: ['pants', 'clay'], accessory: ['earrings', 'sand'], facialHair: 'none' },
  { skin: 'olive', hair: ['short', 'plum'], top: ['blouse', 'enamel', 'fog'], bottom: ['skirt', 'teal'], accessory: ['cap', 'charcoal'], shoes: 'paper' },
  { skin: 'honey', hair: ['buzz', 'charcoal'], top: ['hoodie', 'ultramarine', 'jade'], bottom: ['shorts', 'sand'], accessory: ['sunglasses', 'ink'], facialHair: 'stubble' },
  { skin: 'peach', hair: ['wavy', 'cocoa'], top: ['sweater', 'plum', 'sand'], bottom: ['shorts', 'spruce'], accessory: ['beanie', 'fog'], shoes: 'clay' },
  { skin: 'olive', hair: ['side_part', 'ash'], top: ['tshirt', 'clay', 'fog'], bottom: ['pants', 'sea'], accessory: ['headphones', 'lamp'], facialHair: 'beard' },
  { skin: 'ivory', hair: ['curly', 'auburn'], top: ['jacket', 'mustard', 'paper'], bottom: ['pants', 'ink'], accessory: ['earrings', 'sea'], shoes: 'spruce' },
  { skin: 'honey', hair: ['mohawk', 'copper'], top: ['shirt_tie', 'paper', 'sea'], bottom: ['shorts', 'clay'], accessory: ['glasses', 'heath'], facialHair: 'none' },
  { skin: 'olive', hair: ['side_part', 'heath'], top: ['hoodie', 'spruce', 'paper'], bottom: ['skirt', 'ink'], accessory: ['sunglasses', 'storm'], shoes: 'coral' },
  { skin: 'peach', hair: ['bun', 'sea'], top: ['sweater', 'sand', 'ultramarine'], bottom: ['pants', 'plum'], accessory: ['earrings', 'lamp'], facialHair: 'stubble' },
  { skin: 'honey', hair: ['bob', 'copper'], top: ['polo', 'fog', 'oxblood'], bottom: ['shorts', 'teal'], accessory: ['glasses', 'sand'], shoes: 'paper' },
  { skin: 'olive', hair: ['pigtails', 'charcoal'], top: ['jacket', 'teal', 'fog'], bottom: ['skirt', 'clay'], accessory: ['bow', 'heath'], shoes: 'ink' },
  { skin: 'honey', hair: ['long', 'walnut'], top: ['jacket', 'ink', 'enamel'], bottom: ['shorts', 'fog'], accessory: ['cap', 'plum'], facialHair: 'goatee' },
  { skin: 'ivory', hair: ['ponytail', 'auburn'], top: ['tshirt', 'ultramarine', 'lamp'], bottom: ['shorts', 'spruce'], accessory: ['earrings', 'fog'], facialHair: 'mustache' },
  { skin: 'honey', hair: ['bald', 'charcoal'], top: ['shirt_tie', 'sand', 'coral'], bottom: ['pants', 'sea'], accessory: ['headphones', 'heath'], shoes: 'rust' },
];

const roster: readonly CastProfile[] = approvedCast.map(({ name, look }, index) => ({
  ...appearances[index], name, look: look === 'f' ? 'f' : 'm',
}));
export const comparisonSeeds = approvedCast.map(member => member.seed);
const curated = new Map(comparisonSeeds.map((seed, index) => [seed, roster[index]]));

const rosterByLook = {
  f: roster.filter(profile => profile.look === 'f'),
  m: roster.filter(profile => profile.look === 'm'),
};

function pick(seed: number, salt: number, pool = roster): CastProfile {
  let value = (seed ^ salt) >>> 0;
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
  value = Math.imul(value ^ (value >>> 15), 0x846ca68b);
  return pool[((value ^ (value >>> 16)) >>> 0) % pool.length];
}

export function bitbuddiesProfile(seed: number, look?: Appearance['look']): CastProfile {
  return curated.get(seed) ?? pick(seed, 0x4c19f5aa, look ? rosterByLook[look] : roster);
}

export function bitbuddiesAppearance(seed: number, opts: { look?: Appearance['look']; sub?: boolean; parts?: AppearanceParts } = {}): Appearance {
  const profile = bitbuddiesProfile(seed, opts.look);
  const [hairStyle, hair] = profile.hair;
  const [topStyle, top, topAccent] = profile.top;
  const [bottomStyle, bottom] = profile.bottom;
  const [accessory, accessoryColor] = profile.accessory ?? ['none', 'charcoal'];
  const { parts } = opts;
  const chosen = parts && Object.fromEntries(PART_KEYS.filter(key => parts[key] !== undefined)
    .map(key => [key, parts[key]])) as AppearanceParts | undefined;
  return {
    look: opts.look ?? profile.look, skin: skin[profile.skin], hairStyle, hair: pigment[hair], eyes: pigment[profile.eyes ?? 'storm'],
    topStyle, top: pigment[top], topAccent: pigment[topAccent],
    bottomStyle, bottom: pigment[bottom], shoes: pigment[profile.shoes ?? 'charcoal'],
    accessory, accessoryColor: pigment[accessoryColor], facialHair: profile.facialHair ?? 'none',
    lanyard: opts.sub ? BITBUDDIES_SUBAGENT_LANYARD : null,
    ...chosen,
  };
}
