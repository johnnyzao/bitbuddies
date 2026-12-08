import { expect, it } from 'vitest';
import { blockedTone, iconFrames, iconPixels } from './circuit-icons';
import { TranscriptRows } from './terminal-rows';
import { officeElements } from './test-support/office-elements';
import { toolIcon, type ToolIcon } from './tool-icons';

it('gives each tool family the same icon across Claude, Codex and Gemini names', () => {
  const cases: [string, ToolIcon][] = [
    ['Read', 'read'], ['read_file', 'read'], ['Edit', 'edit'], ['apply_patch', 'edit'], ['replace', 'edit'],
    ['Grep', 'search'], ['search_file_content', 'search'], ['Bash', 'run'], ['exec_command', 'run'],
    ['run_shell_command', 'run'], ['WebFetch', 'web'], ['google_web_search', 'web'], ['Agent', 'delegate'],
    ['spawn_agent', 'delegate'], ['SendMessage', 'message'], ['AskUserQuestion', 'ask'], ['TodoWrite', 'plan'],
    ['update_plan', 'plan'], ['Skill', 'skill'], ['mcp__Claude_Browser__navigate', 'browser'],
    ['mcp__chrome-devtools__click', 'browser'], ['mcp__github__create_issue', 'mcp'], ['SomethingNew', 'other'],
  ];
  for (const [name, icon] of cases) expect(toolIcon(name), name).toBe(icon);
  // ACP sessions record the call title as the tool name; a shell command input still reads as a command.
  expect(toolIcon('curl -I https://example.com', 'command')).toBe('run');
  expect(toolIcon('File notes.txt', 'json')).toBe('other');
});

it('draws every chat tool family on the 16 × 16 activity grid with a rest pose', () => {
  for (const id of ['web', 'browser', 'plan', 'mcp', 'skill', 'message']) {
    expect(iconFrames('activity', id), id).toBeGreaterThan(1);
    const rest = iconPixels('activity', id);
    expect(rest, id).toHaveLength(16 * 16);
    expect(rest.filter(Boolean).length, id).toBeGreaterThan(60);
  }
});

it('moves an error icon to the blocked ramp and keeps its outline', () => {
  expect(blockedTone('#151c1f')).toBe('#151c1f');
  expect(blockedTone(null)).toBeNull();
  expect(blockedTone('#f2fbff')).toBe('#f9c9c9');
  expect(blockedTone('#4b6071')).toBe('#c6595b');
});

it('marks a tool row with its family icon and switches to the error tone when the call fails', () => {
  officeElements();
  const rows = new TranscriptRows(() => document.createElement('button'));
  const tool = { kind: 'tool' as const, id: 'call', at: 1, tool: 'WebFetch', title: 'WebFetch' };
  const row = rows.create({ type: 'tool', key: 'call', tool }, 2);
  const mark = row.querySelector<HTMLElement>('.ui-term__tool-icon')!;
  expect(row.classList.contains('is-pending')).toBe(true);
  expect(mark.dataset.icon).toBe('activity:web');
  expect(row.querySelector('.ui-zero-glyph')).toBeNull();

  expect(mark.dataset.iconTone).toBeUndefined();
  rows.updateOutput(row, { kind: 'result', id: 'out', at: 3, toolUseId: 'call', text: 'boom', error: true });
  expect(row.classList.contains('is-error')).toBe(true);
  expect(row.classList.contains('is-pending')).toBe(false);
  expect(mark.dataset.icon).toBe('activity:web');
  expect(mark.dataset.iconTone).toBe('blocked');
});
