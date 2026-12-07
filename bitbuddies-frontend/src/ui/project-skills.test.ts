import { describe, expect, it } from 'vitest';
import { skillMention, updateSkillSelections } from './project-skills';

describe('Skills in the Central message', () => {
  it('detects the name of a plugin skill and the word extension next to the cursor', () => {
    expect(skillMention('Use $pdf:pdf here', 10)).toEqual({ start: 4, end: 12, query: 'pdf:p' });
    expect(skillMention('Usa $', 5)).toEqual({ start: 4, end: 5, query: '' });
    expect(skillMention('Usa \u005c$verify', 12)).toBeUndefined();
    expect(skillMention('Use the price $verify next', 28)).toBeUndefined();
  });

  it('keeps the selection in the draft when adding text before or after', () => {
    const skill = { id: 'verify-id', name: 'verify', start: 0 };
    const prefixed = updateSkillSelections('$verify ', 'Usa $verify ', [skill]);
    expect(updateSkillSelections('Usa $verify ', 'Usa $verify agora', prefixed)).toEqual([
      { ...skill, start: 4 },
    ]);
  });

  it('recognizes Claude and Antigravity commands at the start without treating paths as skills', () => {
    expect(skillMention('/plugin:prepare.release notes', 9, '/')).toEqual({ start: 0, end: 23, query: 'plugin:p' });
    expect(skillMention('  /', 3, '/')).toEqual({ start: 2, end: 3, query: '' });
    expect(skillMention('Look at /docs', 13, '/')).toBeUndefined();
    expect(skillMention('/docs/notes', 11, '/')).toBeUndefined();
    expect(skillMention('$verify', 7, '/')).toBeUndefined();
  });

  it('discards deleted or edited selection even when there is another one with the same name', () => {
    const personal = { id: 'personal', name: 'verify', start: 0 };
    const project = { id: 'repo', name: 'verify', start: 8 };
    expect(updateSkillSelections('$verify $verify ', '$ver $verify ', [personal, project])).toEqual([
      { ...project, start: 5 },
    ]);
    expect(updateSkillSelections('$verify ', '$verify-new ', [personal])).toEqual([]);
  });
});
