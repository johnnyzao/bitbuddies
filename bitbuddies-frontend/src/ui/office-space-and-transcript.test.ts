import { afterEach, expect, it, vi } from 'vitest';
import type { TerminalEntry } from '../../../shared/types';
import { DrawerMeasures } from './drawer-measures';
import { computeInsets, MIN_FREE, notificationSpace, sameInsets, type PanelGeometry } from './free-area-layout';
import { TerminalLog } from './terminal-model';
import { copyTextOf, finalAnswerKeys, foldQuery, globalIndex, itemVisible, refAt, searchCounter } from './termtools';
import { fixtureElement, officeElements } from './test-support/office-elements';

const desktop: PanelGeometry = {
  vw: 1440, vh: 900, topBottom: 68, drawerTop: 140, drawerLeft: 1060, drawerSheet: false,
  sideRight: 294, feedOpenH: 240, feedClosedH: 36, feedMargin: 14,
};

afterEach(() => vi.unstubAllGlobals());

it('keeps the extent of the closed tape and positions notices beside or above it', () => {
  const open = { sidebar: true, feed: false, drawer: false, narrow: false };
  const closed = computeInsets(desktop, open);
  expect(closed).toMatchObject({ left: 302, right: 0, bottom: 58, top: 76 });
  expect(computeInsets(desktop, { ...open, drawer: true, feed: true })).toMatchObject({ right: 388, bottom: 262 });
  expect(notificationSpace(desktop, closed, 14, 820)).toEqual({ bottom: 14, width: 344 });
  const beside = notificationSpace(desktop, closed, 14, 1400);
  expect(beside.bottom).toBe(closed.bottom);
  expect(sameInsets(closed, { ...closed, top: closed.top + .5 })).toBe(true);
  expect(sameInsets(closed, { ...closed, left: closed.left + 1 })).toBe(false);
});

it.each([390, 320, 240])('leaves a usable central view under a narrow bottom sheet at %s px', width => {
  const narrow = { ...desktop, vw: width, vh: 480, drawerTop: 97, drawerSheet: true };
  const open = { sidebar: true, feed: true, drawer: true, narrow: true };
  const insets = computeInsets(narrow, open);
  expect(insets.left).toBe(0);
  expect(insets.right).toBe(0);
  expect(narrow.vh - insets.top - insets.bottom).toBeGreaterThanOrEqual(MIN_FREE);
  expect(notificationSpace(narrow, insets, 10, width - 18).bottom).toBe(insets.bottom);
});

it('keeps a pre-mounted control in a semantic definition pair when other measures change or disappear', () => {
  const { document } = officeElements();
  const action = document.createElement('button');
  action.textContent = 'Open session';
  const measures = new DrawerMeasures([
    ['agent', 'Agent'], ['work', 'Work'], ['session', 'Session', action as unknown as Node],
  ]);
  const list = fixtureElement(measures.el);
  const [first, second, third] = list.children;
  measures.set('agent', 'Rita');
  measures.set('work', 'Waiting');
  measures.label('agent', 'Current agent');
  measures.set('work', null);
  expect(first.children.map(el => el.textContent)).toEqual(['Current agent', 'Rita']);
  expect(second.hidden).toBe(true);
  expect(third.children[1].firstElementChild).toBe(action);
  measures.set('work', 'Working');
  expect(second.hidden).toBe(false);
  expect(second.children[1].textContent).toBe('Working');
  expect(third.children[1].firstElementChild).toBe(action);
});

it('keeps prompts and final replies distinct from tool chatter in transcript filters', () => {
  const log = new TerminalLog();
  const entries: TerminalEntry[] = [
    { id: 'start', kind: 'user', text: 'Read the report', at: 1 },
    { id: 'plan', kind: 'assistant', text: 'First I will inspect it', at: 2 },
    { id: 'tool', kind: 'tool', title: 'Read(test-report.txt)', tool: 'Read', at: 3 },
    { id: 'out', kind: 'result', toolUseId: 'tool', text: 'Fixture report', at: 4 },
    { id: 'answer', kind: 'assistant', text: 'The report has three rows', at: 5 },
    { id: 'follow', kind: 'user', text: 'Thank you', at: 6 },
    { id: 'follow-answer', kind: 'assistant', text: 'You are welcome', at: 7 },
  ];
  log.push(entries);
  const all = [...log.values()];
  const finals = finalAnswerKeys(all);
  const visible = (filter: 'all' | 'prompts' | 'noTools') => all.filter(row => itemVisible(row, filter, finals)).map(row => row.key);
  expect([...finals]).toEqual(['assistant:answer', 'assistant:follow-answer']);
  expect(visible('prompts')).toEqual(['user:start', 'assistant:answer', 'user:follow', 'assistant:follow-answer']);
  expect(visible('noTools')).toContain('assistant:plan');
  expect(visible('noTools')).not.toContain('tool:tool');
  expect(visible('all')).toContain('tool:tool');
});

it('maps find hits between transcript rows and keeps full command text for copying', () => {
  const counts = [['first', 2], ['no-hits', 0], ['last', 3]] as const;
  const start = { key: 'first', index: 1 }, later = { key: 'last', index: 2 };
  expect(refAt(counts, globalIndex(counts, start))).toEqual(start);
  expect(globalIndex(counts, later)).toBe(4);
  expect(refAt(counts, 4)).toEqual(later);
  expect(refAt(counts, 5)).toBeNull();
  expect(globalIndex(counts, { key: 'no-hits', index: 0 })).toBe(-1);
  expect(searchCounter(-1, 5)).toBe('0/5');
  expect(searchCounter(4, 5)).toBe('5/5');
  expect(foldQuery('Évora')).toBe('evora');
  expect(foldQuery('   ')).toBe('');
  expect(copyTextOf({ id: 'terminal', kind: 'tool', tool: 'Bash', title: 'Synthetic fixture',
    input: 'notes\nnext line   ', inputKind: 'command', at: 30 })).toBe('notes\nnext line');
});
