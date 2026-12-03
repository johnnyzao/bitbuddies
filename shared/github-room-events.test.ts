import { describe, expect, it } from 'vitest';
import { ALARM_MS, bannerOf, describeGitHubEvent, PARTY_MS, RoomEffects } from './github';
import type { GitHubEvent } from './github';

const staff = 'Mira';
const workspace = 'Paper lantern';
const checkedOn = 820_000;

describe('repository events in the office', () => {
  const rows: { event: GitHubEvent; notice: string; tone: string; banner?: string }[] = [
    { event: { kind: 'pr_opened', number: 78 }, notice: 'opened PR #78', tone: 'success', banner: 'PR #78 opened!' },
    { event: { kind: 'pr_merged' }, notice: 'a PR landed', tone: 'success', banner: 'PR merged!' },
    { event: { kind: 'push', branch: 'maintenance' }, notice: 'to maintenance', tone: 'info' },
    { event: { kind: 'release', tag: 'v3.7.4' }, notice: 'published release v3.7.4', tone: 'success', banner: 'v3.7.4 on the release board' },
    { event: { kind: 'ci_passed', number: 29 }, notice: 'Paper lantern (PR #29)', tone: 'success', banner: 'CI recovered. Lights back on.' },
    { event: { kind: 'ci_failed', branch: 'checks' }, notice: 'Paper lantern (checks)', tone: 'warn', banner: 'CI failed (checks)' },
  ];
  it.each(rows)('publishes the $event.kind notice and matching room effect label', ({ event, notice, tone, banner }) => {
    const change = describeGitHubEvent(event, staff, workspace);
    expect(change.level).toBe(tone);
    expect(change.notice).toContain(workspace);
    expect(change.notice).toContain(notice);
    expect(change.activity).toMatchObject({ kind: 'git', tool: 'GitHub' });
    expect(Boolean(change.activity.error)).toBe(tone === 'warn');
    expect(bannerOf(event)).toBe(banner);
  });

  it('keeps long branch captions bounded and masks credentials in the event detail', () => {
    const password = 'fake-release-password';
    const reported = describeGitHubEvent({
      kind: 'ci_failed', branch: 'verify', workflow: 'Security smoke',
      url: `https://builder:${password}@github.com/example/paper-lantern/actions/runs/38`,
    }, staff, workspace);
    expect(reported.activity.text).toBe('CI failed: Security smoke');
    expect(reported.activity.detail).toContain('/actions/runs/38');
    expect(reported.activity.detail).not.toContain(password);
    const generic = describeGitHubEvent({ kind: 'ci_failed', workflow: 'ci ', branch: 'verify' }, staff, workspace);
    expect(generic.activity.text).toBe('CI failed: verify');
    const large = describeGitHubEvent({ kind: 'push', branch: 'ref-' + 'abcdef'.repeat(30) }, staff, workspace);
    expect(large.activity.text.length).toBeLessThanOrEqual(46);
  });
});

describe('repository effects are local to the room', () => {
  const hall = 'office:front-hall';
  const pantry = 'office:pantry';
  const failed: GitHubEvent = { kind: 'ci_failed', branch: 'verify' };
  const passed: GitHubEvent = { kind: 'ci_passed', branch: 'verify' };
  const released: GitHubEvent = { kind: 'release', tag: 'v3.7.4' };

  it('resumes an older alarm after a release banner and only recovers when its own room passes', () => {
    const effects = new RoomEffects();
    const later = checkedOn + 750;
    expect(effects.apply(hall, failed, checkedOn, 'session-check')).toBe(true);
    expect(effects.apply(hall, released, later, 'session-release')).toBe(true);
    expect(effects.get(hall, later + PARTY_MS - 1)).toMatchObject({ kind: 'party', agentId: 'session-release', until: later + PARTY_MS });
    const after = later + PARTY_MS;
    expect(effects.apply(pantry, passed, after)).toBe(false);
    expect(effects.get(hall, after)).toMatchObject({ kind: 'alarm', agentId: 'session-check', until: checkedOn + ALARM_MS });
    expect(effects.apply(hall, passed, after, 'session-retry')).toBe(true);
    expect(effects.get(hall, after)).toMatchObject({ kind: 'party', agentId: 'session-retry' });
    expect(effects.get(hall, after + PARTY_MS)).toBeUndefined();
    expect(effects.prune(after + PARTY_MS)).toBe(true);
    expect(effects.prune(after + PARTY_MS)).toBe(false);
  });

  it('shows neither a push nor a stale recovery and lets a new alarm cut in front', () => {
    const effects = new RoomEffects();
    expect(effects.apply(hall, { kind: 'push' }, checkedOn - 1)).toBe(false);
    effects.apply(hall, released, checkedOn);
    effects.apply(hall, failed, checkedOn + 1);
    expect(effects.get(hall, checkedOn + 2)?.kind).toBe('alarm');
    expect(effects.get(hall, checkedOn + ALARM_MS + 1)).toBeUndefined();
    expect(effects.apply(hall, passed, checkedOn + ALARM_MS + 1)).toBe(false);
  });
});
