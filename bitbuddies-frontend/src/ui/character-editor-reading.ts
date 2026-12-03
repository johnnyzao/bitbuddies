import type { AgentInfo } from '../../../shared/types';
import { canEditCharacter, type EditGate } from './character-model';

type Actor = Pick<AgentInfo, 'id' | 'kind' | 'status'>;

export function characterEditorReading(agent: Actor | undefined, office: EditGate): 'departed' | 'read-only' | 'editable' {
  if (!agent || !office.live || agent.status === 'offline') return 'departed';
  return canEditCharacter(agent, office) ? 'editable' : 'read-only';
}
