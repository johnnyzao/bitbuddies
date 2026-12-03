import type { Character } from '../sim/character';
import type { RoomState } from '../sim/room-state';
import type { Gathering } from './gathering';

function sampleName(names: readonly string[], draw: () => number): string | undefined {
  return names.length ? names[Math.floor(draw() * names.length) % names.length] : undefined;
}

/** Preserve roster order within each pool so the same gathering seed keeps the same dialogue. */
export function colleagueName(company: Iterable<Character>, group: Gathering, speaker: Character): string | undefined {
  const attendees = new Set(group.members.map(member => member.id));
  const inside: string[] = [];
  const outside: string[] = [];
  for (const actor of company) {
    if (actor.leaving || actor === speaker) continue;
    const pool = attendees.has(actor.id) ? inside : outside;
    pool.push(actor.info.name);
  }
  return sampleName(outside.length ? outside : inside, group.rng);
}

export function projectName(rooms: ReadonlyMap<string, RoomState>, speaker: Character, draw: () => number): string | undefined {
  const home = rooms.get(speaker.roomId)?.info.name;
  if (home && draw() < .6) return home;
  const listed: string[] = [];
  for (const room of rooms.values()) if (room.listed) listed.push(room.info.name);
  return sampleName(listed, draw) ?? home;
}
