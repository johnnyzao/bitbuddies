import { describe, expect, it } from 'vitest';
import { ANSWER_OTHER_MAX, answerSummary, checkAnswers } from './answers';
import {
  ACCESSORIES, BOTTOM_STYLES, FACIAL_HAIR, HAIR_STYLES, PART_KEYS, TOP_STYLES,
  parseAppearanceParts, partsKey,
} from './appearance';
import { dayKey, dayStart, isDayKey, shiftDay } from './timeline';
import type { AskQuestion, PermissionAnswer } from './types';

const questions: AskQuestion[] = [
  { index: 4, header: 'Scope', question: 'Choose a scope', options: [{ index: 9, label: 'Draft only' }] },
  { index: 8, header: 'Checks', question: 'Choose checks', multiSelect: true,
    options: [{ index: 3, label: 'Format' }, { index: 11, label: 'Types' }] },
];
const scope: PermissionAnswer = { question: 4, options: [9] };
const checks: PermissionAnswer = { question: 8, options: [11, 3], other: ' review ' };

describe('recorded decisions', () => {
  it('uses the original question ids even when the caller serializes the form in reverse', () => {
    const result = checkAnswers(questions, [checks, scope]);
    expect(result).toEqual([scope, { question: 8, options: [3, 11], other: 'review' }]);
    expect(answerSummary(questions, result!)).toContain('Checks: Format, Types, “review”');
  });

  it.each<{ reason: string; responses: PermissionAnswer[] | undefined }>([
    { reason: 'no responses', responses: undefined },
    { reason: 'an unanswered item', responses: [scope] },
    { reason: 'an answer to a missing question', responses: [checks, { ...scope, question: 5 }] },
    { reason: 'a repeated question', responses: [scope, scope] },
    { reason: 'an empty multi-select', responses: [scope, { question: 8, other: '   ' }] },
    { reason: 'a repeated option', responses: [scope, { question: 8, options: [3, 3] }] },
    { reason: 'an option from another question', responses: [scope, { question: 8, options: [9] }] },
    { reason: 'a choice and a note on a single-select', responses: [{ ...scope, other: 'choice two' }, checks] },
    { reason: 'an overlong note', responses: [{ question: 4, other: 'a'.repeat(ANSWER_OTHER_MAX + 1) }, checks] },
  ])('does not send $reason', ({ responses }) => {
    expect(checkAnswers(questions, responses)).toBeUndefined();
  });

  it('allows a free-text answer alone up to the exact input limit', () => {
    const answer = { question: 4, other: 'ä'.repeat(ANSWER_OTHER_MAX) };
    expect(checkAnswers(questions, [answer, checks])?.[0]).toEqual(answer);
  });

  it('omits blank notes and preserves only safe summaries of typed answers', () => {
    const accepted = checkAnswers(questions, [{ ...scope, other: '   ' }, { question: 8, other: ' Run quick checks ' }]);
    expect(accepted).toEqual([scope, { question: 8, other: 'Run quick checks' }]);
    const secret = 'fixture-password';
    const typed = checkAnswers(questions, [{ question: 4, other: `https://test:${secret}@example.invalid/path` }, checks])!;
    const display = answerSummary(questions, typed);
    expect(display).toContain('Scope: “');
    expect(display).not.toContain(secret);
    expect(checkAnswers([], [])).toBeUndefined();
    expect(checkAnswers(questions, [{ ...scope, options: [] }, checks])).toBeUndefined();
    expect(checkAnswers(questions, [{ ...scope, options: [9, 9] }, checks])).toBeUndefined();
  });
});

describe('persisted avatar parts', () => {
  const styles = { hairStyle: HAIR_STYLES, topStyle: TOP_STYLES, bottomStyle: BOTTOM_STYLES,
    accessory: ACCESSORIES, facialHair: FACIAL_HAIR };

  it.each(Object.entries(styles))('accepts each advertised %s choice', (slot, values) => {
    for (const value of values) expect(parseAppearanceParts({ [slot]: value })).toEqual({ [slot]: value });
    expect(parseAppearanceParts({ [slot]: 'not-in-catalogue' })).toBeNull();
  });

  it.each([null, [], 48, 'avatar', { label: 'unknown' }, { top: '#aaa' }, { eyes: 18 },
    { skin: '#fff' }, { skin: 'blue' }, { skin: '#ff0011ff' }, { hair: '#abcdex' }])(
    'rejects malformed saved data %#', input => { expect(parseAppearanceParts(input)).toBeNull(); },
  );

  it('canonicalizes color and slot order for cache and recording comparisons', () => {
    const inputA = { shoes: '#CCDD11', topStyle: 'jacket', skin: '#FECBA1' } as const;
    const inputB = { skin: '#fecba1', topStyle: 'jacket', shoes: '#ccdd11' } as const;
    const a = parseAppearanceParts(inputA)!;
    const b = parseAppearanceParts(inputB)!;
    expect(Object.keys(a)).toEqual(PART_KEYS.filter(key => key in inputB));
    expect(a).toEqual(inputB);
    expect(partsKey(a)).toBe(partsKey(b));
    expect(partsKey({ ...b, skin: '#2f140b' })).not.toBe(partsKey(b));
    expect(partsKey(undefined)).toBe('');
    expect(parseAppearanceParts({})).toEqual({});
  });
});

describe('calendar keys used on disk', () => {
  it.each([
    ['2024-02-28', 1, '2024-02-29'], ['2024-03-01', -1, '2024-02-29'],
    ['2025-02-28', 1, '2025-03-01'], ['2026-03-29', 1, '2026-03-30'],
    ['2026-12-31', 1, '2027-01-01'], ['2027-01-01', -1, '2026-12-31'],
  ] as const)('uses calendar arithmetic for %s plus %s', (key, step, expected) => {
    expect(isDayKey(key)).toBe(true);
    expect(dayKey(dayStart(key))).toBe(key);
    expect(shiftDay(key, step)).toBe(expected);
  });

  it.each(['2025-02-29', '2026-04-31', '2026-1-04', '2026-10-10T00:00:00Z', null])(
    'does not use %s as a recording file key', key => { expect(isDayKey(key)).toBe(false); },
  );
});
