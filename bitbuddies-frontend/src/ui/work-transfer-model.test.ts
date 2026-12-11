import { describe, expect, it } from 'vitest';
import type { AgentInfo, Provider } from '../../../shared/types';
import { DEFAULT_PREFS, sanitizePrefs } from './prefs';
import { dueForTransfer, transferExcerpt, transferKey } from './work-transfer-model';

const source = (provider: Provider): AgentInfo => ({
  id: 'a', sessionId: 'session', kind: 'main', name: 'Source', look: 'f', role: '', account: 'account', roomId: 'project',
  startedAt: 0, lastEventAt: 0, statusSince: 0, status: 'working', recent: [], tasks: [], seed: 1, provider,
  stats: { toolCalls: 7, subagents: 0, tokensIn: 4_980_000, tokensOut: 20_000 },
});

describe('work transfer', () => {
  it('uses the accumulated threshold for every engine, not its context size or its plan', () => {
    for (const provider of ['codex', 'claude', 'antigravity'] as const) {
      const agent = { ...source(provider), context: { used: 100, limit: 500, measuredAt: 0 } };
      expect(dueForTransfer(agent, '/project', DEFAULT_PREFS.workTransferTokens)).toBe(true);
      expect(dueForTransfer({ ...agent, stats: { ...agent.stats, tokensOut: 19_999 } }, '/project', DEFAULT_PREFS.workTransferTokens)).toBe(false);
      expect(dueForTransfer({ ...agent, projectInferred: true }, '/project', 1)).toBe(false);
      expect(dueForTransfer({ ...agent, status: 'offline' }, '/project', 1)).toBe(false);
    }
  });

  it('keeps decisions separate across engines, accounts, sessions and demos', () => {
    const agent = source('codex');
    const keys = [transferKey(agent, false), transferKey(agent, true), transferKey({ ...agent, account: 'b' }, false),
      transferKey({ ...agent, sessionId: 'later' }, false), transferKey(source('claude'), false)];
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('prefills only the latest user and assistant dialogue', () => {
    expect(transferExcerpt([
      { kind: 'assistant', id: '1', at: 1, text: 'Old reply' },
      { kind: 'user', id: '2', at: 2, text: 'Request' },
      { kind: 'thinking', id: '3', at: 3, text: 'Private reasoning' },
      { kind: 'assistant', id: '4', at: 4, text: 'Result' },
      { kind: 'tool', id: '5', at: 5, title: 'Tool', tool: 'test', input: 'Tool argument' },
    ])).toEqual({ request: 'Request', reply: 'Result' });
  });

  it('defaults to five million while preserving a saved threshold', () => {
    expect(DEFAULT_PREFS.workTransferTokens).toBe(5_000_000);
    expect(sanitizePrefs({}).workTransferTokens).toBe(5_000_000);
    expect(sanitizePrefs({ workTransferTokens: 400_000 }).workTransferTokens).toBe(400_000);
    expect(sanitizePrefs({ workTransferTokens: -10 }).workTransferTokens).toBe(5_000_000);
  });
});
