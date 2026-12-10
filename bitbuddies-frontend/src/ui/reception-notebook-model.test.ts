import { describe, expect, it } from 'vitest';
import type { AgentInfo } from '../../../shared/types';
import { formatNotebookDay, nextReceptionDecision, notebookSections, shiftNotebookDay, type ReceptionNote } from './reception-notebook-model';

const day = '2026-12-10';
const base: ReceptionNote = { id: 'a', area: 'Exportação', text: 'Corrigida a exportação.', account: 'a', sessionId: 's', project: '', at: 1, day, excluded: false };

describe('reception notebook attention', () => {
  it('routes to the oldest valid request or waiting session without surfacing hidden or closed sessions', () => {
    const agent: AgentInfo = {
      id: 'codex:abc', kind: 'main', roomId: 'a', name: 'Codex', look: 'm', role: '', sessionId: 'abc', account: 'dev',
      status: 'idle', recent: [], tasks: [], startedAt: 5, lastEventAt: 0, statusSince: 5,
      stats: { toolCalls: 0, tokensIn: 0, tokensOut: 0, subagents: 0 }, seed: 1,
      permission: { id: 'p', createdAt: 10, expiresAt: 30, tool: 'Bash', title: '', text: '', icon: '' },
    };
    const waiting: AgentInfo = { ...agent, id: 'waiting', status: 'waiting', statusSince: 15, permission: undefined };
    const done: AgentInfo = { ...agent, id: 'done', status: 'done' };
    const agents = [waiting, done, agent];
    expect(nextReceptionDecision(agents, 25, [])).toEqual({ agent, route: 'request' });
    expect(nextReceptionDecision(agents, 30, [])).toEqual({ agent: waiting, route: 'session' });
    expect(nextReceptionDecision(agents, 25, ['dev'])).toBeUndefined();
  });
});

describe('reception notebook summary', () => {
  it('shows one copy-ready result while keeping the original notes available for review', () => {
    const first = { ...base, area: 'Export', text: 'Fixed the export' };
    const duplicate = { ...first, id: 'repeated', text: 'Fixed the export.' };
    const [section] = notebookSections([first, duplicate]);
    expect(section).toEqual({ label: 'Export', results: [{ text: 'Fixed the export.', notes: [first, duplicate] }] });
    expect(formatNotebookDay(day, [first, duplicate])).toBe('quinta-feira: Export: Fixed the export.');
  });
  it('groups the selected day by area and omits exact repetitions and excluded notes', () => {
    expect(formatNotebookDay(day, [base,
      { ...base, id: 'copy', area: 'exportação', text: 'Corrigida a exportação' },
      { ...base, id: 'independent', text: 'Adicionado um filtro' },
      { ...base, id: 'moved', day: shiftNotebookDay(day, 1), text: 'Corrigido o formato' },
      { ...base, id: 'hidden', text: 'Nota excluída', excluded: true },
      { ...base, id: 'six', area: 'Perfil', text: 'Adicionado reset' },
    ])).toBe('quinta-feira: Exportação: Corrigida a exportação. Adicionado um filtro. + Perfil: Adicionado reset.');
  });
  it('distinguishes areas with the same name in different projects', () => {
    const notes = [{ ...base, project: 'Loja' }, { ...base, id: 'b', project: 'Formação' }];
    expect(formatNotebookDay(day, notes)).toBe('quinta-feira: Loja / Exportação: Corrigida a exportação. + Formação / Exportação: Corrigida a exportação.');
  });
  it('moves an individual result across a year boundary without including it twice', () => {
    const moved = { ...base, day: shiftNotebookDay('2026-12-31', 1) };
    expect(moved.day).toBe('2027-01-01');
    expect(formatNotebookDay('2026-12-31', [moved])).toBe('');
    expect(formatNotebookDay('2027-01-01', [moved])).toContain('sexta-feira: Exportação:');
  });
});
