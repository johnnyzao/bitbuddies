import assert from 'node:assert/strict';
import { test } from 'node:test';
import { summarizeOffice } from '../identity/assets/workspace/office-summary/office-summary.js';

const agent = (id, status, fields = {}) => ({ id, status, updated_at: 5_000, ...fields });
const job = (started_at, background = false, monitor = false) => ({ started_at, background, monitor });
const office = sessions => [{ id: 'Oficina', sessions }];

test('foreground counts at ten seconds and leaves the working count', () => {
  const projects = office([agent('a', 'working', { shells: [job(2_000), job(1_000, true)], status_since: 3_000 })]);
  const early = summarizeOffice(projects, 12_999);
  assert.equal(early.nextShellAt, 13_000);
  assert.equal(early.counts.working, 1);
  assert.deepEqual(early.shells.map(wait => [wait.count, wait.since]), [[1, 1_000]]);
  const now = summarizeOffice(projects, 13_000);
  assert.equal(now.counts.working, 0);
  assert.deepEqual(now.shells.map(wait => [wait.count, wait.since]), [[2, 1_000]]);
});

test('a detached command remains visible through the next turn and disappears on completion', () => {
  const child = agent('child', 'shell', { parent: 'parent', shells: [job(300, true)] });
  const turn = summarizeOffice(office([agent('parent', 'working'), child]), 15_000);
  assert.equal(turn.counts.working, 1);
  assert.deepEqual(turn.shells.map(wait => [wait.session.id, wait.count]), [['child', 1]]);
  const wait = summarizeOffice(office([agent('parent', 'shell'), child]), 15_000);
  assert.deepEqual(wait.shells.map(wait => [wait.session.id, wait.count]), [['parent', 1]]);
  const completed = summarizeOffice(office([agent('parent', 'idle'), agent('child', 'done', { parent: 'parent' })]), 15_000);
  assert.deepEqual(completed.shells, []);
});

test('shell sessions count jobs, prefer the command clock, and inherit known background jobs', () => {
  const result = summarizeOffice(office([
    agent('old', 'shell', { shells: [job(100, true, true), job(200, true)] }),
    agent('parent', 'shell'),
    agent('child', 'done', { parent: 'parent', shells: [job(300, true), job(150)] }),
    agent('grandchild', 'done', { parent: 'child', shells: [job(400, true)] }),
    agent('registry-only', 'shell'),
    agent('pending', 'waiting', { shells: [job(50)] }),
    agent('outside', 'offline'),
  ]), 15_000);
  assert.deepEqual(result.shells.map(wait => [wait.session.id, wait.count, wait.since]), [
    ['old', 2, 200], ['parent', 2, 300], ['registry-only', 1, 5_000],
  ]);
  assert.equal(result.counts.agents, 6);
  assert.equal(result.counts.waiting, 1);
  assert.equal(result.counts.subagents, 0);
});
