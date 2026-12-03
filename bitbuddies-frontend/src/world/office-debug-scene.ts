import { TILE } from '../art/api';
import type { Camera } from './camera';
import type { Character } from './sim/character';
import type { Sim } from './sim/sim';

type Departure = { kind: 'session' | 'room'; id: string };
type Signal = 'party' | 'alarm';
type SignalDetail = { text?: string; agentId?: string };
type GridPoint = readonly [column: number, row: number];

const signalPreset = {
  party: { caption: 'PR #12 merged!', duration: 12_000 },
  alarm: { caption: 'CI failed (main)', duration: 60 * 60_000 },
} satisfies Record<Signal, { caption: string; duration: number }>;

const decimal = (n: number, places: number) => {
  const scale = 10 ** places;
  return Math.round(n * scale) / scale;
};

/** Project one scene frame for the debugging console. All ages in a sample use the same clock reading. */
function inspectActor(actor: Character, time: number) {
  const { id, info, mode, step, queue, tx, ty, roomId, atSpot, leaving, pose, held, dir, icon } = actor;
  const shell = mode !== 'shell' ? null : {
    stage: actor.shellStage,
    count: actor.shellCount,
    label: actor.shellLabel,
    ageMin: decimal((time - actor.shellSince) / 60_000, 1),
  };
  return {
    id, name: info.name, kind: info.kind, status: info.status, mode,
    step: step?.t ?? null, queue: queue.map(next => next.t), tile: [tx, ty],
    room: roomId, spot: atSpot, leaving, pose, held, dir, icon, shell,
  };
}

/**
 * The scene console works on the simulation overlay, without changing the store's
 * snapshot, session state, or room data received from the server.
 */
export class OfficeDebugScene {
  constructor(
    private readonly sim: Sim,
    private readonly camera: Camera,
    private readonly time: () => number,
    private readonly onMove: () => void,
  ) {}

  inspect() {
    const time = this.time();
    const { x, y, zoom } = this.camera;
    const rooms = Array.from(this.sim.rooms, ([id, room]) => {
      const { info, slot, phase, listed, lightOn } = room;
      return {
        id, name: info.name, slot, phase, listed, lightOn,
        light: decimal(room.light(time), 2), occupants: this.sim.occupants(room),
      };
    });
    const chars = Array.from(this.sim.chars.values(), actor => inspectActor(actor, time));
    return { cols: this.sim.building.cols, camera: { x: Math.round(x), y: Math.round(y), zoom }, rooms, chars };
  }

  rehearseDeparture({ kind, id }: Departure): void {
    const slots = this.sim.forcedOffline;
    if (kind === 'session') slots.add(id);
    for (const actor of this.sim.chars.values()) {
      const subject = kind === 'session' ? actor.info.parentId : actor.roomId;
      if (subject === id) slots.add(actor.id);
    }
    if (kind === 'room') this.sim.hiddenRooms.add(id);
    this.sim.reapply(this.time());
  }

  restoreRoster(): void {
    const { forcedOffline, hiddenRooms, agentPatches, injected } = this.sim;
    for (const override of [forcedOffline, hiddenRooms, agentPatches]) override.clear();
    Object.assign(injected, { agents: [], rooms: [] });
    this.sim.reapply(this.time());
  }

  frameGrid(column: number, row: number, zoom?: number): void {
    this.applyFrame([column, row], zoom || this.camera.zoom);
  }

  frameRoom(key: string, zoom = 2.5): void {
    const room = this.resolveRoom(key);
    if (room) {
      const { x, y, w, h } = room.layout.rect;
      this.applyFrame([x + w / 2, y + h / 2], zoom);
    }
  }

  signalRoom(key: string, signal: Signal | null, detail: SignalDetail = {}): void {
    const room = this.resolveRoom(key);
    if (!room) return;
    const roomId = room.id;
    const effects = this.sim.roomFx.active;
    if (signal === null) {
      effects.delete(roomId);
      return;
    }
    const { caption, duration } = signalPreset[signal];
    const start = this.time();
    const actor = detail.agentId ?? this.firstOccupant(roomId);
    effects.set(roomId, {
      roomId, kind: signal, key: start, start, end: start + duration,
      text: detail.text ?? caption, agentId: actor, sticky: true, cheered: new Set<string>(),
    });
  }

  private resolveRoom(key: string) {
    for (const room of this.sim.rooms.values()) if (room.id === key || room.info.name === key) return room;
  }

  private firstOccupant(room: string): string | undefined {
    for (const actor of this.sim.chars.values()) if (actor.roomId === room && !actor.leaving) return actor.id;
  }

  private applyFrame([column, row]: GridPoint, zoom: number): void {
    this.onMove();
    this.camera.stop();
    Object.assign(this.camera, { x: TILE * column, y: TILE * row, zoom, follow: null });
    this.camera.clamp();
  }
}
