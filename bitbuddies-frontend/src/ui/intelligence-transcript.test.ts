import { expect, it } from 'vitest';
import type { IntelligenceRun } from '../../../shared/intelligence';
import { intelligenceTranscript } from './intelligence-transcript';

it('keeps the public chat independent of seat changes and private assignments', () => {
  const run: IntelligenceRun = {
    id: 'table', project: 'fixture', leader: 0, busy: false, failed: false, revision: 3,
    members: [{ seat: 0, agentId: 'original', phase: 'ready', engine: 'codex',
      character: { seed: 1, name: 'First', look: 'f' } }],
    events: [
      { id: 1, at: 1, from: null, to: 0, kind: 'chat', text: 'Question' },
      { id: 2, at: 2, from: 0, to: 1, kind: 'team', text: 'Internal assignment' },
      { id: 3, at: 3, from: 0, to: null, kind: 'chat', text: 'Answer' },
    ],
  };
  const chat = intelligenceTranscript(run);
  expect(chat.map(row => [row.kind, row.id])).toEqual([['user', 'table:1'], ['assistant', 'table:3']]);
  run.members[0].agentId = 'successor';
  run.members[0].character = { seed: 2, name: 'Next', look: 'm' };
  expect(intelligenceTranscript(run)).toEqual(chat);
});
