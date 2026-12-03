import { describe, expect, it, vi } from 'vitest';
import { RenameEditor } from './rename-editor';

describe('room rename editor', () => {
  it('only submits one authorized request while the room is open and permits a retry after failure', () => {
    const editor = new RenameEditor();
    const policy = vi.fn(() => true);
    editor.open('project/one', 'One');
    expect(editor.intent(' One ', policy)).toEqual({ kind: 'dismiss' });
    expect(policy).not.toHaveBeenCalled();
    const submission = editor.intent('  Selected   label  ', policy);
    expect(submission).toMatchObject({ kind: 'send', label: 'Selected   label', edit: { room: 'project/one' } });
    expect(editor.intent('Second label', policy)).toEqual({ kind: 'none' });
    if (submission.kind !== 'send') throw Error('Expected submission');
    submission.edit.sending = false;
    expect(editor.intent(' ', policy)).toMatchObject({ kind: 'send', label: '' });
  });

  it('never sends on revoked permission and a stale receipt cannot claim a newly opened edit', () => {
    const editor = new RenameEditor();
    editor.open('same/project', 'First');
    expect(editor.intent('Different', () => false)).toEqual({ kind: 'dismiss' });
    const submission = editor.intent('Different', () => true);
    if (submission.kind !== 'send') throw Error('Expected submission');
    editor.close();
    editor.open('same/project', 'Next');
    expect(editor.owns(submission.edit)).toBe(false);
  });
});
