import type { GitHubEvent } from '../github';
import { tr } from '../i18n';

interface DemoRepository {
  alarm: boolean;
  branch?: string;
  pr: number;
}

const workflows = () => ['CI', 'build-test', tr("Tests"), tr("Lint and types"), 'Deploy'];

export function demoGitHubEvent(draw: () => number, repository: DemoRepository): GitHubEvent {
  const branch = repository.branch ?? 'main';
  const pipeline = workflows()[Math.floor(draw() * 5)];
  const green: GitHubEvent = { kind: 'ci_passed', workflow: pipeline, branch };
  if (repository.alarm && draw() < 0.75) return green;

  const handlers: ReadonlyArray<readonly [number, () => GitHubEvent]> = [
    [32, () => ({ kind: 'pr_opened', number: repository.pr })],
    [58, () => ({ kind: 'pr_merged', number: Math.max(1, repository.pr - (1 + Math.floor(draw() * 3))) })],
    [84, () => ({ kind: 'ci_failed', workflow: pipeline, branch })],
    [92, () => green],
  ];
  const sample = draw() * 100;
  const handler = handlers.find(([limit]) => sample < limit);
  if (handler) return handler[1]();
  const version = [1 + Math.floor(draw() * 3), Math.floor(draw() * 10), Math.floor(draw() * 10)];
  return { kind: 'release', tag: 'v' + version.join('.') };
}
