import type { MessageSettings } from '../../../shared/messages';
import type { Provider } from '../../../shared/types';
import type { ChatModelCatalog } from '../ui/chat-model-controls';

export const TEAM_ENGINES = ['codex', 'claude', 'antigravity'] as const;
export const TEAM_ROLES = ['explorer', 'researcher', 'worker', 'architect'] as const;
export type TeamRole = typeof TEAM_ROLES[number];
export type TeamPolicy = 'auto' | 'manual';
export type TeamChoice = MessageSettings & { model: string };
export type TeamRoster = Partial<Record<TeamRole, TeamChoice>>;
export type TeamSettings = { policy: TeamPolicy; mappings: Partial<Record<Provider, TeamRoster>> };

const endpoint = '/api/bitbuddies/office/team';

async function request<T>(url: string, method: 'GET' | 'PUT' | 'POST' = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method, cache: 'no-store', signal: AbortSignal.timeout(14_000),
    ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  if (!response.ok) throw new Error('Team settings request failed');
  return response.json() as Promise<T>;
}

export const readTeam = () => request<TeamSettings>(endpoint);
export const writeTeam = (team: TeamSettings) => request<TeamSettings>(endpoint, 'PUT', team);
export const readCodexTeam = () => request<TeamRoster>(endpoint + '/codex', 'GET');
export const readCodexTeamModels = () => request<ChatModelCatalog>('/api/bitbuddies/codex/effort', 'POST', { project: '.' });

const claudeLevels = ['low', 'medium', 'high'];
const fullClaudeLevels = [...claudeLevels, 'xhigh', 'max'];
export const TEAM_FIXED_CATALOGS: Partial<Record<Provider, NonNullable<ChatModelCatalog['models']>>> = {
  claude: [
    { id: 'haiku', label: 'Haiku', levels: claudeLevels },
    { id: 'sonnet', label: 'Sonnet', levels: fullClaudeLevels },
    { id: 'opus', label: 'Opus', levels: fullClaudeLevels },
  ],
  antigravity: [
    { id: 'flash', label: 'Gemini Flash', levels: [] },
    { id: 'pro', label: 'Gemini Pro', levels: [] },
  ],
};

export function withTeamChoice(team: TeamSettings, provider: Provider, role: TeamRole, choice?: TeamChoice): TeamSettings {
  const roster = { ...team.mappings[provider] };
  if (choice) roster[role] = choice;
  else delete roster[role];
  const mappings = { ...team.mappings };
  if (Object.keys(roster).length) mappings[provider] = roster;
  else delete mappings[provider];
  return { ...team, mappings };
}
