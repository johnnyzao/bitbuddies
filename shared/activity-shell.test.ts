import { describe, expect, it } from 'vitest';
import { shellWords, splitShell } from './activity-shell';

describe('display-only shell parsing', () => {
  it('preserves nested substitutions as literal arguments and does not split their contents', () => {
    const raw = 'X=$(printf "%s" "$(date; date)") echo "$(printf \'%s\' \'a b\')"';
    expect(shellWords(raw)).toEqual([
      'X=$(printf "%s" "$(date; date)")', 'echo', '$(printf \'%s\' \'a b\')',
    ]);
    expect(splitShell(`${raw} && git status`)).toEqual([raw, 'git status']);
  });

  it('ignores escaped separators and keeps redirections with the command', () => {
    expect(splitShell('echo a\\;b >| output 2>&1 |& cat &> log && git status')).toEqual([
      'echo a\\;b >| output 2>&1', 'cat &> log', 'git status',
    ]);
    expect(shellWords(`'literal \\ backslash' "quoted \\"word\\"" bare\\ space ''`)).toEqual([
      'literal \\ backslash', 'quoted "word"', 'bare space', '',
    ]);
  });

  it('accepts a transcript captured in the middle of a quote or group', () => {
    expect(shellWords(`x "unfinished`)).toEqual(['x', 'unfinished']);
    expect(splitShell('git status; (function call;')).toEqual(['git status', '(function call;']);
  });
});
