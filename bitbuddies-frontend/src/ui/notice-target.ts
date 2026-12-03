import type { Notice } from '../../../shared/types';
import type { Selection } from '../world/api';

interface OfficeLookup {
  agent(id: string): unknown;
  store: { room(id: string): unknown };
}
export function noticeTarget(
  lookup: OfficeLookup,
  notice: Pick<Notice, 'agentId' | 'roomId'>,
  allowRoomFallback: boolean,
): Selection {
  const { agentId, roomId } = notice;
  for (const candidate of [
    { type: 'agent', id: agentId, present: (id: string) => !!lookup.agent(id) },
    ...(allowRoomFallback ? [{ type: 'room' as const, id: roomId, present: (id: string) => !!lookup.store.room(id) }] : []),
  ] as const) {
    if (candidate.id && candidate.present(candidate.id)) return { type: candidate.type, id: candidate.id };
  }
  return null;
}
