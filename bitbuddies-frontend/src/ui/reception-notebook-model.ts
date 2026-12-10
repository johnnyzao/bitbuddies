import type { AgentInfo } from '../../../shared/types';

type ReceptionDecision = { agent: AgentInfo; route: 'request' | 'session' };

export function nextReceptionDecision(agents: readonly AgentInfo[], now: number, hidden: readonly string[]): ReceptionDecision | undefined {
  const excluded = new Set(hidden);
  let next: ReceptionDecision | undefined;
  let oldest = Infinity;
  for (const agent of agents) {
    if (excluded.has(agent.account) || agent.status === 'offline' || agent.status === 'done') continue;
    const request = agent.permission && agent.permission.expiresAt > now ? agent.permission : undefined;
    if (!request && agent.status !== 'waiting') continue;
    const since = request?.createdAt ?? agent.statusSince;
    if (since >= oldest) continue;
    oldest = since;
    next = { agent, route: request ? 'request' : 'session' };
  }
  return next;
}

export interface ReceptionNote {
  id: string;
  area: string;
  text: string;
  account: string;
  sessionId: string;
  project: string;
  at: number;
  day?: string | null;
  excluded: boolean;
}

export function localNotebookDay(date: Date, plus = 0): string {
  const local = new Date(date.getTime());
  local.setDate(local.getDate() + plus);
  return [local.getFullYear(), local.getMonth() + 1, local.getDate()]
    .map((part, index) => String(part).padStart(index === 0 ? 4 : 2, '0')).join('-');
}

export function notebookDay(note: ReceptionNote): string {
  return note.day || localNotebookDay(new Date(note.at));
}

export function shiftNotebookDay(day: string, days: number): string {
  return localNotebookDay(new Date(day + 'T12:00:00'), days);
}

type NotebookResult = { text: string; notes: ReceptionNote[] };

export function notebookSections(notes: readonly ReceptionNote[]) {
  const grouped = new Map<string, { area: string; areaKey: string; project: string; results: Map<string, NotebookResult> }>();
  const projectsByArea = new Map<string, Set<string>>();
  for (const note of notes) {
    const area = note.area.trim();
    const areaKey = area.toLocaleLowerCase('pt-PT');
    const project = note.project.trim();
    const key = JSON.stringify([areaKey, project]);
    if (!projectsByArea.has(areaKey)) projectsByArea.set(areaKey, new Set());
    projectsByArea.get(areaKey)!.add(project);
    if (!grouped.has(key)) grouped.set(key, { area, areaKey, project, results: new Map() });
    const text = note.text.trim();
    const normalized = text.replace(/[.!?]+$/, '').trim().toLocaleLowerCase('pt-PT');
    if (!normalized) continue;
    const results = grouped.get(key)!.results;
    const existing = results.get(normalized);
    if (existing) existing.notes.push(note);
    else results.set(normalized, { text: /[.!?]$/.test(text) ? text : `${text}.`, notes: [note] });
  }
  return [...grouped.values()].filter(group => group.results.size).map(({ area, areaKey, project, results }) => {
    const label = project && projectsByArea.get(areaKey)!.size > 1 ? `${project} / ${area}` : area;
    return { label, results: [...results.values()] };
  });
}

export function formatNotebookDay(day: string, notes: readonly ReceptionNote[]): string {
  const sections = notebookSections(notes.filter(note => !note.excluded && notebookDay(note) === day));
  if (!sections.length) return '';
  const weekday = new Date(day + 'T12:00:00').toLocaleDateString('pt-PT', { weekday: 'long' });
  const blocks = sections.map(({ label, results }) => `${label}: ${results.map(result => result.text).join(' ')}`);
  return `${weekday}: ${blocks.join(' + ')}`;
}
