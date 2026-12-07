import { describe, expect, it } from 'vitest';
import type { TerminalEntry } from '../../../shared/types';
import { entryKey, isTechnicalRow, parseAppend, parseInit, TerminalLog, type ResultEntry, type ToolEntry } from './terminal-model';
import { itemVisible } from './termtools';

const prompt = (id: string): TerminalEntry => ({ kind: 'user', id, at: 1, text: 'Run the tests' });
const call = (id: string): ToolEntry => ({ kind: 'tool', id, at: 2, tool: 'Bash', title: 'Bash(npm test)' });
const output = (id: string, toolUseId: string): ResultEntry => ({ kind: 'result', id, at: 3, toolUseId, text: 'Passed' });

describe('terminal transcript window', () => {
  it('keeps questions, notices, and messages out of the technical disclosure', () => {
    const log = new TerminalLog();
    const { added } = log.push([
      prompt('prompt'),
      { kind: 'thinking', id: 'thought', at: 1 },
      call('call'),
      output('orphan', 'unknown'),
      { ...call('question'), tool: 'AskUserQuestion' },
      { kind: 'system', id: 'notice', at: 4, text: 'Context compacted' },
      { kind: 'assistant', id: 'reply', at: 5, text: 'Done' },
    ]);
    expect(added.filter(isTechnicalRow).map(row => row.key)).toEqual([
      'thinking:thought', 'tool:call', 'result:orphan',
    ]);
  });

  it('only exposes the latest thinking row until a new event or a reset', () => {
    const log = new TerminalLog();
    const first = { kind: 'thinking', id: 'first', at: 2 } as const;
    const latest = { kind: 'thinking', id: 'latest', at: 3 } as const;
    log.push([first, latest]);
    expect(log.thinkingTail()).toBe('thinking:latest');
    log.push([first]);
    expect(log.thinkingTail()).toBe('thinking:latest');
    log.push([prompt('next')]);
    expect(log.thinkingTail()).toBeUndefined();
    log.reset();
    log.push([latest]);
    log.trim(0);
    expect(log.thinkingTail()).toBeUndefined();
  });

  it('folds a result into a new tool row without moving the row or emitting an update', () => {
    const log = new TerminalLog();
    const tool = call('build');
    const result = output('build', 'build');
    const { added, attached } = log.push([tool, prompt('next'), result]);

    expect(added).toEqual([
      { key: 'tool:build', type: 'tool', tool, result },
      { key: 'user:next', type: 'entry', entry: prompt('next') },
    ]);
    expect(attached).toEqual([]);
    expect([...log.values()]).toEqual(added);
  });

  it('updates a previously displayed tool and leaves further results as separate rows', () => {
    const log = new TerminalLog();
    const tool = call('search');
    const first = { ...output('one', 'search'), error: true };
    const second = output('two', 'search');
    log.push([tool]);

    expect(log.push([first, second])).toEqual({
      added: [{ key: 'result:two', type: 'orphan', result: second }],
      attached: [{ toolKey: 'tool:search', result: first }],
    });
    expect([...log.values()][0]).toEqual({ key: 'tool:search', type: 'tool', tool, result: first });
  });

  it('preserves a result with no preceding tool, even if the tool arrives later in the batch', () => {
    const log = new TerminalLog();
    const result = output('early', 'call');
    const tool = call('call');
    expect(log.push([result, tool, result])).toEqual({
      added: [{ key: 'result:early', type: 'orphan', result }, { key: 'tool:call', type: 'tool', tool }],
      attached: [],
    });
  });

  it('ignores replays of standalone and inline entries until the transcript is reset', () => {
    const log = new TerminalLog();
    const entries = [prompt('p'), call('t'), output('r', 't'), output('extra', 't')];
    const original = log.push([...entries, ...entries]);
    expect(original.added).toHaveLength(3);
    expect(log.push(entries)).toEqual({ added: [], attached: [] });

    log.reset();
    expect([...log.values()]).toEqual([]);
    expect(log.push(entries)).toEqual(original);
  });

  it('evicts the oldest rows and forgets the deduplication keys they owned', () => {
    const log = new TerminalLog();
    const result = output('r', 't');
    log.push([prompt('old'), call('t'), result, prompt('recent')]);

    expect(log.trim(1)).toEqual(['user:old', 'tool:t']);
    expect(log.trim(1)).toEqual([]);
    expect(log.push([result, prompt('recent'), prompt('old')]).added.map((item) => item.key))
      .toEqual(['result:r', 'user:old']);
    expect([...log.values()].map((item) => item.key)).toEqual(['user:recent', 'result:r', 'user:old']);
  });
});

describe('terminal stream frames', () => {
  it('keeps structured Claude questions in every conversation filter', () => {
    const questions = [{ index: 0, question: 'Which color?', options: [{ index: 0, label: 'Blue' }] }];
    const ask = { ...call('question'), tool: 'AskUserQuestion', questions };
    const log = new TerminalLog();
    const { added: [row, ordinary] } = log.push(parseAppend(JSON.stringify([ask, call('build')])));
    if (row.type !== 'tool') throw new Error('Expected the structured question row');
    expect(row.tool.questions).toEqual(questions);
    for (const filter of ['all', 'noTools', 'prompts'] as const) {
      expect(itemVisible(row, filter, new Set())).toBe(true);
    }
    expect(itemVisible(ordinary, 'noTools', new Set())).toBe(false);
  });
  it('keeps recognized entries in order and preserves provider metadata', () => {
    const entries = [
      prompt('prompt'),
      { ...call('command'), tool: 'exec_command', input: 'npm test', inputKind: 'command' },
      { ...output('output', 'command'), truncated: true },
      { kind: 'thinking', id: 'hidden-reasoning', at: 4 },
      { kind: 'system', id: 'system', at: 5, text: 'Compacted', detail: 'Summary', level: 'info' },
    ];
    const init = parseInit(JSON.stringify({
      agentId: 'live',
      truncated: true,
      entries: [null, entries[0], { kind: 'unknown', id: 'bad', text: 'ignored' }, ...entries.slice(1),
        { kind: 'user', id: 'missing-text' }, { kind: 'result', id: 'missing-tool', text: 'ignored' }],
    }));

    expect(init).toEqual({ agentId: 'live', truncated: true, entries });
    expect(parseAppend(JSON.stringify(entries)).map(entryKey))
      .toEqual(['user:prompt', 'tool:command', 'result:output', 'thinking:hidden-reasoning', 'system:system']);
  });

  it('ignores malformed JSON and rejects the wrong top-level frame shape', () => {
    for (const data of ['{', 'null', '[1]', '42', { entries: [] }]) expect(parseInit(data)).toBeNull();
    for (const data of ['{', 'null', '{}', 0]) expect(parseAppend(data)).toEqual([]);
  });

  it('defaults missing init fields and discards malformed tool and thinking entries', () => {
    expect(parseInit('{"agentId":5,"truncated":"true"}')).toEqual({ agentId: '', truncated: false, entries: [] });
    expect(parseAppend(JSON.stringify([
      { ...call('no-title'), title: null },
      { kind: 'thinking', id: 'not-text', text: 10 },
      { kind: 'assistant', id: 20, text: 'invalid id' },
    ]))).toEqual([]);
  });
});
