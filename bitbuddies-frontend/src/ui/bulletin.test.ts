import { describe, expect, it, vi } from 'vitest';
import type { Notice } from '../../../shared/types';
import { Bulletin, type BulletinEntry } from './bulletin';
import { ReleaseNotices, safeGithubUrl, UPDATE_SEEN_KEY } from './release-state';

const notice = (level: Notice['level'], id: string, agentId?: string, at = 0): Notice => ({ id, agentId, at, level, text: id });
const row = (notice: Notice): BulletinEntry => ({ notice, repeats: 1 });

describe('office bulletin state', () => {
  it('coalesces repeated warnings while replacing a distinct request from the same agent', () => {
    const bulletin = new Bulletin();
    const original = row(notice('alert', 'request', 'agent', 100));
    bulletin.add(original);
    expect(bulletin.repeat(notice('alert', 'request', 'agent', 200))).toBe(original);
    expect(original.repeats).toBe(2);
    expect(bulletin.repeat(notice('alert', 'request', 'agent', 20_200))).toBeUndefined();
    expect(bulletin.superseded(notice('alert', 'changed request', 'agent'))).toEqual([original]);
    expect(bulletin.superseded(notice('alert', 'request', 'other'))).toEqual([]);
  });

  it('keeps waiting alerts above older informational entries and caps a stack of alerts', () => {
    const bulletin = new Bulletin();
    const needsInput = row(notice('alert', 'first', 'agent'));
    const decoration = row(notice('info', 'second'));
    bulletin.add(needsInput);
    bulletin.add(decoration);
    bulletin.add(row(notice('alert', 'third', 'other')));
    bulletin.add(row(notice('alert', 'fourth', 'other-2')));
    expect(bulletin.add(row(notice('alert', 'fifth', 'other-3')))).toBe(decoration);
    expect(bulletin.remove(decoration)).toBe(true);
    expect(bulletin.add(row(notice('alert', 'sixth', 'other-4')))).toBe(needsInput);
  });

  it('remembers releases across changes and keeps non-GitHub links inert', () => {
    const pending = new ReleaseNotices();
    const memo = { getItem: vi.fn(() => '1.1.0'), setItem: vi.fn() };
    expect(pending.take('1.1.0', memo)).toBe(false);
    expect(pending.take('1.2.0', memo)).toBe(true);
    expect(pending.take('1.0.5', null)).toBe(true);
    expect(pending.take('1.2.0', null)).toBe(false);
    expect(memo.setItem).toHaveBeenCalledWith(UPDATE_SEEN_KEY, '1.2.0');
    expect(safeGithubUrl('https://github.com/account/repo/releases')).toBe('https://github.com/account/repo/releases');
    expect(safeGithubUrl('https://github.com/')).toBeUndefined();
    expect(safeGithubUrl('https://github.com@other.invalid/releases')).toBeUndefined();
    expect(safeGithubUrl('https://github.com/\\other.invalid/releases')).toBeUndefined();
  });
});
