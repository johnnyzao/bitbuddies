import type { AccountInfo, AgentInfo, FeedItem, TaskItem } from '../../../shared/types';
import { accountsOf, sortByUrgency } from './model';

type RoomTask = { task: TaskItem; owner: string; key: string };
const feedLimit = 15;

/** Project a room in one pass so task ownership and the displayed totals cannot diverge. */
export function roomDetails(id: string, roster: readonly AgentInfo[], accounts: readonly AccountInfo[], feed: readonly FeedItem[]) {
  const people: AgentInfo[] = [];
  const tasks: RoomTask[] = [];
  const progress = { completed: 0, inProgress: 0, total: 0 };
  for (const actor of roster) {
    if (actor.roomId !== id) continue;
    people.push(actor);
    for (const task of actor.tasks) {
      progress.total++;
      if (task.status === 'completed') progress.completed++;
      if (task.status === 'in_progress') progress.inProgress++;
      tasks.push({ task, owner: actor.name, key: actor.id + '#' + task.id });
    }
  }
  const activity: FeedItem[] = [];
  for (let index = feed.length - 1; index >= 0 && activity.length < feedLimit; index--) {
    if (feed[index].roomId === id) activity.push(feed[index]);
  }
  return { agents: sortByUrgency(people), accounts: accountsOf(people, accounts), tasks, progress, activity };
}
