import { describe, expect, it } from 'vitest';
import { composerControls } from './composer-surface';

describe('composer surfaces', () => {
  it('shows a drawer hint while the terminal retains its disabled prompt', () => {
    const mode = { kind: 'hint', text: 'Connect the message hook' } as const;
    const drawer = composerControls('drawer', mode, 'Ada', 'claude');
    const terminal = composerControls('terminal', mode, 'Ada', 'claude');
    expect(drawer).toMatchObject({ row: false, hint: mode.text, tip: null });
    expect(terminal).toMatchObject({ row: true, hint: null, tip: null });
    expect(drawer.input).toEqual(terminal.input);
    expect(terminal.input).toMatchObject({ label: mode.text, disabled: true, title: mode.text });
  });

  it('names the recipient and picks the right instructions for each surface', () => {
    const ready = { kind: 'ready' } as const;
    const drawer = composerControls('drawer', ready, 'Ada', 'codex');
    const terminal = composerControls('terminal', ready, 'Ada', 'codex');
    expect(drawer.input.label).toContain('Ada');
    expect(drawer.tip).toContain('Codex');
    expect(terminal.input.placeholder).toContain('Shift+Enter');
    expect(terminal.input.title).toBe('');
    expect(terminal.tip).toBeNull();
  });
});
