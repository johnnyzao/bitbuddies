import { createHash } from 'node:crypto';

/** Match one recorded thread. Never infer the Dot from the active link or project. */
export function dotCoauthorTrailer(requests, sessionId) {
  if (!sessionId || !Array.isArray(requests)) return null;
  const matches = requests.filter(request => request?.sessionId === sessionId);
  if (matches.length !== 1) return null;
  const [request] = matches;
  if (!/^dot_[0-9a-f]{24}$/.test(request.requestId ?? '')) return null;
  const name = typeof request.dot === 'string' ? request.dot.trim() : '';
  if (!name || [...name].length > 40 || /[<>\p{C}\p{Zl}\p{Zp}]/u.test(name)) return null;
  const id = createHash('sha256').update(name).digest('hex').slice(0, 16);
  return `Co-authored-by: ${name} <dot-${id}@bitbuddies.invalid>`;
}
