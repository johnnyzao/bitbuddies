import { expect, it } from 'vitest';
import { DemoSimulator } from '../../../shared/demo/simulator';
import type { AgentInfo, PermissionRequestInfo, ShellJob } from '../../../shared/types';
import {
  accountChipLabel, accountProvider, codexApprovalLabel, emptyOfficeHint, fallbackShort,
  hasCodexPermission, isCodex, looksLikeCodexId, providerOf, showsProviderTag,
} from './provider';
import { displayStatus, hasRunningShells, shellBoxText, shellCounterWaits, shellKindLabel, shellLine,
  shellStage, shellWaitIn, visibleShells } from './shell-presentation';
import { footerGlyph, sessionEndedText, sessionKey, sessionProjectName, sessionTerminalUrl,
  spinnerFrames, terminalFooter, terminalUrl } from './terminal';

const now = Date.UTC(2026, 8, 24, 16, 23);
const exemplar = new DemoSimulator({ seed: 414, sessions: 5 }, now).snapshot(now).agents[0];
const member = (id: string, patch: Partial<AgentInfo> = {}): AgentInfo => ({
  ...exemplar, id, status: 'working', startedAt: now - 80_000, statusSince: now - 50_000, shells: [], ...patch,
});
const job = (id: string, age: number, patch: Partial<ShellJob> = {}): ShellJob => ({
  id, kind: 'shell', label: id, startedAt: now - age, background: true, ...patch,
});

it('counts background jobs once across a nested delegation and separates an overdue foreground command', () => {
  const child = member('tester', { parentId: 'owner', kind: 'sub', shells: [job('follow output', 70_000, { kind: 'monitor' })] });
  const grandchild = member('builder', { parentId: child.id, kind: 'sub', shells: [job('Full build', 50_000)] });
  const owner = member('owner', { status: 'shell' });
  const other = member('focus', { shells: [job('Formatter', 12_000, { background: false }), job('Fast check', 1000, { background: false })] });
  const away = member('hidden', { status: 'offline', shells: [job('Prior run', 500_000)] });
  const office = [child, grandchild, owner, other, away];
  const list = shellCounterWaits(office, now);
  expect(list.map(({ agent, wait }) => [agent.id, wait.foreground, wait.jobs.map(task => task.id)])).toEqual([
    ['owner', false, ['follow output', 'Full build']], ['focus', true, ['Formatter']],
  ]);
  expect(shellWaitIn(owner, office, now)?.main?.label).toBe('Full build');
  expect(displayStatus(other, now)).toBe('shell');
  expect(displayStatus({ ...other, shells: [job('Fresh', 1000, { background: false })] }, now)).toBe('working');
  expect(hasRunningShells({ agents: [away] })).toBe(false);
  expect(hasRunningShells({ agents: office })).toBe(true);
  expect(visibleShells(other, now).map(task => task.id)).toEqual(['Formatter']);
  expect(shellKindLabel(child.shells![0])).toBe('monitor');
  expect(shellLine(list[0].wait, now)).toMatchObject({ label: 'Full build', count: '×2' });
  expect(shellBoxText(list[1].wait)).toContain('terminal command');
  expect(shellStage(1_501_000).nextIn).toBeNull();
});

it('presents the active command, approval fallback, idle and disconnected states independently', () => {
  const worker = member('worker', { activity: { id: 'tool', kind: 'read', icon: '·', text: 'Reading input...', at: now - 1000 } });
  const waiting = member('waiting', { provider: 'codex', status: 'waiting', waitingFor: 'review' });
  const codeRequest: PermissionRequestInfo = { id: 'r', title: 'Review', text: 'Review', tool: 'Review', icon: '·', provider: 'codex', createdAt: now - 1000, expiresAt: now + 5000 };
  expect(terminalFooter(worker, [], now)).toMatchObject({ kind: 'working', text: 'Reading input…' });
  const unlinked = terminalFooter(waiting, [], now);
  expect(unlinked.kind).toBe('waiting');
  expect(unlinked.text).toContain('answer in Codex');
  expect(terminalFooter({ ...waiting, permission: codeRequest }, [], now).text).not.toContain('answer in Codex');
  expect(terminalFooter({ ...worker, status: 'idle' }, [], now).kind).toBe('idle');
  expect(terminalFooter(undefined, [], now)).toMatchObject({ kind: 'ended' });
  expect(footerGlyph('working', 'codex')).not.toBe(footerGlyph('working', 'claude'));
  expect(spinnerFrames('claude')).not.toEqual(spinnerFrames('codex'));
});

it('uses provider metadata before an account-name guess and does not infer a key from missing data', () => {
  expect(providerOf(undefined)).toBe('claude');
  expect(isCodex({ provider: 'codex' })).toBe(true);
  expect(looksLikeCodexId('demo:.codex-work')).toBe(true);
  expect(looksLikeCodexId('report-codex-not-an-account')).toBe(false);
  expect(accountProvider({ provider: 'claude' }, '.codex-work')).toBe('claude');
  expect(accountProvider(undefined, '.antigravity')).toBe('antigravity');
  expect(accountProvider(undefined, '.anything', 'codex')).toBe('codex');
  expect(fallbackShort('.codex')).toBe('X');
  expect(fallbackShort('demo:.codex-work')).toBe('W');
  expect(fallbackShort('.claude')).toBe('?');
  expect(accountChipLabel({ name: 'Research', plan: 'Pro' }, '.codex-work', 'codex')).toBe('Research · Codex · Pro plan');
  expect(showsProviderTag('codex', 'Codex workshop')).toBe(false);
  expect(emptyOfficeHint([{ provider: 'antigravity', short: 'G' }])).toContain('Antigravity');
  expect(hasCodexPermission({ agents: [member('running')] })).toBe(false);
  expect(codexApprovalLabel('future-policy')).toBe('future-policy');
});

it('keeps archive lookup distinct from a live agent and encodes each route segment', () => {
  expect(terminalUrl('source/fixture?safe')).toBe('/api/agents/source%2Ffixture%3Fsafe/terminal');
  expect(sessionTerminalUrl('tool local', 'run/4')).toBe('/api/sessions/tool%20local/run%2F4/terminal');
  expect(sessionKey('tool local', 'run/4')).toBe('session:tool local:run/4');
  expect(sessionProjectName({ project: 'fixtures\\test-room\\', projectDir: '/different' })).toBe('test-room');
  const time = new Date(2026, 8, 24, 14, 21).getTime();
  expect(sessionEndedText(time, time + 60_000)).toContain('14:21');
  expect(sessionEndedText(0, now)).toBe('Session ended');
});
