import { describe, expect, it } from 'vitest';
import { replaySessions, type ReplayActor, type ReplayArchive } from './session-replay-model';

const codex = { id: 'codex:thread-1', project: 'BitBuddies', provider: 'Codex' };
const claude = { id: 'claude-2:thread-1', project: 'BitBuddies', provider: 'Claude Code', account: 'Claude Code 2' };
const hidden = { ...claude, id: 'claude:hidden', project: 'Reservado' };
const time = '2026-12-01T10:00:00Z';
const activity = (kind: string, offset: number, part?: number) => ({ kind, offset, part, time });
const item = (session: ReplayActor, event: ReturnType<typeof activity>, sequence: number, intervention?: string) =>
  ({ session, event, sequence, intervention });

describe('replaySessions', () => {
  it('joins file to recent read and saves profiles, bookmarks and log order', () => {
    const question = activity('Question for the user', 10, 1);
    const archive: ReplayArchive = {
      ready: true,
      projects: [{ id: 'BitBuddies', visible: true }, { id: 'Reservado', visible: false }],
      recent: [{ ...codex, activity: [question, activity('Approval confirmed', 19),
        { ...activity('Turn completed', 46), time: '2026-12-01T10:15:00Z' }] }],
      journal: [
        item(codex, activity('Approval confirmed', 19), 1, 'request-id'),
        item(codex, question, 2),
        item(codex, activity('Agent response', 10), 3),
        item(claude, activity('Command failed', 19), 4),
        item(hidden, activity('Request received', 22), 5),
        item(codex, { ...activity('Invalid', 23), time: 'invalid' }, 6),
        item(claude, activity('Approval denied', 19), 7),
      ],
    };

    const result = replaySessions(archive);
    expect(result.map(session => session.actor.id)).toEqual([codex.id, claude.id]);
    expect(result[0].events.map(({ kind, confirmed }) => [kind, confirmed])).toEqual([
      ['Agent response', false], ['Question for the user', false],
      ['Approval confirmed', true], ['Turn completed', false],
    ]);
    expect(result[0].events[2]).not.toHaveProperty('intervention');
    expect(result[1].events.map(event => event.kind)).toEqual(['Approval denied']);
  });

  it('plays previous records without file or intervention markers', () => {
    const event = activity('Request received', 10);
    const result = replaySessions({ ready: true, projects: [], recent: [{ ...claude, activity: [event] }] });
    expect(result).toEqual([{ actor: claude, events: [{ ...event, at: Date.parse(time), confirmed: false }] }]);
  });
});
