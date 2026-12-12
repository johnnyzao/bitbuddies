import type { AgentInfo } from '../../../shared/types';
import { completedReply, hasSeenCompletedReply } from './session-reply';

export class ChatCompletions {
  private previous?: Map<string, string>;

  update(agents: readonly AgentInfo[], hiddenAccounts: readonly string[]) {
    const previous = this.previous;
    const current = new Map<string, string>();
    const unread: AgentInfo[] = [];
    let newReplies = 0;
    for (const agent of agents) {
      const reply = completedReply(agent);
      const last = previous?.get(agent.id);
      if (!reply) {
        if (last !== undefined) current.set(agent.id, last);
        continue;
      }
      const key = JSON.stringify([agent.sessionId, reply.id, reply.at]);
      current.set(agent.id, key);
      if (hiddenAccounts.includes(agent.account) || hasSeenCompletedReply(agent)) continue;
      unread.push(agent);
      if (previous && last !== key) newReplies++;
    }
    this.previous = current;
    unread.sort((a, b) => b.statusSince - a.statusSince || a.name.localeCompare(b.name));
    return { unread, newReplies };
  }
}
