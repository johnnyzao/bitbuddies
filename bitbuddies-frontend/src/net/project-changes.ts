import type { RoomInfo } from '../../../shared/types';

export type GitView = 'working' | 'staged' | 'outgoing';
export type GitLines = { added: number; removed: number };
export type GitFile = {
  path: string; working: string | null; staged: string | null; protected: boolean;
  workingLines?: GitLines; stagedLines?: GitLines;
};
export type GitStatus = {
  branch: string; upstream: string | null; ahead: number | null; behind: number | null;
  changed: number; files: GitFile[]; truncated: boolean;
};
export type GitCommit = { id: string; subject: string };
export type GitSummary = { repository: false } | { repository: true; status: GitStatus };
export type GitPatch = { repository: boolean; available: boolean; patch?: string; truncated?: boolean };
export type GitOutgoing = GitSummary & { commits?: GitCommit[]; truncated?: boolean };

export class ProjectChangesSource {
  constructor(private readonly demo: boolean) {}

  summary(room: RoomInfo, signal?: AbortSignal): Promise<GitSummary> {
    return this.demo ? Promise.resolve(demoSummary(room)) : this.get(room, 'status', signal);
  }

  details(room: RoomInfo, signal: AbortSignal): Promise<GitSummary> {
    return this.demo ? Promise.resolve(demoSummary(room)) : this.get(room, 'details', signal);
  }

  outgoing(room: RoomInfo, signal: AbortSignal): Promise<GitOutgoing> {
    if (this.demo) return Promise.resolve({ ...demoSummary(room),
      commits: [{ id: '98b5f25', subject: 'Add an invoice check' }] });
    return this.get(room, 'outgoing', signal);
  }

  patch(room: RoomInfo, view: 'working' | 'staged', file: GitFile, signal: AbortSignal): Promise<GitPatch> {
    if (!this.demo) return this.get(room, view, signal, file.path);
    const before = view === 'staged' ? 'export const limit = 8;' : 'export const limit = 12;';
    const after = file.path.endsWith('.md') ? '# Review notes' : view === 'staged' ? 'export const limit = 12;' : 'export const limit = 15;';
    return Promise.resolve({ repository: true, available: !file.protected,
      patch: (file[view] === '?' ? ['@@ -0,0 +1 @@', '+' + after, ''] :
        ['@@ -1 +1 @@', '-' + before, '+' + after, '']).join('\n') });
  }

  private async get<T>(room: RoomInfo, scope: GitView | 'status' | 'details', signal?: AbortSignal, path?: string): Promise<T> {
    const query = new URLSearchParams({ room: room.id, scope });
    if (path !== undefined) query.set('file', path);
    const deadline = AbortSignal.timeout(17_000);
    const result = await fetch('/api/project-changes?' + query, {
      cache: 'no-store', credentials: 'same-origin', signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
    });
    if ((scope === 'status' || scope === 'details') && result.status === 404) return { repository: false } as T;
    if (!result.ok) throw new Error('Project Git status unavailable');
    return await result.json() as T;
  }
}

function demoSummary(room: RoomInfo): GitSummary {
  const firstRoom = room.slot === 0;
  return { repository: true, status: {
    branch: 'main', upstream: firstRoom ? 'origin/main' : null,
    ahead: firstRoom ? 1 : null, behind: firstRoom ? 0 : null, changed: 2, truncated: false,
    files: [
      { path: 'src/limits.ts', staged: 'M', working: 'M', protected: false,
        workingLines: { added: 1, removed: 1 }, stagedLines: { added: 1, removed: 1 } },
      { path: 'docs/notes.md', staged: null, working: '?', protected: false, workingLines: { added: 1, removed: 0 } },
    ],
  } };
}
