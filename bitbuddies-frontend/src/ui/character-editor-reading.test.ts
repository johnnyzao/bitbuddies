import { expect, it } from 'vitest';
import { characterEditorReading } from './character-editor-reading';

const editable = { id: 'editor-owner', kind: 'main', status: 'working' } as const;
const local = { live: true, terminal: true, local: true, replaying: false, mock: false };

it('distinguishes a departed character from one that is still in the office but cannot be edited', () => {
  expect(characterEditorReading(undefined, local)).toBe('departed');
  expect(characterEditorReading({ ...editable, status: 'offline' }, local)).toBe('departed');
  expect(characterEditorReading(editable, { ...local, live: false })).toBe('departed');
  expect(characterEditorReading(editable, { ...local, local: false })).toBe('read-only');
  expect(characterEditorReading(editable, { ...local, replaying: true })).toBe('read-only');
  expect(characterEditorReading({ ...editable, kind: 'sub' }, local)).toBe('read-only');
  expect(characterEditorReading(editable, local)).toBe('editable');
});
