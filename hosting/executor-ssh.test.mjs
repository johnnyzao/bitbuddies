import assert from 'node:assert/strict';
import test from 'node:test';
import { tunnelArguments } from './executor-ssh.mjs';

const config = {
  host: 'office.example.test', user: 'executor_alice',
  identityFile: '.runtime/ssh-fixture', knownHostsFile: '.runtime/known_hosts',
  localIngress: 4751, remoteIngress: 4581, previewFirst: 4800, previewBase: 5800, previewCount: 2,
};

test('executor SSH starts only pinned reverse loopback forwards', () => {
  const args = tunnelArguments(config);
  assert.ok(args.includes('StrictHostKeyChecking=yes'));
  assert.ok(args.includes('ExitOnForwardFailure=yes'));
  assert.ok(args.includes('-N'));
  assert.ok(args.includes('-T'));
  assert.deepEqual(args.slice(-7), [
    '-R', '127.0.0.1:4581:127.0.0.1:4751',
    '-R', '127.0.0.1:5800:127.0.0.1:4800',
    '-R', '127.0.0.1:5801:127.0.0.1:4801',
    'executor_alice@office.example.test',
  ]);
  assert.throws(() => tunnelArguments({ ...config, host: '-oProxyCommand=anything' }));
  assert.throws(() => tunnelArguments({ ...config, previewBase: config.remoteIngress }));
});
