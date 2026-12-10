import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { createHmac } from 'node:crypto';

const MAX_SNAPSHOT = 4 * 1024 * 1024;
const keyPattern = /^[a-f0-9]{64}$/;
const statuses = new Set(['working', 'waiting', 'idle', 'shell', 'done', 'offline']);
const providers = new Set(['codex', 'claude', 'antigravity']);
const id = value => typeof value === 'string' && value.length > 0 && value.length <= 2048;
const text = (value, limit = 120) => typeof value === 'string' ? value.slice(0, limit) : '';
const number = value => Number.isSafeInteger(value) ? value : 0;

export function executorBinding(entry, key) {
  return createHmac('sha256', key)
    .update(JSON.stringify(['office-executor-v1', entry.host, entry.owner, entry.http.origin]))
    .digest('hex');
}

function project(snapshot) {
  if (!Array.isArray(snapshot?.rooms) || !Array.isArray(snapshot.agents) || !Array.isArray(snapshot.accounts)) {
    throw new Error('Invalid executor snapshot');
  }
  const rooms = snapshot.rooms.filter(room => id(room?.id)).map(room => ({
    id: room.id, name: text(room.name), seed: number(room.seed), slot: number(room.slot), createdAt: number(room.createdAt),
  }));
  const roomIds = new Set(rooms.map(room => room.id));
  const accounts = new Map(snapshot.accounts.filter(account => id(account?.id)).map(account => [account.id, text(account.name)]));
  const agents = snapshot.agents.filter(agent => id(agent?.id) && id(agent.sessionId)
    && statuses.has(agent.status) && roomIds.has(agent.roomId)
    && (agent.kind === 'main' || agent.kind === 'sub')).map(agent => ({
    id: agent.id, sessionId: agent.sessionId, roomId: agent.roomId, kind: agent.kind,
    parentId: id(agent.parentId) ? agent.parentId : undefined,
    account: text(accounts.get(agent.account) || agent.account),
    name: text(agent.name), look: agent.look === 'f' ? 'f' : 'm', seed: number(agent.seed),
    appearanceSeed: Number.isSafeInteger(agent.appearanceSeed) ? agent.appearanceSeed : undefined,
    provider: providers.has(agent.provider) ? agent.provider : undefined,
    status: agent.status, statusSince: number(agent.statusSince), startedAt: number(agent.startedAt),
    lastEventAt: number(agent.lastEventAt), tokensIn: number(agent.stats?.tokensIn), tokensOut: number(agent.stats?.tokensOut),
  }));
  // Session text and project paths belong to the owning origin, not to the shared floor.
  return { rooms, agents };
}

async function snapshot(entry, session) {
  const key = (await readFile(entry.keyFile, 'utf8')).trim();
  if (!keyPattern.test(key)) throw new Error('Executor key unavailable');
  return new Promise((resolve, reject) => {
    const request = http.get(new URL('/api/snapshot', entry.http), {
      headers: {
        host: entry.authority,
        'x-bitbuddies-office-key': key,
        'x-bitbuddies-browser-proof': createHmac('sha256', key)
          .update(session.owner + '\0' + session.cookie).digest('hex'),
      },
      signal: AbortSignal.timeout(1600),
    }, async response => {
      try {
        if (response.statusCode !== 200) throw new Error('Executor is unavailable');
        const parts = [];
        let length = 0;
        for await (const part of response) {
          length += part.length;
          if (length > MAX_SNAPSHOT) throw new Error('Executor snapshot too large');
          parts.push(part);
        }
        resolve({ binding: executorBinding(entry, key), ...project(JSON.parse(Buffer.concat(parts).toString('utf8'))) });
      } catch (error) {
        response.destroy();
        reject(error);
      }
    });
    request.on('error', reject);
  });
}

export async function buildPlant(executors, current, session) {
  const entries = [...executors.values()].filter(entry => entry.owner === session.owner && entry !== current);
  return Promise.all(entries.map(async entry => {
    const floor = await snapshot(entry, session).catch(() => undefined);
    return { name: entry.name, origin: entry.origin, online: !!floor, ...floor };
  }));
}
