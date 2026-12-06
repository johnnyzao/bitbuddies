import { describe, expect, it } from 'vitest';
import { MESSAGE_MAX } from '../../../shared/messages';
import type { AgentInfo, OfficeSnapshot, TerminalEntry } from '../../../shared/types';
import {
  buildDispatchPrompt,
  buildSynthesisPrompt,
  collectParticipants,
  extractLatestAssistantReply,
} from './intelligence-center-model';

function agent(id: string, overrides: Partial<AgentInfo> = {}): AgentInfo {
  return {
    id,
    sessionId: id,
    name: id,
    kind: 'main',
    account: '.claude',
    provider: 'claude',
    roomId: 'room-a',
    status: 'idle',
    statusSince: 1_000,
    startedAt: 1_000,
    lastEventAt: 1_000,
    role: 'Developer',
    seed: 1,
    look: 'f',
    canMessage: true,
    recent: [],
    tasks: [],
    stats: { toolCalls: 0, tokensIn: 0, tokensOut: 0, subagents: 0 },
    ...overrides,
  };
}

function snapshot(agents: AgentInfo[]): OfficeSnapshot {
  return {
    rev: 1,
    serverTime: 2_000,
    accounts: [],
    rooms: [
      { id: 'room-a', name: 'api-payments', path: '/api-payments', slot: 0, seed: 1, createdAt: 1_000 },
      { id: 'room-b', name: 'web-store', path: '/web-store', slot: 2, seed: 2, createdAt: 1_000 },
    ],
    agents,
    meta: { demo: false, messages: true, sources: [], startedAt: 1_000, version: '1.0.0' },
  };
}

describe('intelligence-center-model', () => {
  it('collects active main agents and marks availability from composerMode', () => {
    const snap = snapshot([
      agent('offline-1', { status: 'offline' }),
      agent('sub-1', { kind: 'sub' }),
      agent('codex-1', { name: 'Crisóstomo', provider: 'codex', roomId: 'room-b' }),
      agent('claude-1', { name: 'Urraca', provider: 'claude', roomId: 'room-a' }),
    ]);
    const list = collectParticipants(snap, { enabled: true, local: true, replaying: false });
    expect(list.map(item => item.id)).toEqual(['claude-1', 'codex-1']);
    expect(list.every(item => item.canReceive)).toBe(true);
    expect(list[0].projectName).toBe('api-payments');
    expect(list[1].projectName).toBe('web-store');
  });

  it('marks agents unavailable when messaging is disabled or remote', () => {
    const snap = snapshot([agent('claude-1', { name: 'Urraca' })]);
    const list = collectParticipants(snap, { enabled: true, local: false, replaying: false });
    expect(list).toHaveLength(1);
    expect(list[0].canReceive).toBe(false);
    expect(list[0].unavailableReason).toBeTruthy();
  });

  it('builds role-aware dispatch prompts within MESSAGE_MAX', () => {
    const snap = snapshot([
      agent('a1', { name: 'Urraca', roomId: 'room-a' }),
      agent('a2', { name: 'Crisóstomo', roomId: 'room-b' }),
    ]);
    const participants = collectParticipants(snap, { enabled: true, local: true, replaying: false });
    const coordPrompt = buildDispatchPrompt({
      mode: 'council',
      prompt: 'Should we adopt passkeys this quarter?',
      recipient: participants[0],
      coordinator: participants[0],
      participants,
    });
    const peerPrompt = buildDispatchPrompt({
      mode: 'council',
      prompt: 'Should we adopt passkeys this quarter?',
      recipient: participants[1],
      coordinator: participants[0],
      participants,
    });
    expect(coordPrompt).toContain('Coordinator');
    expect(peerPrompt).toContain('Participant');
    expect(coordPrompt).toContain('Should we adopt passkeys this quarter?');
    expect(coordPrompt.length).toBeLessThanOrEqual(MESSAGE_MAX);
  });

  it('builds a synthesis prompt that fits MESSAGE_MAX even with long replies', () => {
    const snap = snapshot([agent('a1', { name: 'Urraca', roomId: 'room-a' })]);
    const [coordinator] = collectParticipants(snap, { enabled: true, local: true, replaying: false });
    const text = buildSynthesisPrompt({
      mode: 'split',
      originalPrompt: 'Ship MB WAY checkout',
      coordinator,
      replies: [
        { agentName: 'Urraca', projectName: 'api-payments', text: 'A'.repeat(3000) },
        { agentName: 'Crisóstomo', projectName: 'web-store', text: 'B'.repeat(3000) },
      ],
    });
    expect(text).toContain('Urraca (api-payments)');
    expect(text).toContain('Crisóstomo (web-store)');
    expect(text.length).toBeLessThanOrEqual(MESSAGE_MAX);
  });

  it('extracts only assistant replies produced after the dispatch timestamp', () => {
    const entries: TerminalEntry[] = [
      { kind: 'assistant', id: 'old', at: 900, text: 'Old reply' },
      { kind: 'user', id: 'u1', at: 1000, text: 'Prompt' },
      { kind: 'assistant', id: 'new-1', at: 1200, text: 'First answer' },
      { kind: 'assistant', id: 'new-2', at: 1500, text: 'Final answer' },
    ];
    expect(extractLatestAssistantReply(entries, 1000)).toEqual({
      entryId: 'new-2',
      text: 'Final answer',
      at: 1500,
    });
    expect(extractLatestAssistantReply(entries, 2000)).toBeUndefined();
  });
});
