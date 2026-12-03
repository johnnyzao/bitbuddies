import { afterEach, expect, it, vi } from 'vitest';
import { ACCESSORIES, BOTTOM_STYLES, FACIAL_HAIR, HAIR_STYLES, PART_KEYS, TOP_STYLES } from '../../../shared/appearance';
import { DemoSimulator } from '../../../shared/demo/simulator';
import { setAccess } from '../net/access';
import type { UiContext } from './context';
import { CharacterEditor } from './character-editor';
import { EDITOR_GROUPS, styleLabel } from './character-model';
import { fixtureElement, officeElements } from './test-support/office-elements';

afterEach(() => {
  setAccess(null);
  vi.unstubAllGlobals();
});

function mounted() {
  const { document } = officeElements();
  const draft = new DemoSimulator({ seed: 3946, sessions: 8 }, 72_000).snapshot(72_000);
  const actors = draft.agents.filter(agent => agent.kind === 'main').slice(0, 2).map(agent => ({ ...agent, custom: true }));
  let settle!: (error?: string) => void;
  const response = new Promise<string | undefined>(resolve => { settle = resolve; });
  const reply = vi.fn(() => response);
  const announce = vi.fn();
  const ctx = {
    store: { snapshot: draft, saveCharacter: reply, resetCharacter: reply },
    agent: (id: string) => actors.find(agent => agent.id === id), announce,
  };
  const editor = new CharacterEditor(ctx as unknown as UiContext);
  const button = fixtureElement(editor.button);
  const panel = fixtureElement(editor.el);
  const name = panel.querySelector('.ui-char__name')!;
  Object.assign(name, { select: () => undefined });
  document.body.append(button, panel);
  const save = panel.querySelector('.ui-btn--primary')!;
  const reset = panel.querySelector('.ui-char__reset')!;
  const alert = panel.querySelector('.ui-char__error')!;
  const open = (id: string) => { editor.open(id); button.click(); };
  return { actors, button, panel, name, save, reset, alert, open, editor, reply, response, settle, announce, document };
}

it('keeps every editable field represented and uses named choices instead of internal spellings', () => {
  expect(EDITOR_GROUPS.flatMap(group => group.rows.map(row => row.key)).sort()).toEqual([...PART_KEYS].sort());
  for (const [part, values] of [
    ['hairStyle', HAIR_STYLES], ['topStyle', TOP_STYLES], ['bottomStyle', BOTTOM_STYLES],
    ['accessory', ACCESSORIES], ['facialHair', FACIAL_HAIR],
  ] as const) for (const value of values) expect(styleLabel(part, value)).toMatch(/^[^_]+$/);
  expect(styleLabel('topStyle', 'shirt_tie')).not.toBe('shirt_tie');
  expect(styleLabel('hairStyle', 'side_part')).not.toBe('side_part');
});

it.each([
  ['save', false, undefined], ['save', true, 'An answer for the earlier draft'],
  ['reset', false, 'An answer for the earlier draft'], ['reset', true, undefined],
] as const)('isolates a stale %s reply even when reopening the same actor=%s', async (operation, sameActor, reply) => {
  const editor = mounted();
  editor.open(editor.actors[0].id);
  if (operation === 'reset') editor.reset.click();
  editor[operation].click();
  expect(editor.reply).toHaveBeenCalledOnce();
  if (sameActor) editor.editor.close();
  editor.open(editor.actors[sameActor ? 0 : 1].id);
  editor.name.value = 'Unsubmitted new draft';
  editor.settle(reply);
  await editor.response;
  expect(editor.panel.hidden).toBe(false);
  expect(editor.name.value).toBe('Unsubmitted new draft');
  expect(editor.alert.hidden).toBe(true);
  expect(editor.announce).not.toHaveBeenCalled();
});

it.each(['save', 'reset'] as const)('closes the current draft and returns focus after a successful %s', async operation => {
  const editor = mounted();
  editor.open(editor.actors[0].id);
  if (operation === 'reset') editor.reset.click();
  editor[operation].click();
  editor.settle();
  await editor.response;
  expect(editor.panel.hidden).toBe(true);
  expect(editor.document.activeElement).toBe(editor.button);
  expect(editor.announce).toHaveBeenCalledOnce();
});
