import type { SpotDef, SpotKind } from '../layout/types';

type Near = { tx: number; ty: number };
type Selection = { near?: Near; filter?: (spot: SpotDef) => boolean; by?: string; rng?: () => number };

function append<Key, Value>(map: Map<Key, Value[]>, key: Key, value: Value): void {
  const bucket = map.get(key);
  if (bucket) bucket.push(value);
  else map.set(key, [value]);
}

export class SpotRegistry {
  private definitions = new Map<string, SpotDef>();
  private kinds = new Map<SpotKind, SpotDef[]>();
  private groups = new Map<string, SpotDef[]>();
  private readonly owners = new Map<string, string>();
  private readonly reservations = new Map<string, Set<string>>();

  setSpots(spots: Iterable<SpotDef>): { spotId: string; owner: string }[] {
    this.definitions = new Map(Array.from(spots, spot => [spot.id, spot]));
    this.kinds = new Map();
    this.groups = new Map();
    for (const spot of this.definitions.values()) {
      append(this.kinds, spot.kind, spot);
      if (spot.group) append(this.groups, spot.group, spot);
    }
    const dropped: { spotId: string; owner: string }[] = [];
    for (const [spotId, owner] of this.owners) {
      if (this.definitions.has(spotId)) continue;
      dropped.push({ spotId, owner });
      this.release(spotId, owner);
    }
    return dropped;
  }

  get(id: string | null | undefined): SpotDef | undefined {
    return id ? this.definitions.get(id) : undefined;
  }

  all(): IterableIterator<SpotDef> {
    return this.definitions.values();
  }

  ofKind(kind: SpotKind): readonly SpotDef[] {
    return this.kinds.get(kind) ?? [];
  }

  group(id: string): readonly SpotDef[] {
    return this.groups.get(id) ?? [];
  }

  ownerOf(id: string): string | undefined {
    return this.owners.get(id);
  }

  isFree(id: string, claimant?: string): boolean {
    return !this.owners.has(id) || this.owners.get(id) === claimant;
  }

  reserve(id: string, claimant: string): boolean {
    if (!this.definitions.has(id) || !this.isFree(id, claimant)) return false;
    this.owners.set(id, claimant);
    let reserved = this.reservations.get(claimant);
    if (!reserved) this.reservations.set(claimant, reserved = new Set());
    reserved.add(id);
    return true;
  }

  release(id: string | null | undefined, claimant: string): void {
    if (!id || this.ownerOf(id) !== claimant) return;
    this.owners.delete(id);
    const reserved = this.reservations.get(claimant);
    reserved?.delete(id);
    if (reserved?.size === 0) this.reservations.delete(claimant);
  }

  releaseAll(claimant: string): void {
    for (const id of this.reservations.get(claimant) ?? []) this.owners.delete(id);
    this.reservations.delete(claimant);
  }

  reservedBy(claimant: string): string[] {
    return Array.from(this.reservations.get(claimant) ?? []);
  }

  findFree(kind: SpotKind, options: Selection = {}): SpotDef | null {
    const { near, filter, by, rng } = options;
    const capacity = rng ? 3 : 1;
    const shortlist: { spot: SpotDef; distance: number }[] = [];
    for (const spot of this.ofKind(kind)) {
      if (!(this.isFree(spot.id, by) && (!filter || filter(spot)))) continue;
      if (!near && !rng) return spot;
      const distance = near ? Math.abs(near.tx - spot.tx) + Math.abs(near.ty - spot.ty) : 0;
      const betterThan = shortlist.findIndex(current => distance < current.distance);
      const insertion = betterThan < 0 ? shortlist.length : betterThan;
      if (insertion >= capacity) continue;
      shortlist.splice(insertion, 0, { spot, distance });
      if (shortlist.length > capacity) shortlist.pop();
    }
    if (!shortlist.length) return null;
    const index = rng ? Math.floor(rng() * shortlist.length) : 0;
    return shortlist[index].spot;
  }

  findFreeGroup(
    kind: SpotKind,
    options: { rng?: () => number; filter?: (group: readonly SpotDef[]) => boolean } = {},
  ): readonly SpotDef[] | null {
    const candidateIds = new Set(this.ofKind(kind).map(spot => spot.group));
    candidateIds.delete(undefined);
    const candidates = Array.from(candidateIds, id => this.group(id!)).filter(group =>
      group.length > 1 && group.every(spot => !this.owners.has(spot.id)) && (!options.filter || options.filter(group)));
    if (!candidates.length) return null;
    const select = options.rng ?? Math.random;
    return candidates[Math.floor(select() * candidates.length)];
  }
}
