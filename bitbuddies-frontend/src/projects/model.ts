import type { AgentInfo, OfficeSnapshot, Provider } from '../../../shared/types';
import { projectPathKey } from '../ui/project-icons';
import { projectFolder } from '../ui/codex-workspace';

export interface Repo {
  fullName: string;
  description: string | null;
  language: string | null;
  private: boolean;
  branch: string;
  updatedAt: string;
  url: string;
  ci?: string;
}
export interface Catalog {
  status: 'ok' | 'loading' | 'unavailable' | 'partial' | 'unauthorized';
  repos: Repo[];
  localProjects?: { project: string; fullName: string }[];
}
export interface Issue {
  number: number;
  title: string;
  url: string;
  body?: string;
}
export interface Detail {
  status: Catalog['status'];
  issues: Issue[];
  pulls: Issue[];
  releases: { name: string; url: string }[];
  runs: { name: string; url: string; status: string; conclusion: string | null }[];
  files: { name: string; url: string; type: string }[];
  readme?: string;
}
export interface Folders {
  root: string;
  projects: string[];
  ready: boolean;
}
export interface Group {
  id: number;
  name: string;
  parent: number;
}
export interface Task {
  key: string;
  title: string;
  stage: number;
  issue?: Issue;
  engine?: Provider;
  agent?: string;
}
export interface Personalization {
  name?: string;
  desc?: string;
  art?: number;
  group?: number;
  fav?: boolean;
  color?: string;
  tags?: string;
  folder?: string;
  repo?: string;
  created?: number;
}
export interface Preferences {
  theme: 'dia' | 'noite';
  mode: 'grid' | 'list' | 'tree';
  groups: Group[];
  open: number[];
  projects: Record<string, Personalization>;
  tasks: Record<string, Task[]>;
  stages: Record<string, number>;
}
export interface Project {
  id: number;
  key: string;
  name: string;
  desc: string;
  folder?: string;
  repo?: Repo;
  art: number;
  group: number;
  fav: boolean;
  updated: number;
  color: string;
  tags: string;
  agents: AgentInfo[];
  localPath?: string;
}

export const palette = ['#77cbe9', '#bd9afe', '#f7b467', '#77d3a6', '#ec90ac', '#9eaec8'];
const presets: [RegExp, number, number][] = [
  [/bitbuddies/i, 0, 0],
  [/quinas|hotel/i, 1, 1],
  [/ouro|football|soccer/i, 2, 1],
  [/lusofolio|inventory/i, 3, 0],
  [/vela|boat/i, 4, 0],
  [/skills|script|tool|cli\b/i, 5, 2],
  [/fuga|game/i, 6, 1],
  [/conta|finance/i, 7, 0],
  [/scent|perfume/i, 8, 0],
  [/portfolio|website/i, 9, 3],
  [/atlas|book/i, 10, 4],
  [/profile/i, 11, 3],
];

export function descendants(groups: Group[], id: number): number[] {
  const found = new Set([id]);
  for (const parent of found) for (const child of groups) if (child.parent === parent) found.add(child.id);
  return [...found];
}

export function buildProjects(catalog: Catalog, folders: Folders, prefs: Preferences): Project[] {
  const repos = new Map(catalog.repos.map((r) => [r.fullName.toLowerCase(), r]));
  const origins = new Map(catalog.localProjects?.map((item) => [item.project, item.fullName.toLowerCase()]));
  const linked = new Set<string>();
  const result: Project[] = [];
  function add(key: string, folder?: string, repository?: string) {
    const custom = prefs.projects[key] ?? {};
    const repo = repository ? repos.get(repository.toLowerCase()) : undefined;
    if (repo) linked.add(repo.fullName.toLowerCase());
    const raw = folder || repo?.fullName.split('/')[1] || custom.name || key;
    const preset = presets.find(([pattern]) => pattern.test(raw));
    const hash = [...raw].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 0);
    const art = custom.art ?? preset?.[1] ?? hash % 12;
    const group = custom.group ?? preset?.[2] ?? 6;
    const display = raw
      .replace(/[-_]+/g, ' ')
      .replace(/\b[a-z]/g, (c) => c.toUpperCase())
      .replace(/^Bitbuddies$/i, 'BitBuddies')
      .replace(/^Github /, 'GitHub ')
      .replace(/ (A|De|Da|Do|Dos|Das) /g, (part) => part.toLowerCase());
    result.push({
      key,
      id: result.length,
      folder,
      repo,
      name: custom.name || display,
      desc: custom.desc || repo?.description || '',
      art,
      group,
      fav: custom.fav ?? false,
      updated: Date.parse(repo?.updatedAt || '') || custom.created || 0,
      color: custom.color || palette[art % palette.length],
      tags: custom.tags || '',
      agents: [],
      localPath: folder ? projectFolder(folders.root, folder) : undefined,
    });
  }
  for (const folder of folders.projects) {
    const key = 'folder:' + projectPathKey(projectFolder(folders.root, folder));
    add(key, folder, prefs.projects[key]?.repo ?? origins.get(folder));
  }
  for (const repo of catalog.repos) {
    const name = repo.fullName.toLowerCase();
    const folder = prefs.projects['repo:' + name]?.folder;
    if (!linked.has(name)) add('repo:' + name, folder && folders.projects.includes(folder) ? folder : undefined, name);
  }
  for (const [key, custom] of Object.entries(prefs.projects))
    if (key.startsWith('custom:')) {
      add(key, custom.folder && folders.projects.includes(custom.folder) ? custom.folder : undefined, custom.repo);
    }
  return result;
}

export function assignAgents(projects: Project[], snapshot: OfficeSnapshot): void {
  const rooms = new Map(snapshot.rooms.map((room) => [room.id, projectPathKey(room.path)]));
  for (const project of projects) {
    const path = project.localPath && projectPathKey(project.localPath);
    project.agents = path
      ? snapshot.agents
          .filter((agent) => {
            const room = rooms.get(agent.roomId);
            return (
              agent.kind === 'main' &&
              agent.status !== 'offline' &&
              !!room &&
              (room === path || room.startsWith(path + '/'))
            );
          })
          .sort((a, b) => b.lastEventAt - a.lastEventAt)
      : [];
    project.updated = Math.max(project.updated, project.agents[0]?.lastEventAt || 0);
  }
}

export function tasksFor(p: Project, prefs: Preferences, detail?: Detail): Task[] {
  const issues = (detail?.issues || []).map((issue) => {
    const key = 'issue:' + p.repo!.fullName.toLowerCase() + '#' + issue.number;
    return { key, title: issue.title, issue, stage: prefs.stages[key] ?? 0 };
  });
  return [...(prefs.tasks[p.key] || []), ...issues];
}

export function safeGitHubUrl(url: string): string | undefined {
  try {
    const u = new URL(url);
    if (u.origin === 'https://github.com' && !u.username && !u.password) return u.href;
  } catch {
    /* No link for a missing or malformed URL. */
  }
}
