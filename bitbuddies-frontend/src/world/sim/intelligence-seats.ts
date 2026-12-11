import type { IntelligenceRun } from '../../../../shared/intelligence';
import type { AgentInfo } from '../../../../shared/types';
import { INTELLIGENCE_STATIONS } from '../../art/intelligence-table-spec';
import type { IntelligenceLaptopState } from '../../art/intelligence-table';
import { INTELLIGENCE_ID } from '../layout/intelligence';
import type { Character } from './character';
import type { Sim } from './sim';

type Stand = { agent: string; level: IntelligenceLaptopState; talkUntil: number };

export class IntelligenceSeats {
  private readonly stands = new Map<number, Stand>();
  private run: IntelligenceRun | null = null;
  private lastEvent = 0;

  constructor(private readonly sim: Sim) {}

  sync(next: IntelligenceRun | null): boolean {
    const changed = this.run?.id !== next?.id;
    if (changed) this.lastEvent = next?.events.at(-1)?.id ?? 0;
    let recostume = changed;
    for (const [seat, stand] of this.stands) {
      if (!changed && next?.members.find(m => m.seat === seat)?.agentId === stand.agent) continue;
      this.stands.delete(seat);
      recostume = true;
      const actor = this.sim.chars.get(stand.agent);
      if (actor && !actor.leaving && !actor.inside) {
        this.sim.clearPlan(actor);
        actor.setPose(actor.seated ? 'sit' : 'stand', 'none');
      }
    }
    this.run = next;
    for (const member of next?.members ?? []) {
      if (!member.agentId || member.seat < 0 || member.seat >= INTELLIGENCE_STATIONS.length || this.stands.has(member.seat)) continue;
      this.stands.set(member.seat, { agent: member.agentId, level: 'empty', talkUntil: 0 });
      recostume = true;
      const actor = this.sim.chars.get(member.agentId);
      if (actor && !actor.inside && !actor.leaving) this.sim.interrupt(actor);
    }
    for (const event of next?.events ?? []) {
      if (event.id <= this.lastEvent) continue;
      this.lastEvent = event.id;
      if (event.from === null || event.kind === 'error') continue;
      const stand = this.stands.get(event.from);
      if (stand) stand.talkUntil = this.sim.now + 1700;
    }
    return recostume;
  }

  report(info: AgentInfo): AgentInfo {
    const member = this.run?.members.find(m => m.agentId === info.id);
    return member ? { ...info, name: member.character.name, appearanceSeed: member.character.seed,
      look: member.character.look, parts: undefined } : info;
  }

  owns(actor: Character): boolean {
    return !actor.leaving && actor.mode !== 'leave' && [...this.stands.values()].some(s => s.agent === actor.id);
  }

  plan(actor: Character): boolean {
    if (actor.inside || actor.leaving || actor.mode === 'leave') return false;
    const member = this.run?.members.find(m => m.agentId === actor.id);
    const stand = member && this.stands.get(member.seat);
    const spot = member && this.sim.spots.group(INTELLIGENCE_ID).find(s => s.rank === member.seat);
    if (!stand || !spot) return false;
    if (actor.atSpot === spot.id) return true;
    if (!this.sim.finder.find(actor.tx, actor.ty, spot.tx, spot.ty, [])) return false;
    if (!this.sim.reserveTemp(actor, spot)) return false;
    stand.level = 'empty';
    if (actor.atSpot) actor.queue.push({ t: 'exit' });
    actor.queue.push({ t: 'go', tx: spot.tx, ty: spot.ty, dir: spot.dir, held: 'laptop' },
      { t: 'act', pose: 'use', held: 'laptop', dir: spot.dir, ms: 310 },
      { t: 'do', fn: () => { stand.level = 'closed'; actor.setPose('stand', 'none'); } },
      { t: 'act', pose: 'stand', dir: spot.dir, ms: 170 },
      { t: 'enter', spot: spot.id },
      { t: 'act', pose: 'sit', dir: spot.dir, ms: 320 },
      { t: 'do', fn: () => { stand.level = 'open'; actor.arriving = false; } });
    return true;
  }

  rest(actor: Character, at: number): boolean {
    if (!this.owns(actor)) return false;
    const member = this.run?.members.find(m => m.agentId === actor.id);
    const stand = member && this.stands.get(member.seat);
    const spot = this.sim.spots.get(actor.atSpot);
    if (!member || !stand || !spot || spot.group !== INTELLIGENCE_ID) return false;
    const talking = stand.talkUntil > at;
    const working = member.phase === 'working' && !talking;
    stand.level = working ? 'typing' : 'open';
    actor.setPose(talking ? 'talk' : working ? 'type' : 'sit', 'none');
    return true;
  }

  laptops(): IntelligenceLaptopState[] {
    return INTELLIGENCE_STATIONS.map((_, seat) => {
      const stand = this.stands.get(seat);
      const actor = stand && this.sim.chars.get(stand.agent);
      return actor && this.owns(actor) ? stand.level : 'empty';
    });
  }
}
