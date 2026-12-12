import type { IntelligenceMember, IntelligenceRun } from '../../../shared/intelligence';
import type { AgentInfo, OfficeSnapshot } from '../../../shared/types';
import { tr } from '../../../shared/i18n';

type Office = Pick<OfficeSnapshot, 'rooms' | 'agents' | 'accounts'>;
type Seat = { orchestrator: boolean; leaderId: string; pending: boolean };
type Participant = AgentInfo & { seat?: Seat };

export function teamSeat(agent: Participant): Seat | undefined { return agent.seat; }

export function teamRole(agent: Participant): string | undefined {
  return agent.seat && (agent.seat.orchestrator ? tr('Orchestrator') : tr('Agent'));
}

function seatId(run: IntelligenceRun, member: IntelligenceMember): string {
  return member.agentId ?? `intelligence:${run.id}:${member.seat}`;
}

// Keep engine IDs, permissions and native parentage intact. Only the two session lists
// and the chat inspector see the characters and the reporting line of the table.
export function teamOffice(office: Office | null, run?: IntelligenceRun | null): Office | null {
  if (!office || !run || !run.members[run.leader]) return office;
  const leader = run.members[run.leader];
  const byId = new Map(office.agents.map(agent => [agent.id, agent]));
  const bound = run.members.map(member => member.agentId && byId.get(member.agentId)).find(Boolean);
  const room = office.rooms.find(item => bound && item.id === bound.roomId)
    ?? office.rooms.find(item => item.name === run.project)
    ?? { id: 'intelligence:' + run.id, name: run.project, path: '', slot: office.rooms.length, seed: leader.character.seed, createdAt: 0 };
  const leaderId = seatId(run, leader);
  const people = run.members.map((member): Participant => {
    const id = seatId(run, member);
    const live = byId.get(id);
    byId.delete(id);
    const at = run.events[0]?.at ?? 0;
    const reserved: AgentInfo = {
      id, kind: 'main', ...member.character, roomId: room.id, role: '', sessionId: id,
      account: office.accounts.find(account => account.provider === member.engine)?.id ?? member.engine,
      status: member.phase === 'failed' ? 'offline' : member.phase === 'working' || member.phase === 'starting' ? 'working' : 'idle',
      startedAt: at, lastEventAt: 0, statusSince: at, recent: [], tasks: [],
      stats: { toolCalls: 0, tokensIn: 0, tokensOut: 0, linesAdded: 0, linesRemoved: 0, subagents: 0 },
    };
    return {
      ...(live ?? reserved), ...member.character, roomId: room.id, provider: member.engine,
      appearanceSeed: member.character.seed, parts: undefined, title: undefined,
      seat: { orchestrator: member === leader, leaderId, pending: !live },
    };
  });
  return { ...office, rooms: office.rooms.includes(room) ? office.rooms : [...office.rooms, room], agents: [...byId.values(), ...people] };
}
