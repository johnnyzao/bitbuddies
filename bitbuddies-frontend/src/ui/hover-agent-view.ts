import { tr } from '../../../shared/i18n';
import type { AgentInfo } from '../../../shared/types';
import { formatDuration } from './format';
import { activityFallback, currentAgentActivity, shellStage, shellWaitIn, statusLabel } from './model';

export function hoverAgent(agent: AgentInfo, neighbours: readonly AgentInfo[], now: number) {
  const command = shellWaitIn(agent, neighbours, now);
  const status = command ? 'shell' as const : agent.status;
  const stage = command ? shellStage(now - command.since) : undefined;
  const duration = now - agent.statusSince;
  const name = statusLabel(status);
  const reason = agent.status === 'waiting' && agent.waitingFor;
  const phase = reason ? `${statusLabel(agent.status)}: ${reason}` : name + (agent.kind === 'sub' ? ` · ${agent.role}` : '');
  return {
    status, phase, command, title: agent.title?.trim() ?? '',
    activity: currentAgentActivity(agent), fallback: status === 'idle' ? activityFallback(agent) : undefined,
    since: agent.statusSince && duration >= 60_000 ? tr("{0} ago", [formatDuration(duration)]) : '',
    mood: stage ? `${stage.emoji} ${stage.text}` : '',
  };
}

type Point = { x: number; y: number };
type Box = { width: number; height: number };

export function hoverCoordinates(anchor: Point, card: Box, viewport: Box): Point {
  const chromeMargin = 8;
  const rightEdge = Math.max(chromeMargin, viewport.width - card.width - chromeMargin);
  const bottomEdge = Math.max(chromeMargin, viewport.height - card.height - chromeMargin);
  const limit = (candidate: number, last: number) => Math.round(Math.max(chromeMargin, Math.min(last, candidate)));
  const aboveHead = anchor.y - card.height - 10;
  const underFeet = anchor.y + 46;
  const clearOfHeader = aboveHead >= 72;
  const preferred = clearOfHeader || (underFeet > bottomEdge && aboveHead >= chromeMargin) ? aboveHead : underFeet;
  return { x: limit(anchor.x - card.width / 2, rightEdge), y: limit(preferred, bottomEdge) };
}
