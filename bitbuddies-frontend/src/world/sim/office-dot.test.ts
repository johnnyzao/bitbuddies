import { describe, expect, it } from 'vitest';
import type { AgentInfo } from '../../../../shared/types';
import { bitbuddiesAppearance } from '../../art/character/cast';
import { readOfficeDot } from '../../net/office-dot';
import { PathFinder } from '../path/astar';
import { BLOCKED, FREE, WalkGrid } from '../path/grid';
import { Character } from './character';
import { advanceOfficeActor } from './office-actor-clock';
import { DOT_RESIDENT_ID, OfficeDot } from './office-dot';
import { advanceOfficeRoute, createOfficeRoute } from './office-route';
import { runOfficeStep } from './office-step';

const start = 100_000;
const requestId = 'dot_1234567890abcdef12345678';
const secondId = 'dot_abcdef1234567890abcdef12';
const request = { requestId, sessionId: 'target-thread', dot: 'Salazar', status: 'working', createdAt: start };
const view = { linked: true, dot: 'Salazar', linkedAt: start - 500, requests: [request] };
const agent: AgentInfo = {
  id: 'target', sessionId: 'target-thread', name: 'Codex', provider: 'codex',
  kind: 'main', look: 'm', roomId: 'project', role: '', title: '', account: '', status: 'working',
  stats: { toolCalls: 0, tokensIn: 0, tokensOut: 0, subagents: 0 },
  startedAt: start, lastEventAt: start, statusSince: start, recent: [], tasks: [], seed: 1,
  dot: { requestId, name: 'Salazar' },
};

function fixture(override: Partial<AgentInfo> = {}) {
  const grid = new WalkGrid(40, 20);
  grid.fill(1, 1, 37, 17, FREE);
  const finder = new PathFinder(grid);
  const dot = new OfficeDot(bitbuddiesAppearance);
  const receiver = new Character({ ...agent, ...override }, bitbuddiesAppearance(1));
  receiver.placeAtTile(5, 3);
  receiver.arriving = true;
  const stage = { grid, actors: new Map([[receiver.id, receiver]]), reception: { x: 1, y: 1, w: 15, h: 12 } };
  const departed = new Set<string>();
  const advance = (at: number) => {
    dot.update(stage, .05, at);
    for (const guest of stage.actors.values()) advanceOfficeActor({
      discard: character => { character.queue = []; },
      execute: (character, step, dt) => runOfficeStep({
        inspect: () => undefined, dock: () => {}, emit: () => {},
        route: (actor, walk, seconds) => {
          if (walk.t !== 'go') return true;
          const route = walk.route ?? createOfficeRoute(grid, finder, actor, walk, false);
          if (!route) return true;
          walk.route = route;
          return advanceOfficeRoute(actor, walk, route, seconds);
        },
      }, character, step, dt, at),
      plan: (person, now) => {
        if (dot.planArrival(person, grid, finder, now)) return true;
        if (!departed.has(person.id)) {
          departed.add(person.id);
          person.arriving = false;
          person.queue.push({ t: 'go', tx: 26, ty: 5 });
          return true;
        }
        return false;
      },
      wait: () => {},
    }, guest, .05, at);
  };
  return { dot, receiver, stage, finder, advance, departed };
}

describe('office Dot reception', () => {
  it('uses a fixed post and signals receipt even before the session is bound', () => {
    const { dot, stage } = fixture();
    dot.update(stage, 0, start);
    expect(dot.actor).toBeNull();
    dot.accept(readOfficeDot({ ...view, requests: [{ ...request, sessionId: null, status: 'queued' }] }));
    dot.update(stage, 0, start);
    expect(dot.actor).toMatchObject({ id: DOT_RESIDENT_ID, tx: 8, ty: 5, held: 'papers', icon: 'chat' });
    const { x, y } = dot.actor!;
    dot.update(stage, .05, start + 10_000);
    expect(dot.actor).toMatchObject({ x, y, pose: 'stand', icon: null });
    dot.accept(null);
    expect(dot.actor).toBeNull();
  });

  it('hands off once in the reception and only then lets the new agent head for its project', () => {
    const { dot, stage, receiver, advance, departed } = fixture();
    dot.accept(readOfficeDot(view));
    const rendered = new Set<number>();
    for (let t = 0; t <= 12_000; t += 50) {
      advance(start + t);
      if (!dot.pass) continue;
      rendered.add(dot.pass.at);
      expect(dot.pass.requestId).toBe(requestId);
      expect(dot.actor).toMatchObject({ tx: 8, ty: 5, pose: 'talk' });
      expect(receiver).toMatchObject({ tx: 7, ty: 5, arriving: true });
      expect(departed.has(receiver.id)).toBe(false);
    }
    expect(rendered.size).toBe(1);
    expect(stage.grid.walkable(dot.actor!.tx, dot.actor!.ty)).toBe(true);
    expect(receiver.tx).toBeGreaterThan(16);
    expect(receiver.info.status).toBe('working');
  });

  it('sequences two arrivals through the same reception post without dropping the second', () => {
    const { dot, stage, advance } = fixture();
    const second = { ...request, requestId: secondId, sessionId: 'second-thread' };
    const guest = new Character({
      ...agent, id: 'other', sessionId: second.sessionId, dot: { name: 'Salazar', requestId: secondId },
    }, bitbuddiesAppearance(2));
    guest.placeAtTile(2, 3);
    guest.arriving = true;
    stage.actors.set(guest.id, guest);
    dot.accept(readOfficeDot({ ...view, requests: [second, request] }));
    const passes = new Set<string>();
    for (let t = 0; t <= 14_000; t += 50) {
      advance(start + t);
      if (dot.pass) passes.add(dot.pass.requestId);
      expect(dot.actor).toMatchObject({ tx: 8, ty: 5 });
    }
    expect([...passes]).toEqual([requestId, secondId]);
    expect(guest.tx).toBeGreaterThan(16);
  });

  it('does not redirect a regular agent, a seated session, an old link, or an unreachable arrival', () => {
    for (const condition of ['unlinked-agent', 'already-in-office', 'old-link', 'blocked']) {
      const { dot, receiver, stage, finder } = fixture(condition === 'unlinked-agent' ? { dot: undefined } : {});
      if (condition === 'already-in-office') receiver.arriving = false;
      if (condition === 'blocked') stage.grid.fill(6, 0, 1, 20, BLOCKED);
      dot.accept(readOfficeDot(condition === 'old-link' ? { ...view, linkedAt: start + 10 } : view));
      const at = condition === 'old-link' ? start + 130_000 : start;
      dot.update(stage, 0, at);
      expect(dot.planArrival(receiver, stage.grid, finder, at)).toBe(false);
      expect(dot.pass).toBeNull();
    }
  });
});
