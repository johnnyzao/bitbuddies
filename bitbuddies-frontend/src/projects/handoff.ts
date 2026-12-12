import type { Provider } from '../../../shared/types';

export interface TaskDraft {
  project: string;
  engine: Provider;
  text: string;
  taskKey: string;
  startedAt?: number;
}

const key = 'bitbuddies:project-draft';
export const receiptKey = 'bitbuddies:project-receipt';

export function reviewTask(draft: TaskDraft): boolean {
  const tab = window.open('about:blank', '_blank');
  if (!tab) return false;
  try {
    tab.sessionStorage.setItem(key, JSON.stringify(draft));
    tab.opener = null;
    tab.location.replace('/?view=chat&new=1&task=1');
    return true;
  } catch {
    tab.close();
    return false;
  }
}

// A draft never starts an agent. The existing composer owns sending, permissions and model choice.
export function takeTaskDraft(): TaskDraft | undefined {
  try {
    const raw = sessionStorage.getItem(key);
    sessionStorage.removeItem(key);
    if (!raw) return;
    const draft: TaskDraft = JSON.parse(raw);
    if (
      typeof draft.project === 'string' &&
      typeof draft.text === 'string' &&
      draft.text.length <= 8000 &&
      typeof draft.taskKey === 'string' &&
      ['codex', 'claude', 'antigravity'].includes(draft.engine)
    )
      return draft;
  } catch {
    /* An ordinary new chat remains usable if storage is disabled. */
  }
}

export function recordLaunch(draft: TaskDraft, agent?: string): void {
  try {
    const data = JSON.stringify({
      taskKey: draft.taskKey,
      engine: draft.engine,
      agent,
      at: draft.startedAt ?? Date.now(),
    });
    localStorage.setItem(receiptKey + ':' + draft.taskKey, data);
  } catch {
    /* Sending succeeded even if the browser cannot store a shortcut. */
  }
}
