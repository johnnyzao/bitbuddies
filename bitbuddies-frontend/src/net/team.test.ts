import { describe, expect, it } from 'vitest';
import { withTeamChoice, type TeamSettings } from './team';

describe('personal team settings', () => {
  it('updates one role on one engine without changing any other assignment or the saved draft', () => {
    const saved: TeamSettings = { policy: 'manual', mappings: { codex: { explorer: { model: 'gpt-6-luna' } } } };
    const next = withTeamChoice(saved, 'claude', 'worker', { model: 'sonnet', effort: 'high' });
    expect(next).toEqual({ policy: 'manual', mappings: {
      claude: { worker: { model: 'sonnet', effort: 'high' } }, codex: { explorer: { model: 'gpt-6-luna' } },
    } });
    expect(saved.mappings.claude).toBeUndefined();
    expect(withTeamChoice(next, 'claude', 'worker')).toEqual(saved);
  });
});
