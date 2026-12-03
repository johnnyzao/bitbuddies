// Locally controlled office characters are drawn apart from Sim.chars. They are not
// in office snapshots, social life or seat assignments, and their movement stays local.
import type { AgentInfo } from '../../../../shared/types';
import type { AppearanceParts } from '../../../../shared/appearance';
import { hash32 } from '../../../../shared/hash';
import { tr } from '../../../../shared/i18n';
import type { Dir } from '../../art/api';
import { COL_W, NORTH_Y, TILE } from '../constants';
import { RECEPTION_ID } from '../layout/core';
import { RECEPTION_DOOR_CENTERS, RECEPTION_DOOR_HALF_WIDTH, RECEPTION_DOOR_SILL } from '../layout/geometry';
import { BLOCKED, SEAT, type WalkGrid } from '../path/grid';
import { dirOf } from './character';

/** Visitor id (never an agent id: neither local office nor `world:` ). */
export const VISITOR_ID = 'visita:eu';
/** Match the feet to the line where the doors are drawn on the reception floor. */
export const RECEPTION_EXIT_Y = (NORTH_Y + RECEPTION_DOOR_SILL) * TILE;

/** Where the keyboard sends the visitor: - 1 , 0 or 1 on each axis; `run` with Shift. */
export interface VisitorIntent {
  dx: number;
  dy: number;
  run: boolean;
}

export const NO_INTENT: Readonly<VisitorIntent> = { dx: 0, dy: 0, run: false };

/** My character from the world (the `me` of the scene) as a `Sim` agent just to draw. */
export function visitorInfo(me: { name: string; look: 'f' | 'm'; parts?: AppearanceParts }, now: number, role = tr("Visitor")): AgentInfo {
  return {
    id: VISITOR_ID,
    kind: 'main',
    provider: 'claude',
    roomId: RECEPTION_ID,
    name: me.name,
    look: me.look,
    ...(me.parts && Object.keys(me.parts).length ? { parts: me.parts } : {}),
    role,
    sessionId: VISITOR_ID,
    account: '',
    status: 'idle',
    recent: [],
    tasks: [],
    startedAt: now,
    lastEventAt: now,
    statusSince: now,
    stats: { toolCalls: 0, tokensIn: 0, tokensOut: 0, subagents: 0 },
    seed: hash32(`${VISITOR_ID}:${me.name}`),
  };
}

/** Tile on which the feet are (world px). */
export function tileAt(x: number, y: number): { x: number; y: number } {
  return { x: Math.floor(x / TILE), y: Math.floor(y / TILE) };
}

/** Margins (px) around the feet that need to be on free ground: the body does not enter the wall or furniture. */
const HALF_W = 4;
const UP = 4;
const DOWN = 2;

/** Can the visitor keep his feet on (x, y)? Free floor (seats count as wall: he does not sit). */
export function canStand(grid: WalkGrid, x: number, y: number): boolean {
  const first = tileAt(x - HALF_W, y - UP);
  const last = tileAt(x + HALF_W, y + DOWN);
  if (!grid.inside(first.x, first.y) || !grid.inside(last.x, last.y)) return false;
  for (let row = first.y; row <= last.y; row++) {
    for (let column = first.x; column <= last.x; column++) {
      const tile = grid.get(column, row);
      if (tile === SEAT || tile === BLOCKED) return false;
    }
  }
  return true;
}

function receptionThreshold(x: number, fromY: number, direction: number, local: boolean) {
  const crossing = local && direction < 0 && fromY >= RECEPTION_EXIT_Y && x >= 0 && x < COL_W * TILE;
  const aperture = RECEPTION_DOOR_HALF_WIDTH * TILE - HALF_W;
  return {
    crossing, atDoor: crossing && RECEPTION_DOOR_CENTERS.some(center => Math.abs(x - center * TILE) <= aperture),
  };
}

/**
 * A free step of the keyboard: walks `dist` px in the requested direction (normalized diagonal), one axis at a
 * time to slide on the wall. Returns the new position, direction and walked.
 */
export function stepFree(grid: WalkGrid, pos: { x: number; y: number; dir: Dir }, intent: VisitorIntent, dist: number, officePlayer = false): { x: number; y: number; dir: Dir; moved: boolean; receptionExit?: true } {
  const dx = Math.sign(intent.dx), dy = Math.sign(intent.dy);
  if (!dx && !dy) return { ...pos, moved: false };
  const stride = dx && dy ? Math.SQRT1_2 : 1;
  const dir = dirOf(dx, dy, pos.dir);
  const nextX = pos.x + dx * dist * stride;
  const acceptedX = Boolean(dx && canStand(grid, nextX, pos.y));
  const x = acceptedX ? nextX : pos.x;
  const stopped = { x, y: pos.y, dir, moved: acceptedX };
  if (!dy) return stopped;

  const goal = pos.y + dy * dist * stride;
  const { crossing, atDoor } = receptionThreshold(x, pos.y, dy, officePlayer);
  const y = crossing ? Math.max(RECEPTION_EXIT_Y, goal) : goal;
  // The drawing defines the aperture at the sill, inside the tile-based collision margin.
  const atSill = atDoor && y < RECEPTION_EXIT_Y + UP && canStand(grid, x, RECEPTION_EXIT_Y + UP);
  if (!atSill && !canStand(grid, x, y)) return stopped;
  const step = { x, y, dir, moved: acceptedX || y !== pos.y };
  return atDoor && goal <= RECEPTION_EXIT_Y && goal < pos.y ? { ...step, receptionExit: true } : step;
}
