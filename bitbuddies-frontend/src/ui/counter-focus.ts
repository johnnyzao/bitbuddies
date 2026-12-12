import type { AgentInfo } from '../../../shared/types';
import { attentionQueue, nextInQueue } from './attention';

/** Navigation belongs to the counter, not to the render order of its button. */
export class ShellFocus {
  private nextOffset = 0;

  clear(): void { this.nextOffset = 0; }

  take(queue: readonly { id: string }[], selected?: string): string | undefined {
    if (queue.length === 0) return;
    const offset = this.nextOffset % queue.length;
    const target = queue[offset].id === selected ? (offset + 1) % queue.length : offset;
    this.nextOffset = target + 1;
    return queue[target].id;
  }
}

export function waitingTarget(agents: readonly AgentInfo[], selected?: string, now = Date.now(), hidden: readonly string[] = [], canAnswer = true): { id: string; permission: boolean } | undefined {
  const { requests, sessions } = attentionQueue(agents, now, hidden, canAnswer);
  const prompt = nextInQueue(requests, selected);
  if (prompt) return { id: prompt.id, permission: true };
  const waiting = nextInQueue(sessions, selected);
  return waiting && { id: waiting.id, permission: false };
}
