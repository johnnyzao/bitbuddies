import { describe, expect, it } from 'vitest';
import { denialDecision } from './permission-denial-editor';

describe('permission denial payload', () => {
  it('requires a reason and ignores an interrupt flag the provider cannot use', () => {
    const codex = { reasonRequired: true, interrupt: false };
    expect(denialDecision(codex, '  \n ', true)).toBeUndefined();
    expect(denialDecision(codex, '  Not this command. ', true)).toEqual({ behavior: 'deny', message: 'Not this command.' });
  });

  it('omits empty optional reasons and bounds the remaining text', () => {
    const claude = { reasonRequired: false, interrupt: true };
    expect(denialDecision(claude, '  ', true)).toEqual({ behavior: 'deny', interrupt: true });
    for (const char of ['x', '🙂']) {
      expect(denialDecision(claude, '  ' + char.repeat(1_001), false)).toBeUndefined();
      expect(denialDecision(claude, char.repeat(1_000), false)).toEqual({ behavior: 'deny', message: char.repeat(1_000) });
    }
  });
});
