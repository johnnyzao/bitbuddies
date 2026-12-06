import { tr } from '../../../shared/i18n';
import { MESSAGE_MAX } from '../../../shared/messages';
import type { AgentInfo, OfficeSnapshot, OutboxStatus, Provider, TerminalEntry } from '../../../shared/types';
import { composerMode, type ComposerEnv } from './composer-model';
import { providerOf } from './provider';

export type IntelligenceMode = 'split' | 'council' | 'cross_review';

export interface IntelligenceParticipant {
  id: string;
  agent: AgentInfo;
  projectName: string;
  provider: Provider;
  canReceive: boolean;
  unavailableReason?: string;
}

export interface AgentReplySnapshot {
  entryId: string;
  text: string;
  at: number;
}

export interface DispatchReceipt {
  agentId: string;
  agentName: string;
  projectName: string;
  messageId?: string;
  status: 'sending' | OutboxStatus;
  error?: string;
  updatedAt: number;
}

export type IntelligenceThreadItem =
  | {
    id: string;
    kind: 'dispatch';
    at: number;
    mode: IntelligenceMode;
    prompt: string;
    coordinatorName: string;
    recipientCount: number;
  }
  | {
    id: string;
    kind: 'delivery';
    at: number;
    agentId: string;
    agentName: string;
    projectName: string;
    status: 'delivered' | 'failed';
    detail: string;
  }
  | {
    id: string;
    kind: 'reply';
    at: number;
    agentId: string;
    agentName: string;
    projectName: string;
    text: string;
    isCoordinator: boolean;
  }
  | {
    id: string;
    kind: 'synthesis_request';
    at: number;
    coordinatorId: string;
    coordinatorName: string;
    replyCount: number;
  };

export const INTELLIGENCE_MODES: readonly IntelligenceMode[] = ['split', 'council', 'cross_review'];

export function modeLabel(mode: IntelligenceMode): string {
  if (mode === 'council') return tr('Council');
  if (mode === 'cross_review') return tr('Cross-review');
  return tr('Split tasks');
}

export function modeDescription(mode: IntelligenceMode): string {
  if (mode === 'council') {
    return tr('Each agent shares a position from its project; the coordinator consolidates trade-offs and open decisions.');
  }
  if (mode === 'cross_review') {
    return tr('Each agent reviews the work from its project angle; the coordinator gathers findings and verification gaps.');
  }
  return tr('Each agent takes the slice that belongs to its project; the coordinator aligns dependencies and summarizes.');
}

export function collectParticipants(
  snapshot: OfficeSnapshot | null,
  availability: ComposerEnv,
): IntelligenceParticipant[] {
  if (!snapshot) return [];
  const rooms = new Map(snapshot.rooms.map(room => [room.id, room.name]));
  return snapshot.agents
    .filter(agent => agent.kind === 'main' && agent.status !== 'offline' && agent.status !== 'done')
    .map(agent => {
      const mode = composerMode(agent, availability);
      const canReceive = mode.kind === 'ready';
      return {
        id: agent.id,
        agent,
        projectName: rooms.get(agent.roomId) ?? agent.roomId,
        provider: providerOf(agent),
        canReceive,
        unavailableReason: canReceive ? undefined : mode.text,
      };
    })
    .sort((left, right) => {
      if (left.canReceive !== right.canReceive) return left.canReceive ? -1 : 1;
      const byProject = left.projectName.localeCompare(right.projectName);
      if (byProject !== 0) return byProject;
      return left.agent.name.localeCompare(right.agent.name);
    });
}

function clampPrompt(text: string): string {
  const normalized = text.trim();
  if (normalized.length <= MESSAGE_MAX) return normalized;
  return `${normalized.slice(0, MESSAGE_MAX - 1).trimEnd()}…`;
}

export function buildDispatchPrompt(input: {
  mode: IntelligenceMode;
  prompt: string;
  recipient: IntelligenceParticipant;
  coordinator: IntelligenceParticipant;
  participants: readonly IntelligenceParticipant[];
}): string {
  const { mode, prompt, recipient, coordinator, participants } = input;
  const roster = participants
    .map(item => `${item.agent.name} (${item.projectName})${item.id === coordinator.id ? ` [${tr('Coordinator')}]` : ''}`)
    .join(', ');
  const isCoordinator = recipient.id === coordinator.id;
  const roleLine = isCoordinator
    ? tr('Your role: Coordinator ({0}). Define the plan for your project and be ready to synthesize the team replies.', [recipient.projectName])
    : tr('Your role: Participant ({0}). Focus on what belongs to your project and note any dependencies or open decisions.', [recipient.projectName]);

  const lines = [
    `[${tr('Intelligence Center')} · ${modeLabel(mode)}]`,
    tr('Participants: {0}', [roster]),
    roleLine,
    '',
    prompt.trim(),
  ];
  return clampPrompt(lines.join('\n'));
}

export function buildSynthesisPrompt(input: {
  mode: IntelligenceMode;
  originalPrompt: string;
  coordinator: IntelligenceParticipant;
  replies: readonly { agentName: string; projectName: string; text: string }[];
}): string {
  const { mode, originalPrompt, replies } = input;
  const header = [
    `[${tr('Intelligence Center')} · ${tr('Synthesis')} · ${modeLabel(mode)}]`,
    tr('Original request: {0}', [originalPrompt.trim()]),
    '',
    tr('Replies collected from the participating agents:'),
  ];
  const footer = [
    '',
    tr('Please produce a concise synthesis with: 1) Result per project, 2) What remains to verify, and 3) Decisions for the user.'),
  ];
  const baseLength = header.join('\n').length + footer.join('\n').length + 4;
  const budget = Math.max(200, MESSAGE_MAX - baseLength);
  const perReply = Math.max(120, Math.floor(budget / Math.max(1, replies.length)));
  const body = replies.map(reply => {
    const snippet = reply.text.trim().replace(/\s+/g, ' ');
    const clipped = snippet.length > perReply ? `${snippet.slice(0, perReply - 1).trimEnd()}…` : snippet;
    return `- ${reply.agentName} (${reply.projectName}): ${clipped}`;
  });
  return clampPrompt([...header, ...body, ...footer].join('\n'));
}

export function extractLatestAssistantReply(
  entries: readonly TerminalEntry[],
  since: number,
): AgentReplySnapshot | undefined {
  let latest: AgentReplySnapshot | undefined;
  for (const entry of entries) {
    if (entry.kind !== 'assistant') continue;
    const text = entry.text.trim();
    if (!text) continue;
    if (entry.at < since) continue;
    if (!latest || entry.at >= latest.at) {
      latest = { entryId: entry.id, text, at: entry.at };
    }
  }
  return latest;
}
