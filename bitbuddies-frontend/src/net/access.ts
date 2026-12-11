import type { AccessInfo } from '../../../shared/types';

const REQUIRED_FLAGS = ['remote', 'local', 'permissions', 'messages', 'terminal'] as const;
type Navigate = (path: string) => void;

function samePolicy(left: AccessInfo, right: AccessInfo): boolean {
  const values = Object.entries(left);
  return values.length === Object.keys(right).length &&
    values.every(([key, value]) => value === right[key as keyof AccessInfo]);
}

function decodePolicy(document: unknown): AccessInfo | undefined {
  if (typeof document !== 'object' || document === null ||
      !REQUIRED_FLAGS.every(flag => typeof Reflect.get(document, flag) === 'boolean')) return;
  const policy = document as AccessInfo;
  return { ...policy, spawn: policy.spawn === true };
}

export function isLoopbackHostname(hostname: string): boolean {
  let host = hostname.toLowerCase();
  if (host.startsWith('[')) host = host.slice(1);
  if (host.endsWith(']')) host = host.slice(0, -1);
  if (host === '::1' || host === 'localhost' || host.endsWith('.localhost')) return true;
  const parts = host.split('.');
  return parts.length === 4 && parts.shift() === '127' && parts.every(octet => /^[0-9]{1,3}$/.test(octet));
}

/**
 * Whether this page acts as the office owner. On the host that means a loopback address; from
 * another machine it needs a remote session with full access.
 */
export function ownerAccess(policy: AccessInfo = access(), hostname = globalThis.location?.hostname ?? ''): boolean {
  return policy.remote ? policy.owner === true : isLoopbackHostname(hostname);
}

/** Whether host actions (open a folder, a file or a preview on the desktop) appear before this person. */
export function onHost(policy: AccessInfo = access(), hostname = globalThis.location?.hostname ?? ''): boolean {
  return !policy.remote && isLoopbackHostname(hostname);
}

export function fallbackAccess(hostname: string): AccessInfo {
  const trustedHost = isLoopbackHostname(hostname);
  return {
    remote: false, local: trustedHost, permissions: trustedHost,
    messages: trustedHost, terminal: trustedHost, spawn: false,
  };
}

class BrowserPolicy {
  private policy: AccessInfo | null = null;
  private readonly subscribers = new Set<() => void>();

  get current(): AccessInfo {
    return this.policy ?? fallbackAccess(globalThis.location?.hostname ?? '');
  }

  subscribe(listener: () => void): () => void {
    this.subscribers.add(listener);
    return () => { this.subscribers.delete(listener); };
  }

  accept(input: unknown): void {
    const next = decodePolicy(input);
    if (!next) return;
    const previous = this.policy;
    this.policy = next;
    if (previous && samePolicy(previous, next)) return;
    for (const listener of this.subscribers) listener();
  }

  resetForTest(next: AccessInfo | null): void {
    this.policy = next;
  }
}

const policy = new BrowserPolicy();
const openLogin: Navigate = path => location.assign(path);
const LOGIN_PAGE = '/circuit/login/';
export const ACCESS_TIMEOUT_MS = 5_000;

export function onAccessChange(listener: () => void): () => void {
  return policy.subscribe(listener);
}

export function access(): AccessInfo {
  return policy.current;
}

export async function loadAccess(fetchImpl: typeof fetch = fetch, go: Navigate = openLogin): Promise<AccessInfo> {
  try {
    const response = await fetchImpl('/api/access', {
      credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(ACCESS_TIMEOUT_MS),
    });
    if (response.status === 401) go(LOGIN_PAGE);
    else if (response.ok) policy.accept(await response.json());
  } catch {
    // Keep the last accepted policy when reconnecting to a temporarily unavailable server.
  }
  return policy.current;
}

export async function remoteLogout(fetchImpl: typeof fetch = fetch, go: Navigate = openLogin): Promise<boolean> {
  let succeeded: boolean;
  let destination = LOGIN_PAGE;
  try {
    const response = await fetchImpl('/api/remote/logout', {
      method: 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: { 'Content-Type': 'application/json' }, body: '{}',
    });
    succeeded = response.ok;
    if (succeeded && response.headers.get('content-type')?.includes('application/json')) {
      const body = await response.json().catch(() => undefined);
      if (body?.signOut === '/office-sign-out') destination = body.signOut;
    }
  } catch {
    return false;
  }
  if (succeeded) go(destination);
  return succeeded;
}

export function setAccess(next: AccessInfo | null): void {
  policy.resetForTest(next);
}
