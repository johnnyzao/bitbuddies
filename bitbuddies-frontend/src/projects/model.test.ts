import { describe, expect, it } from 'vitest';
import type { OfficeSnapshot } from '../../../shared/types';
import {
  assignAgents,
  buildProjects,
  descendants,
  safeGitHubUrl,
  tasksFor,
  type Catalog,
  type Preferences,
  type Repo,
} from './model';

const folders = { root: 'C:\\Work', projects: ['Local'], ready: true };
function preferences(): Preferences {
  return { theme: 'noite', mode: 'grid', open: [], groups: [], projects: {}, tasks: {}, stages: {} };
}
function repo(fullName: string): Repo {
  return {
    fullName,
    description: null,
    language: null,
    private: true,
    updatedAt: '2026-03-01',
    branch: 'main',
    url: 'https://github.com/' + fullName,
  };
}
const catalog: Catalog = {
  status: 'ok',
  repos: [repo('org/renamed'), repo('other/local')],
  localProjects: [{ project: 'Local', fullName: 'Org/Renamed' }],
};
describe('project center', () => {
  it('uses the origin regardless of folder name, never a guess based on a repository name', () => {
    const p = buildProjects(catalog, folders, preferences());
    expect(p.map((row) => [row.folder, row.repo?.fullName])).toEqual([
      ['Local', 'org/renamed'],
      [undefined, 'other/local'],
    ]);
    expect(buildProjects({ ...catalog, localProjects: [] }, folders, preferences())).toHaveLength(3);
  });
  it('keeps preferences attached to the local path when GitHub is unavailable', () => {
    const prefs = preferences();
    const local = buildProjects(catalog, folders, prefs)[0];
    prefs.projects[local.key] = { name: 'A', fav: true, group: 3, art: 7 };
    expect(buildProjects({ status: 'unavailable', repos: [] }, folders, prefs)[0]).toMatchObject({
      name: 'A',
      fav: true,
      group: 3,
      art: 7,
    });
  });
  it('allows an explicit repository override without changing the origin', () => {
    const prefs = preferences();
    prefs.projects[buildProjects(catalog, folders, prefs)[0].key] = { repo: 'other/local' };
    expect(buildProjects(catalog, folders, prefs).map((p) => p.repo?.fullName)).toEqual(['other/local', 'org/renamed']);
  });
  it('only associates sessions in the exact folder and its descendants', () => {
    const p = buildProjects(catalog, folders, preferences());
    const rooms = ['C:/Work/LOCAL', 'C:/Work/Local/src', 'C:/Work/LocalTwo'].map((path, id) => ({
      path,
      id: String(id),
    }));
    const agents = rooms.map((room) => ({
      id: room.id,
      roomId: room.id,
      kind: 'main',
      status: 'working',
      lastEventAt: 1,
    }));
    assignAgents(p, { rooms, agents } as OfficeSnapshot);
    expect(p[0].agents.map((a) => a.id)).toEqual(['0', '1']);
    expect(p[1].agents).toEqual([]);
  });
  it('keeps local task order and scopes GitHub progress to repository and issue number', () => {
    const prefs = preferences();
    const projects = buildProjects(catalog, folders, prefs);
    prefs.stages['issue:org/renamed#3'] = 2;
    const detail = {
      status: 'ok' as const,
      files: [],
      releases: [],
      runs: [],
      pulls: [],
      issues: [{ title: 'Fix', number: 3, url: 'https://github.com/org/renamed/issues/3' }],
    };
    expect(projects.map((p) => tasksFor(p, prefs, detail)[0].stage)).toEqual([2, 0]);
  });
  it('traverses nested groups and never follows a cycle indefinitely', () => {
    expect(
      descendants(
        [
          { id: 1, parent: 3, name: 'a' },
          { id: 2, parent: 1, name: 'b' },
          { id: 3, parent: 2, name: 'c' },
        ],
        1,
      ),
    ).toEqual([1, 2, 3]);
  });
  it('keeps only direct GitHub links', () => {
    expect(safeGitHubUrl('https://github.com/org/abc')).toBe('https://github.com/org/abc');
    for (const value of [
      'javascript:1',
      'https://github.com.attacker.test',
      'https://user:pass@github.com',
      'http://github.com',
    ])
      expect(safeGitHubUrl(value)).toBeUndefined();
  });
});
