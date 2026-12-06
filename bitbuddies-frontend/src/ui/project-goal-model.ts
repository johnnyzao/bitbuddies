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
