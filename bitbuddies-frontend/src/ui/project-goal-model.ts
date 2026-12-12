import type { DeliveryInfo } from '../../../shared/types';

export interface GoalSource { id: string; account: string; label: string }
export interface GoalResult extends GoalSource { revision: string; outcome: 'passed' | 'failed' }
export interface GoalCheck { label: string; result?: GoalResult }
export interface ProjectGoal { path: string; room: string; account: string; title: string; revision: string; recommendation?: GoalSource; checks: GoalCheck[] }

export function goalProjectKey(path: string): string {
  const clean = path.trim().replace(/\\/g, '/').replace(/\/+$/, '');
  return /^([a-z]:\/|\/\/)/i.test(clean) ? clean.toLowerCase() : clean;
}

export function goalCheckState(goal: ProjectGoal, check: GoalCheck, hidden: readonly string[]): 'pending' | 'different' | 'passed' | 'failed' {
  const result = check.result;
  if (!result || hidden.includes(result.account)) return 'pending';
  return result.revision === goal.revision ? result.outcome : 'different';
}

export function projectEvidence(goal: ProjectGoal, deliveries: readonly DeliveryInfo[], hidden: readonly string[]) {
  const sources = [goal.recommendation, ...goal.checks.map(check => check.result)];
  const matched = new Map<string, Pick<DeliveryInfo, 'sessionId' | 'provider'>>();
  for (const source of sources) {
    if (!source || hidden.includes(source.account)) continue;
    const entries = deliveries.filter(row => row.id === source.id);
    if (entries.length === 1 && entries[0].account === source.account && entries[0].sessionId
      && goalProjectKey(entries[0].project ?? '') === goalProjectKey(goal.path)) {
      matched.set(evidenceKey(source), { sessionId: entries[0].sessionId, provider: entries[0].provider });
    }
  }
  return matched;
}

export const evidenceKey = (source: GoalSource) => JSON.stringify([source.account, source.id]);

export function goalProgress(goal: ProjectGoal, hidden: readonly string[], evidence?: ReturnType<typeof projectEvidence>) {
  const items = goal.checks.map((check, index) => {
    const status = goalCheckState(goal, check, hidden);
    const missing = status !== 'pending' && !!evidence && !evidence.has(evidenceKey(check.result!));
    return { check, index, status, missing };
  });
  const verified = items.filter(row => !row.missing && row.status === 'passed').length;
  const rank = { failed: 0, different: 1, pending: 2, passed: 3 };
  const order = (row: typeof items[number]) => row.missing ? 2 : rank[row.status];
  return { verified, items: items.sort((a, b) => order(a) - order(b)) };
}

const text = (value: unknown, length: number): string => typeof value === 'string' ? value.trim().slice(0, length) : '';
const object = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const source = (value: unknown): GoalSource | undefined => {
  const raw = object(value);
  const id = text(raw.id, 180), account = text(raw.account, 180), label = text(raw.label, 260);
  if (id && account && label) return { id, account, label };
};

export function readProjectGoals(value: unknown): ProjectGoal[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 100).flatMap(entry => {
    const raw = object(entry);
    const path = goalProjectKey(text(raw.path, 2000)), room = text(raw.room, 180), account = text(raw.account, 180);
    const title = text(raw.title, 180), revision = text(raw.revision, 140);
    if (!path || !room || !account || !title || !revision || !Array.isArray(raw.checks)) return [];
    const checks: GoalCheck[] = raw.checks.slice(0, 12).flatMap(value => {
      const item = object(value);
      const label = text(item.label, 180);
      if (!label) return [];
      const result = object(item.result), proof = source(result), tested = text(result.revision, 140);
      const outcome = result.outcome;
      return [{ label, result: proof && tested && (outcome === 'passed' || outcome === 'failed') ? { ...proof, revision: tested, outcome } : undefined }];
    });
    return checks.length ? [{ path, room, account, title, revision, checks, recommendation: source(raw.recommendation) }] : [];
  });
}
