import type { AgentInfo } from '../../../../shared/types';
import type { ArtModule } from '../../art/api';
import { SALAZAR_PARTS } from '../../art/character/office-salazar';
import { readDotAvatarPixels } from '../../art/dot-avatar-pixels';
import { dotBody, dotStyleKey, type DotRequest, type OfficeDotView } from '../../net/office-dot';
import { RECEPTION_ID } from '../layout/core';
import type { TileRect } from '../layout/types';
import { FREE, type WalkGrid } from '../path/grid';
import type { PathFinder } from '../path/astar';
import { Character, facing } from './character';
import { createOfficeRoute } from './office-route';
import type { Step } from './steps';

export const DOT_RESIDENT_ID = 'office:dot-resident';
const FRESH_MS = 120_000;
const TICKET_WAIT_MS = 3_600;
const VISIT_MS = 30_000;
const TALK_MS = 1_450;
const PAPER_DELAY_MS = 240;
export const DOT_PAPER_MS = 680;

type Walk = Extract<Step, { t: 'go' }>;
type Wait = Extract<Step, { t: 'until' }>;
type Point = { x: number; y: number };
type Stage = { grid: WalkGrid; reception: TileRect; actors: ReadonlyMap<string, Character> };
type Visit = { actor: Character; requestId: string; expiresAt: number; releaseAt: number; wait?: Wait };
export type DotPass = { from: Point; to: Point; at: number; requestId: string };

export function isDotMatch(agent: AgentInfo, request: DotRequest): boolean {
  return request.sessionId !== null && agent.kind === 'main' && agent.sessionId === request.sessionId &&
    agent.dot?.requestId === request.requestId && agent.dot.name === request.dot;
}

function dotInfo(name: string, now: number): AgentInfo {
  return {
    id: DOT_RESIDENT_ID, kind: 'main', name, look: 'm', roomId: RECEPTION_ID,
    role: '', title: '', sessionId: '', account: '', status: 'idle',
    stats: { toolCalls: 0, tokensIn: 0, tokensOut: 0, subagents: 0 },
    startedAt: now, lastEventAt: now, statusSince: now, recent: [], tasks: [], seed: 13,
  };
}

function inReception(rect: TileRect, actor: Character): boolean {
  return actor.tx >= rect.x && actor.tx < rect.x + rect.w && actor.ty >= rect.y && actor.ty < rect.y + rect.h;
}

function post(rect: TileRect): { resident: Point; arrival: Point } {
  // The resident stands beside the striped landing, off both elevator thresholds.
  return { resident: { x: rect.x + 7, y: rect.y + 4 }, arrival: { x: rect.x + 6, y: rect.y + 4 } };
}

function nearPost(host: Character, guest: Character): boolean {
  const across = Math.abs(host.tx - guest.tx);
  const down = Math.abs(host.ty - guest.ty);
  return across + down > 0 && across + down <= 3 && Math.max(across, down) <= 2;
}

function remember(set: Set<string>, id: string): void {
  set.add(id);
  if (set.size > 400) set.delete(set.values().next().value!);
}

/** A host at a fixed reception post. The only appointment is with the actual new Codex actor. */
export class OfficeDot {
  actor: Character | null = null;
  pass: DotPass | null = null;
  avatar: Uint8ClampedArray<ArrayBuffer> | undefined;
  private view: OfficeDotView | null = null;
  private offers = new Map<string, DotRequest>();
  private seen = new Set<string>();
  private skipped = new Set<string>();
  private announced = new Set<string>();
  private waiting = new Map<string, number>();
  private reception: TileRect | null = null;
  private visit: Visit | null = null;

  constructor(private readonly appearance: ArtModule['appearanceFromSeed']) {}

  get usesSalazar(): boolean { return !this.view?.appearance || this.view.appearance.kind === 'salazar'; }

  private body() {
    return this.appearance(13, this.usesSalazar ? { look: 'm', parts: SALAZAR_PARTS } : dotBody(this.view?.appearance) ?? { look: 'm' });
  }

  accept(view: OfficeDotView | null): void {
    const next = view?.appearance;
    const changed = dotStyleKey(this.view?.appearance) !== dotStyleKey(next);
    if (!view || this.view?.name !== view.name || this.view.linkedAt !== view.linkedAt) {
      this.actor = null;
      this.visit = this.pass = null;
      this.seen.clear();
      this.skipped.clear();
      this.announced.clear();
      this.waiting.clear();
    }
    this.view = view;
    if (changed) {
      this.avatar = next?.kind === 'imported' ? readDotAvatarPixels(next.pixels) : undefined;
      if (this.actor) this.actor.appearance = this.body();
    }
    this.offers = new Map(view?.requests.filter(request =>
      ['working', 'queued', 'waiting', 'completed'].includes(request.status),
    ).map(request => [request.requestId, request]));
  }

  private settled(id: string): boolean {
    return this.seen.has(id) || this.skipped.has(id);
  }

  private ready(offer: DotRequest, now: number): boolean {
    return !this.settled(offer.requestId) && offer.createdAt <= now + 5_000 && now - offer.createdAt < FRESH_MS;
  }

  /** The right elevator is next to the handoff post. Other arrivals keep their normal routing. */
  isDispatch(agent: AgentInfo, now: number): boolean {
    const origin = agent.dot;
    const offer = origin && this.offers.get(origin.requestId);
    return !!offer && this.ready(offer, now) && isDotMatch(agent, offer);
  }

