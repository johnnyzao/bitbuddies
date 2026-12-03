import type { OfficeSnapshot } from '../../../shared/types';

export interface FolderOption {
  path: string;
  name: string;
  lastAt: number;
  sessions?: number;
}

export function spawnFolders(snapshot: Pick<OfficeSnapshot,'rooms' | 'agents'> | null | undefined): string[] {
  const rooms = snapshot?.rooms ?? [];
  type Project = {path:string;last:number;order:number};
  const live = new Map<string,Project>();
  for (const [order,room] of rooms.entries()) {
    if (!room.id.startsWith('demo:') && /^(?:\/|[a-z]:[\\/])/i.test(room.path ?? '')) {
      live.set(room.id,{path:room.path,last:0,order});
    }
  }
  for (const agent of snapshot?.agents ?? []) {
    const project = live.get(agent.roomId);
    const activity=agent.lastEventAt ?? 0;
    if (project && activity > project.last) project.last = activity;
  }
  const best = new Map<string,Project>();
  for (const project of live.values()) {
    const previous = best.get(project.path);
    if (!previous || previous.last < project.last) best.set(project.path,project);
  }
  return Array.from(best.values()).sort((a,b)=>b.last-a.last || a.order-b.order).map(project=>project.path);
}

function rootSegments(path: string): RegExpExecArray | null {
  return /^(\/(?:Users|home)\/[^/]+)(?=\/|$)/.exec(path) ?? /^([a-z]:\\Users\\[^\\]+)(?=\\|$)/i.exec(path);
}

export function shortPath(path: string): string {
  const prefix = rootSegments(path)?.[0];
  return prefix ? `~${path.slice(prefix.length)}` : path;
}

/** The current edit is not owned by an asynchronous list refresh. */
export class SpawnProjectChoice {
  #options: readonly FolderOption[] = [];
  #choice: {mode:'recent'|'custom';path:string} = {mode:'recent',path:''};

  get options() { return this.#options; }
  get path() { return this.#choice.path; }
  get custom() { return this.#choice.mode === 'custom'; }

  refresh(options: readonly FolderOption[], preferred: string): void {
    const unique = new Map<string,FolderOption>();
    for (const folder of options) if (folder?.path && typeof folder.path === 'string' && !unique.has(folder.path)) unique.set(folder.path,folder);
    this.#options = [...unique.values()];
    if (this.custom) return;
    const current = this.path;
    if (current) {
      if (!unique.has(current)) this.enterPath(current);
    } else if (unique.size) {
      this.#choice = {mode:'recent',path:unique.has(preferred) ? preferred : this.#options[0].path};
    } else this.enterPath('');
  }

  enterPath(value: string): void { this.#choice = {mode:'custom',path:value.trim()}; }
  select(path: string): void { if (this.#options.some(folder=>folder.path===path)) this.#choice = {mode:'recent',path}; }
}
