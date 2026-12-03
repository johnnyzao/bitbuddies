import { hash32 } from '../hash';
import type { RoomInfo } from '../types';
import type { DemoProject } from './workloads';

const SLOT_COOLDOWN = 30_000;

export class DemoRoomLedger {
  private readonly rooms = new Map<string, RoomInfo>();
  private readonly released = new Map<number, number>();
  private highWater = 0;

  values(): Iterable<RoomInfo> { return this.rooms.values(); }
  title(id: string): string { return this.rooms.get(id)?.name ?? ''; }

  acquire(prefix: string, project: DemoProject, at: number): { room: RoomInfo; created: boolean } {
    const id = prefix + project.root;
    const existing = this.rooms.get(id);
    if (existing) return { room: existing, created: false };

    let slot = this.highWater;
    for (const [candidate, since] of this.released) {
      if (since <= at && candidate < slot) slot = candidate;
    }
    if (slot === this.highWater) this.highWater++;
    else this.released.delete(slot);

    const room: RoomInfo = { id, slot, seed: hash32(id), path: project.root, name: project.name, createdAt: at };
    this.rooms.set(id, room);
    return { room, created: true };
  }

  retireVacant(occupied: ReadonlySet<string>, at: number): boolean {
    let changed = false;
    for (const [id, room] of this.rooms) {
      if (occupied.has(id)) continue;
      this.rooms.delete(id);
      this.released.set(room.slot, at + SLOT_COOLDOWN);
      changed = true;
    }
    return changed;
  }
}
