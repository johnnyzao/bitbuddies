// Browser boundary for the local interactive terminal.
import { isDemoId } from '../../../shared/timeline';
import type { AgentInfo, PtyInfo } from '../../../shared/types';
import { providerOf } from './provider';
import { tr } from '../../../shared/i18n';

/**
 * Just the lead agent of a Claude Code session: Codex has no record of sessions or `--resume` here, and the demo
 * agents don't really exist.
 */
export function ptyControllable(a: Pick<AgentInfo, 'id' | 'kind' | 'provider'> | null | undefined): boolean {
  return !!a && a.kind === 'main' && providerOf(a) === 'claude' && !isDemoId(a.id);
}

export async function postPty(path: string, data: unknown): Promise<unknown> {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data ?? {}),
  }).catch(() => { throw new Error(tr("BitBuddies didn't respond")); });
  if (response.status === 204) return;
  const payload: unknown = await response.json().catch(() => undefined);
  if (response.ok) return payload;
  const message = record(payload)?.error;
  throw new Error(typeof message === 'string' ? message : tr("error {0}", [response.status]));
}

const SIZE = { cols: 120, rows: 32 };

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' ? value as Record<string, unknown> : undefined;
}

async function openTerminal(path: string, request: object): Promise<PtyInfo | undefined> {
  const term = record(await postPty(path, request));
  // Never connect a PTY stream to an incomplete receipt.
  if (typeof term?.id !== 'string' || !term.id || typeof term.pid !== 'number'
    || typeof term.agentId !== 'string' || typeof term.account !== 'string'
    || typeof term.cwd !== 'string' || typeof term.startedAt !== 'number') return;
  return term as unknown as PtyInfo;
}

/** Claude Code's new session in the indicated folder (and account). */
export function createPty(cwd: string, account?: string): Promise<PtyInfo | undefined> {
  return openTerminal('/api/pty', { cwd, account, ...SIZE });
}

export async function createAntigravityPty(project: string): Promise<PtyInfo> {
  const pty = await openTerminal('/api/pty/antigravity', { project, ...SIZE }).catch((error: unknown) => {
    if (error instanceof Error) {
      if (error.message === 'Antigravity needs a project folder on the host') throw new Error(tr("Antigravity needs a project folder on the host"));
      if (error.message === 'Antigravity terminal is not connected to the host') throw new Error(tr("Antigravity terminal is not connected to the host"));
    }
    throw new Error(tr("Could not open the Antigravity terminal"));
  });
  if (pty?.provider !== 'antigravity' || pty.project !== project) throw new Error(tr("Could not open the Antigravity terminal"));
  return pty;
}

/** Opens, or reuses, a host terminal attached to a Claude Code background session without stopping it. */
export async function attachClaudeJob(agentId: string): Promise<PtyInfo> {
  const pty = await openTerminal(`/api/agents/${encodeURIComponent(agentId)}/attach`, SIZE);
  if (pty?.provider !== 'claude' || pty.agentId !== agentId) throw new Error(tr("Could not open Claude Code on the host"));
  return pty;
}

/** Host terminals run behind the Docker bridge. */
export const hostTerminal = (pty: Pick<PtyInfo, 'provider'>): boolean => pty.provider === 'antigravity' || pty.provider === 'claude';

/** Close the session at another terminal and continue the same conversation here. */
export function takeoverAgent(agentId: string): Promise<PtyInfo | undefined> {
  return openTerminal(`/api/agents/${encodeURIComponent(agentId)}/takeover`, SIZE);
}

/** Close the agent (here or at another terminal). */
export async function stopAgent(agentId: string): Promise<void> {
  await postPty(`/api/agents/${encodeURIComponent(agentId)}/stop`, {});
}

/** Dismiss the agent from the live office until reopened from history or resumed in the terminal. */
export async function dismissAgent(agentId: string): Promise<void> {
  await postPty(`/api/agents/${encodeURIComponent(agentId)}/dismiss`, {});
}

export async function closePty(id: string): Promise<void> {
  await postPty(`/api/pty/${encodeURIComponent(id)}/close`, {});
}
