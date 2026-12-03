import { describe, expect, it } from 'vitest';
import { CharacterEditLease } from './character-edit-lease';

describe('character editor operations', () => {
  it('does not apply an old save after closing and reopening the editor', () => {
    const lease = new CharacterEditLease();
    lease.openDraft();
    const previous = lease.submit()!;
    expect(lease.submit()).toBeUndefined();
    lease.discard();
    lease.openDraft();
    const current = lease.submit()!;
    expect(lease.resolve(previous)).toBe(false);
    expect(lease.busy).toBe(true);
    expect(lease.resolve(current)).toBe(true);
    expect(lease.busy).toBe(false);
  });

  it('requires confirmation again for a new draft and prevents it during a request', () => {
    const lease = new CharacterEditLease();
    expect(lease.askReset()).toBeUndefined();
    lease.openDraft();
    expect(lease.askReset()).toBe('prompt');
    expect(lease.askReset()).toBe('confirm');
    const request = lease.submit()!;
    expect(lease.askReset()).toBeUndefined();
    expect(lease.resolve(request)).toBe(true);
    expect(lease.askReset()).toBe('confirm');
    lease.openDraft();
    expect(lease.askReset()).toBe('prompt');
  });
});
