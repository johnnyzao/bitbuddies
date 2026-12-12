/** The shared briefing table belongs to one Intelligence team at a time. */
import type { MessageSettings } from './messages';
import type { Provider } from './types';

export const MAX_INTELLIGENCE_AGENTS = 10;
export const INTELLIGENCE_DRAW_SIZE = 5;

export interface IntelligenceCharacter { seed: number; name: string; look: 'm' | 'f' }
export interface IntelligencePick { character: IntelligenceCharacter; engine: Provider; settings?: MessageSettings }
export interface IntelligenceMember extends IntelligencePick {
  seat: number;
  agentId: string | null;
  phase: 'reserved' | 'starting' | 'working' | 'ready' | 'failed';
}
export interface IntelligenceEvent {
  id: number;
  at: number;
  from: number | null;
  fromCharacter?: IntelligenceCharacter | null;
  to: number | null;
  kind: 'chat' | 'team' | 'error';
  text: string;
}
export interface IntelligenceRun {
  id: string;
  project: string;
  leader: number;
  leaderSession?: string | null;
  previousLeaderSessions?: string[];
  revision: number;
  busy: boolean;
  queued?: number;
  failed: boolean;
  members: IntelligenceMember[];
  events: IntelligenceEvent[];
}
export interface IntelligenceState {
  capacity: number;
  projects: string[];
  engines: Provider[];
  characters: IntelligenceCharacter[];
  run: IntelligenceRun | null;
}

export function drawIntelligenceCharacters(cast: readonly IntelligenceCharacter[], reserved: ReadonlySet<number>,
  random = Math.random): IntelligenceCharacter[] {
  const eligible = cast.filter(character => !reserved.has(character.seed));
  const draw: IntelligenceCharacter[] = [];
  const count = Math.min(INTELLIGENCE_DRAW_SIZE, MAX_INTELLIGENCE_AGENTS - reserved.size, eligible.length);
  while (draw.length < count) draw.push(eligible.splice(Math.floor(random() * eligible.length), 1)[0]);
  return draw;
}
