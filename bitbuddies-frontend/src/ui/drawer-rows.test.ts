import { describe, expect, it } from 'vitest';
import type { Activity } from '../../../shared/types';
import { questionRevision } from './drawer-rows';

const prompt = {
  id: 'tool-1',
  questions: [{ header: 'Scope', question: 'Choose a room', multiSelect: false,
    options: [{ index: 0, label: 'Lounge', description: 'Public' }, { index: 1, label: 'Office' }] }],
} as Activity;

describe('read-only question cards', () => {
  it('updates when a corrected prompt or option arrives under the original tool id', () => {
    const changed = structuredClone(prompt);
    expect(questionRevision(changed)).toBe(questionRevision(prompt));
    changed.questions![0].options[0].description = 'Private';
    expect(questionRevision(changed)).not.toBe(questionRevision(prompt));
    changed.questions![0].options[0].description = 'Public';
    changed.questions![0].multiSelect = true;
    expect(questionRevision(changed)).not.toBe(questionRevision(prompt));
  });

  it('empties the view with no questions and preserves option boundaries', () => {
    expect(questionRevision(undefined)).toBe('');
    expect(questionRevision({ ...prompt, questions: [] })).toBe('');
    expect(questionRevision({
      ...prompt,
      questions: [{ ...prompt.questions![0], options: [{ index: 0, label: 'Lounge|Public' }, { index: 1, label: 'Office' }] }],
    })).not.toBe(questionRevision(prompt));
  });
});
