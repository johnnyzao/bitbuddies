import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

const profile = process.env.CODEX_HOME;
if (process.env.OPENAI_API_KEY) process.exit(3);
const account = await readFile(join(profile, 'fixture-login'), 'utf8').catch(() => '');
if (!['FixtureAlice', 'FixtureBob'].includes(account)) process.exit(1);
if (process.argv[2] === 'login' && process.argv[3] === 'status') process.exit(0);
if (process.argv[2] !== 'app-server') process.exit(2);
const threadId = account === 'FixtureAlice' ? '01234567-0123-4567-89ab-0123456789ab' : '31234567-0123-4567-89ab-0123456789ab';
const turnId = 'synthetic-turn';
const send = msg => process.stdout.write(JSON.stringify(msg) + '\n');
const respond = (id, result) => send({ id, result });
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params } = JSON.parse(line);
  if (method === 'initialize') respond(id, {});
  if (method === 'thread/start') respond(id, { thread: { id: threadId, cwd: params.cwd } });
  if (method === 'thread/unsubscribe') respond(id, {});
  if (method === 'turn/start') {
    respond(id, { turn: { id: turnId } });
    send({ method: 'item/completed', params: { threadId, turnId, item: { type: 'agentMessage', text: 'Ran as ' + account } } });
    send({ method: 'turn/completed', params: { threadId, turn: { id: turnId, status: 'completed' } } });
  }
}
