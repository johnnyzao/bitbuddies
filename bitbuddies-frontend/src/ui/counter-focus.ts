import type { AgentInfo } from '../../../shared/types';
import { waitingAgents } from './model';
import { nextPermissionAgent } from './permission';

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

export function waitingTarget(agents: readonly AgentInfo[], selected?: string): { id: string; permission: boolean } | undefined {
  const prompt = nextPermissionAgent(agents, selected);
  if (prompt) return { id: prompt.id, permission: true };
  const waiting = waitingAgents(agents)[0];
  return waiting && { id: waiting.id, permission: false };
}