  /** Called after the real elevator arrival and before normal routing to the project. */
  planArrival(actor: Character, grid: WalkGrid, finder: PathFinder, now: number): boolean {
    const origin = actor.info.dot, host = this.actor, area = this.reception;
    if (!host || !area || !origin || origin.name !== this.view?.name || actor.info.kind !== 'main' ||
        !actor.arriving || actor.inside || actor.leaving || actor.gone || !inReception(area, actor) ||
        this.settled(origin.requestId)) return false;
    const offer = this.offers.get(origin.requestId);
    if (!offer || !offer.sessionId) {
      // The registry can be one poll behind the office snapshot. Hold only the avatar, briefly.
      if (actor.info.startedAt < now - FRESH_MS) return false;
      const deadline = this.waiting.get(origin.requestId) ?? now + TICKET_WAIT_MS;
      if (!this.waiting.has(origin.requestId)) this.waiting.set(origin.requestId, deadline);
      if (now >= deadline) {
        this.waiting.delete(origin.requestId);
        remember(this.skipped, origin.requestId);
        return false;
      }
      actor.queue.push({
        t: 'until', pose: 'stand', minMs: 0, maxMs: deadline - now,
        cond: () => !this.actor || !!this.offers.get(origin.requestId)?.sessionId,
      });
      return true;
    }
    this.waiting.delete(origin.requestId);
    if (!isDotMatch(actor.info, offer) || !this.ready(offer, now)) return false;
    if (this.visit && this.visit.actor !== actor) {
      actor.queue.push({ t: 'until', pose: 'stand', minMs: 0, maxMs: 350, cond: () => !this.visit });
      return true;
    }
    const approach = !nearPost(host, actor);
    const arrival = post(area).arrival;
    const walk: Walk = { t: 'go', tx: arrival.x, ty: arrival.y, dir: 'right' };
    if (approach) {
      const route = grid.get(walk.tx, walk.ty) === FREE && createOfficeRoute(grid, finder, actor, walk, false);
      if (!route) {
        remember(this.skipped, offer.requestId);
        return false;
      }
      walk.route = route;
    }
    const visit = this.visit ??= { actor, requestId: offer.requestId, expiresAt: now + VISIT_MS, releaseAt: 0 };
    if (visit.requestId !== offer.requestId || now >= visit.expiresAt) return false;
    const wait: Wait = {
      t: 'until', pose: 'stand', dir: approach ? 'right' : facing(actor.x, actor.y, host.x, host.y), minMs: 0, maxMs: VISIT_MS,
      cond: () => this.visit !== visit,
    };
    visit.wait = wait;
    if (approach) actor.queue.push(walk);
    actor.queue.push(wait);
    return true;
  }

  update(stage: Stage, dt: number, now: number): void {
    if (!this.view) return;
    this.reception = stage.reception;
    const { resident, arrival } = post(stage.reception);
    if (stage.grid.get(resident.x, resident.y) !== FREE || stage.grid.get(arrival.x, arrival.y) !== FREE) {
      this.actor = this.visit = this.pass = null;
      return;
    }
    if (!this.actor) this.actor = new Character(dotInfo(this.view.name, now), this.body());
    const actor = this.actor;
    if (actor.tx !== resident.x || actor.ty !== resident.y) actor.placeAtTile(resident.x, resident.y);
    actor.animT += dt * 1000;
    if (actor.icon && now >= actor.iconUntil) actor.icon = null;
    if (this.pass && now >= this.pass.at + DOT_PAPER_MS) this.pass = null;
    const pending = [...this.offers.values()].filter(offer => this.ready(offer, now));
    for (const offer of pending) {
      if (this.announced.has(offer.requestId)) continue;
      remember(this.announced, offer.requestId);
      actor.setIcon('chat', 4200, now);
    }
    if (this.visit?.releaseAt && now >= this.visit.releaseAt) this.visit = null;
    const visit = this.visit;
    if (visit) {
      const receiver = visit.actor;
      const offer = this.offers.get(visit.requestId);
      if (!visit.releaseAt && (now >= visit.expiresAt || stage.actors.get(receiver.id) !== receiver ||
          receiver.gone || receiver.leaving || !offer || !isDotMatch(receiver.info, offer))) {
        remember(this.skipped, visit.requestId);
        this.visit = null;
      } else if (visit.releaseAt) return;
      else if (visit.wait && receiver.step === visit.wait && !receiver.inside &&
          inReception(stage.reception, receiver) && nearPost(actor, receiver)) {
        actor.dir = facing(actor.x, actor.y, receiver.x, receiver.y);
        actor.setPose('talk');
        actor.setIcon('chat', TALK_MS, now);
        visit.releaseAt = now + TALK_MS;
        this.pass = {
          from: { x: actor.x - 7, y: actor.y - 14 },
          to: { x: receiver.x + 6, y: receiver.y - 13 },
          at: now + PAPER_DELAY_MS, requestId: visit.requestId,
        };
        remember(this.seen, visit.requestId);
        return;
      }
    }
    actor.dir = 'down';
    actor.setPose('stand', pending.length > 0 ? 'papers' : 'none');
  }
}
