import { expect, it, vi } from 'vitest';
import { canEditCharacter } from './character-model';
import { isEditableOfficeTarget } from './local-edit-access';
import { pixelIcon } from './icons';

const surface = { terminal: true, replaying: false, mock: false };

it('does not request local access for a demo, replay or terminal-disabled edit', () => {
  const local = vi.fn(() => true);
  expect(isEditableOfficeTarget('demo:agent', surface, local)).toBe(false);
  for (const override of [{ terminal: false }, { replaying: true }, { mock: true }]) {
    expect(isEditableOfficeTarget('m:agent', { ...surface, ...override }, local)).toBe(false);
  }
  expect(local).not.toHaveBeenCalled();
  expect(isEditableOfficeTarget('m:agent', surface, local)).toBe(true);
  expect(isEditableOfficeTarget('m:agent', surface, () => false)).toBe(false);
});

it('only enables character editing for an active main agent', () => {
  const edit = { ...surface, local: true, live: true };
  const agent = { id: 'm:agent', kind: 'main', status: 'working' } as const;
  expect(canEditCharacter(agent, edit)).toBe(true);
  expect(canEditCharacter({ ...agent, kind: 'sub' }, edit)).toBe(false);
  expect(canEditCharacter({ ...agent, status: 'offline' }, edit)).toBe(false);
  expect(canEditCharacter(agent, { ...edit, live: false })).toBe(false);
});

it('packs each colored run without changing the order of the pixel-art layers', () => {
  const icon = pixelIcon(['..#++#', '', '#.###+'], { '+': 'red', '#': 'blue' });
  expect(icon).toContain('viewBox="0 0 6 3"');
  expect(icon).toContain('<path fill="red" d="M3 0h2v1h-2zM5 2h1v1h-1z"/>');
  expect(icon).toContain('<path fill="blue" d="M2 0h1v1h-1zM5 0h1v1h-1zM0 2h1v1h-1zM2 2h3v1h-3z"/>');
  expect(icon.indexOf('fill="red"')).toBeLessThan(icon.indexOf('fill="blue"'));
});
