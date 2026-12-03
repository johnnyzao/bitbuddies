import manifest from '../bitbuddies-human-cast.json';
import { hash32 } from '../hash';

export interface DemoCastMember {
  readonly name: string;
  readonly look: 'f' | 'm';
  readonly seed: number;
}

export const demoCast: readonly DemoCastMember[] = manifest.map(row => ({
  name: row.name, look: row.look === 'f' ? 'f' : 'm', seed: row.seed,
}));

/** Each session ranks the approved cast independently of the simulation's random stream. */
export function chooseDemoName(key: string, taken: ReadonlySet<string>): DemoCastMember {
  const sessionSeed = hash32(key);
  let preferred: DemoCastMember | undefined;
  let available: DemoCastMember | undefined;
  let preferredScore = -1;
  let availableScore = -1;
  for (const member of demoCast) {
    let score = sessionSeed ^ member.seed;
    score = Math.imul(score ^ score >>> 16, 0x7feb352d);
    score = Math.imul(score ^ score >>> 15, 0x846ca68b);
    score = (score ^ score >>> 16) >>> 0;
    if (score > preferredScore) {
      preferred = member;
      preferredScore = score;
    }
    if (score > availableScore && !taken.has(member.name)) {
      available = member;
      availableScore = score;
    }
  }
  if (available) return available;

  const member = preferred!;
  for (let serial = 2; ; serial++) {
    const name = member.name + ' ' + serial;
    if (!taken.has(name)) return { ...member, name };
  }
}
