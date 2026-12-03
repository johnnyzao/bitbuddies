// Shared pixel-accurate movement, collision, and path-smoothing primitives for BitBuddies Circuit.
// Imported by both the authoritative server (circuit/geometry.mjs) and the browser bundle (circuit/scene/motion-source.ts).

export const FOOTPRINT = Object.freeze({
  rx: 5,
  ry: 2.5,
});

export const WALK_PX = 3.2 * 16; // 51.2 px/s
export const RUN_PX = 6 * 16;    // 96.0 px/s

const CLEAR_STEP_PX = 2;
const SLIDE_SUBSTEP_PX = 2;
const CORNER_NUDGE_MAX_PX = 8;
const ACCEL_TIME_S = 0.07;
const DECEL_TIME_S = 0.065;
const STOP_EPSILON_PX_S = 1.5;
const ARRIVE_EPSILON_PX = 0.5;
const MAX_CORNER_STEP_PX = 32;
const REACH_GRID_PX = 2;
const REACH_PAD_PX = 10;
const REACH_DIAG_COST = Math.SQRT2 * REACH_GRID_PX;
const REACH_DIRS = [
  [1, 0, REACH_GRID_PX],
  [-1, 0, REACH_GRID_PX],
  [0, 1, REACH_GRID_PX],
  [0, -1, REACH_GRID_PX],
  [1, 1, REACH_DIAG_COST],
  [1, -1, REACH_DIAG_COST],
  [-1, 1, REACH_DIAG_COST],
  [-1, -1, REACH_DIAG_COST],
];

/**
 * Pixel-accurate footprint walkability check.
 * Verifies the avatar's foot hitbox [x - rx, x + rx] x [y - ry, y + ry]
 * stays completely within the walkable surfaces and optional world bounds.
 */
export function canStand(x, y, canStep, bounds) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  const { rx, ry } = FOOTPRINT;
  if (bounds) {
    if (x - rx < 0 || y - ry < 0 || x + rx >= bounds.width || y + ry >= bounds.height) return false;
  }
  return (
    canStep(x, y) &&
    canStep(x - rx, y - ry) &&
    canStep(x + rx, y - ry) &&
    canStep(x - rx, y + ry) &&
    canStep(x + rx, y + ry) &&
    canStep(x, y - ry) &&
    canStep(x, y + ry)
  );
}

/**
 * Continuous straight-line sweep check using the full avatar footprint.
 */
export function clearPath(a, b, stand) {
  if (!stand(a.x, a.y) || !stand(b.x, b.y)) return false;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-6) return true;
  const minX = Math.min(a.x, b.x);
  const maxX = Math.max(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxY = Math.max(a.y, b.y);
  const steps = Math.max(1, Math.ceil(dist / CLEAR_STEP_PX));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const px = Math.min(maxX, Math.max(minX, a.x + dx * t));
    const py = Math.min(maxY, Math.max(minY, a.y + dy * t));
    if (!stand(px, py)) return false;
  }
  return true;
}

/**
 * Authoritative single-poll step validation.
 * Accepts direct clear segments within budget, and when the straight chord clips a
 * building/corner/planter edge, verifies whether a continuous footprint-valid path
 * around the obstacle exists whose true Euclidean length fits within budget.
 */
export function reachableStep(a, b, budget, stand) {
  if (!Number.isFinite(budget) || budget < 0) return false;
  if (!stand(a.x, a.y) || !stand(b.x, b.y)) return false;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const euclid = Math.hypot(dx, dy);
  if (euclid > budget + 1e-6) return false;
  if (clearPath(a, b, stand)) return true;

  const maxDist = Math.min(budget, MAX_CORNER_STEP_PX);
  if (euclid > maxDist + 1e-6) return false;

  // Fast path: axis-aligned L-elbow for simple 90-degree turns.
  const manhattan = Math.abs(dx) + Math.abs(dy);
  if (manhattan <= maxDist + 1e-6 && Math.abs(dx) >= 1e-4 && Math.abs(dy) >= 1e-4) {
    const elbowX = { x: b.x, y: a.y };
    if (clearPath(a, elbowX, stand) && clearPath(elbowX, b, stand)) return true;
    const elbowY = { x: a.x, y: b.y };
    if (clearPath(a, elbowY, stand) && clearPath(elbowY, b, stand)) return true;
  }

  // Local 8-connected shortest-path check anchored at `a` so diagonal wall-slides,
  // corner nudges, and multi-segment turns around buildings are accepted iff a real
  // walkable path within `maxDist` exists (never allowing wall-clipping or teleports).
  const minGx = Math.floor((Math.min(0, dx) - REACH_PAD_PX) / REACH_GRID_PX);
  const maxGx = Math.ceil((Math.max(0, dx) + REACH_PAD_PX) / REACH_GRID_PX);
  const minGy = Math.floor((Math.min(0, dy) - REACH_PAD_PX) / REACH_GRID_PX);
  const maxGy = Math.ceil((Math.max(0, dy) + REACH_PAD_PX) / REACH_GRID_PX);
  const cols = maxGx - minGx + 1;
  const rows = maxGy - minGy + 1;
  const size = cols * rows;
  const dist = new Float64Array(size).fill(Infinity);
  const standCache = new Int8Array(size);

  const idxOf = (gx, gy) => (gy - minGy) * cols + (gx - minGx);
  const canStandGrid = (gx, gy) => {
    if (gx < minGx || gx > maxGx || gy < minGy || gy > maxGy) return false;
    const idx = idxOf(gx, gy);
    const cached = standCache[idx];
    if (cached !== 0) return cached === 1;
    const ok = stand(a.x + gx * REACH_GRID_PX, a.y + gy * REACH_GRID_PX);
    standCache[idx] = ok ? 1 : -1;
    return ok;
  };

  const startIdx = idxOf(0, 0);
  dist[startIdx] = 0;
  standCache[startIdx] = 1;

  const heap = [[0, 0, 0]];
  const push = item => {
    heap.push(item);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      const tmp = heap[p];
      heap[p] = heap[i];
      heap[i] = tmp;
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length > 0) {
      heap[0] = last;
      let i = 0;
      while (true) {
        const l = i * 2 + 1;
        const r = l + 1;
        let smallest = i;
        if (l < heap.length && heap[l][0] < heap[smallest][0]) smallest = l;
        if (r < heap.length && heap[r][0] < heap[smallest][0]) smallest = r;
        if (smallest === i) break;
        const tmp = heap[i];
        heap[i] = heap[smallest];
        heap[smallest] = tmp;
        i = smallest;
      }
    }
    return top;
  };

  const snapDist = REACH_GRID_PX * 1.5;
  while (heap.length > 0) {
    const [cost, gx, gy] = pop();
    const idx = idxOf(gx, gy);
    if (cost > dist[idx] + 1e-9) continue;
    const px = a.x + gx * REACH_GRID_PX;
    const py = a.y + gy * REACH_GRID_PX;
    const toGoal = Math.hypot(b.x - px, b.y - py);
    if (toGoal <= snapDist && cost + toGoal <= maxDist + 1e-6 && clearPath({ x: px, y: py }, b, stand)) {
      return true;
    }
    if (cost + toGoal > maxDist + 1e-6) continue;
    for (const [ox, oy, stepCost] of REACH_DIRS) {
      const ngx = gx + ox;
      const ngy = gy + oy;
      const nextCost = cost + stepCost;
      if (nextCost > maxDist + 1e-6) continue;
      if (!canStandGrid(ngx, ngy)) continue;
      if (ox !== 0 && oy !== 0 && !canStandGrid(gx + ox, gy) && !canStandGrid(gx, gy + oy)) continue;
      const nIdx = idxOf(ngx, ngy);
      if (nextCost < dist[nIdx] - 1e-9) {
        dist[nIdx] = nextCost;
        push([nextCost, ngx, ngy]);
      }
    }
  }
  return false;
}

/**
 * Advance along a single axis as far as possible up to delta, binary-searching
 * to rest flush against edges when partially blocked.
 */
function advanceAxis(x, y, delta, axis, stand) {
  if (Math.abs(delta) < 1e-7) return { pos: axis === 'x' ? x : y, blocked: false };
  const targetX = axis === 'x' ? x + delta : x;
  const targetY = axis === 'y' ? y + delta : y;
  if (stand(targetX, targetY)) {
    return { pos: axis === 'x' ? targetX : targetY, blocked: false };
  }
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 4; i++) {
    const mid = (lo + hi) * 0.5;
    const mx = axis === 'x' ? x + delta * mid : x;
    const my = axis === 'y' ? y + delta * mid : y;
    if (stand(mx, my)) lo = mid;
    else hi = mid;
  }
  return { pos: (axis === 'x' ? x : y) + delta * lo, blocked: true };
}

/**
 * Find a unique perpendicular corner-nudge direction when a cardinal move
 * barely clips a corner (within CORNER_NUDGE_MAX_PX).
 */
function findCornerNudge(x, y, step, primaryAxis, stand) {
  for (let offset = 1; offset <= CORNER_NUDGE_MAX_PX; offset++) {
    let negClear = false;
    let posClear = false;
    if (primaryAxis === 'y') {
      negClear = stand(x - offset, y) && stand(x - offset, y + step);
      posClear = stand(x + offset, y) && stand(x + offset, y + step);
    } else {
      negClear = stand(x, y - offset) && stand(x + step, y - offset);
      posClear = stand(x, y + offset) && stand(x + step, y + offset);
    }
    if (negClear && !posClear) return { dir: -1, offset };
    if (posClear && !negClear) return { dir: 1, offset };
    if (negClear && posClear) return null;
  }
  return null;
}

/**
 * Move from (x, y) by (dx, dy) in native pixels with:
 * - continuous footprint collision,
 * - smooth full-projected-speed diagonal wall sliding,
 * - cardinal corner nudging (anti-snag),
 * - flush wall contact without hovering gaps.
 */
export function slideMove(x, y, dx, dy, stand) {
  const maxComp = Math.max(Math.abs(dx), Math.abs(dy));
  if (maxComp < 1e-7) return { x, y, blockedX: false, blockedY: false };

  const steps = Math.max(1, Math.ceil(maxComp / SLIDE_SUBSTEP_PX));
  const sx = dx / steps;
  const sy = dy / steps;
  let cx = x;
  let cy = y;
  let blockedX = false;
  let blockedY = false;

  for (let i = 0; i < steps; i++) {
    if (stand(cx + sx, cy + sy)) {
      cx += sx;
      cy += sy;
      continue;
    }

    const hasX = Math.abs(sx) > 1e-7;
    const hasY = Math.abs(sy) > 1e-7;

    if (hasX && hasY) {
      // Diagonal collision: slide along whichever axis is open at full projected speed.
      const rx = advanceAxis(cx, cy, sx, 'x', stand);
      cx = rx.pos;
      if (rx.blocked) blockedX = true;

      const ry = advanceAxis(cx, cy, sy, 'y', stand);
      cy = ry.pos;
      if (ry.blocked) blockedY = true;
    } else if (hasX) {
      const rx = advanceAxis(cx, cy, sx, 'x', stand);
      const moved = Math.abs(rx.pos - cx);
      cx = rx.pos;
      if (rx.blocked) {
        const remaining = Math.abs(sx) - moved;
        if (remaining > 1e-4) {
          const nudge = findCornerNudge(cx, cy, Math.sign(sx) * Math.max(remaining, 1), 'x', stand);
          if (nudge) {
            const nudgeDist = Math.min(nudge.offset, remaining);
            const prevY = cy;
            const ry = advanceAxis(cx, cy, nudge.dir * nudgeDist, 'y', stand);
            cy = ry.pos;
            const forwardBudget = Math.max(0, remaining - Math.abs(cy - prevY));
            if (forwardBudget > 1e-4) {
              const rx2 = advanceAxis(cx, cy, Math.sign(sx) * forwardBudget, 'x', stand);
              cx = rx2.pos;
              if (rx2.blocked) blockedX = true;
            }
          } else {
            blockedX = true;
          }
        } else {
          blockedX = true;
        }
      }
    } else if (hasY) {
      const ry = advanceAxis(cx, cy, sy, 'y', stand);
      const moved = Math.abs(ry.pos - cy);
      cy = ry.pos;
      if (ry.blocked) {
        const remaining = Math.abs(sy) - moved;
        if (remaining > 1e-4) {
          const nudge = findCornerNudge(cx, cy, Math.sign(sy) * Math.max(remaining, 1), 'y', stand);
          if (nudge) {
            const nudgeDist = Math.min(nudge.offset, remaining);
            const prevX = cx;
            const rx = advanceAxis(cx, cy, nudge.dir * nudgeDist, 'x', stand);
            cx = rx.pos;
            const forwardBudget = Math.max(0, remaining - Math.abs(cx - prevX));
            if (forwardBudget > 1e-4) {
              const ry2 = advanceAxis(cx, cy, Math.sign(sy) * forwardBudget, 'y', stand);
              cy = ry2.pos;
              if (ry2.blocked) blockedY = true;
            }
          } else {
            blockedY = true;
          }
        } else {
          blockedY = true;
        }
      }
    }
  }

  return { x: cx, y: cy, blockedX, blockedY };
}

/**
 * Find the nearest pixel position where the avatar footprint can stand,
 * searching outward in concentric rings up to maxRadiusPx.
 */
export function nearestStandable(x, y, stand, maxRadiusPx = 48, stepPx = 2) {
  if (stand(x, y)) return { x, y };
  for (let r = stepPx; r <= maxRadiusPx; r += stepPx) {
    let best = null;
    let bestD2 = Infinity;
    const consider = (px, py) => {
      const dx = px - x;
      const dy = py - y;
      const d2 = dx * dx + dy * dy;
      if (d2 >= bestD2 || !stand(px, py)) return;
      bestD2 = d2;
      best = { x: px, y: py };
    };
    for (let dx = -r; dx <= r; dx += stepPx) {
      consider(x + dx, y - r);
      consider(x + dx, y + r);
    }
    for (let dy = -r + stepPx; dy < r; dy += stepPx) {
      consider(x - r, y + dy);
      consider(x + r, y + dy);
    }
    if (best) return best;
  }
  return null;
}

/**
 * String-pull a pixel waypoint sequence using footprint-aware line-of-sight checks.
 * Input includes the starting point at index 0; returns target waypoints (excluding start).
 */
export function smoothPath(points, stand) {
  if (points.length <= 1) return [];
  const out = [];
  let i = 0;
  while (i < points.length - 1) {
    let best = i + 1;
    for (let j = points.length - 1; j > i + 1; j--) {
      if (clearPath(points[i], points[j], stand)) {
        best = j;
        break;
      }
    }
    out.push(points[best]);
    i = best;
  }
  return out;
}

/**
 * Facing direction with diagonal hysteresis: keeps the current direction when
 * moving diagonally if that direction is still one of the active components.
 */
export function facingWithHysteresis(dx, dy, current) {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (ax < 1e-4 && ay < 1e-4) return current;
  if (ax > 1e-4 && ay > 1e-4) {
    const matchesCurrent =
      (current === 'right' && dx > 0) ||
      (current === 'left' && dx < 0) ||
      (current === 'down' && dy > 0) ||
      (current === 'up' && dy < 0);
    if (matchesCurrent) {
      const currentMag = current === 'left' || current === 'right' ? ax : ay;
      const otherMag = current === 'left' || current === 'right' ? ay : ax;
      if (otherMag <= currentMag * 1.15) return current;
    }
  }
  if (ax >= ay) return dx > 0 ? 'right' : 'left';
  return dy > 0 ? 'down' : 'up';
}

function approach(current, target, maxDelta) {
  const diff = target - current;
  if (Math.abs(diff) <= maxDelta) return target;
  return current + Math.sign(diff) * maxDelta;
}

/**
 * Circuit-specific local movement controller in native pixels.
 * Features crisp acceleration/deceleration, wall sliding, corner nudging,
 * facing hysteresis, and smoothed click-to-walk path following.
 */
export class CircuitMover {
  constructor(x, y, stand) {
    this.x = x;
    this.y = y;
    this.stand = stand;
    this.dir = 'right';
    this.vx = 0;
    this.vy = 0;
    this.moving = false;
    this.running = false;
    this.animT = 0;
    this.path = [];
    this.pathIndex = 0;
    this.pathRun = false;
  }

  get hasPath() {
    return this.pathIndex < this.path.length;
  }

  follow(waypoints, run) {
    this.path = waypoints;
    this.pathIndex = 0;
    this.pathRun = Boolean(run);
  }

  stopPath() {
    this.path = [];
    this.pathIndex = 0;
  }

  correct(x, y, dir) {
    this.x = x;
    this.y = y;
    if (dir) this.dir = dir;
    this.vx = 0;
    this.vy = 0;
    this.moving = false;
    this.running = false;
    this.stopPath();
  }

  stop() {
    this.vx = 0;
    this.vy = 0;
    this.moving = false;
    this.running = false;
    this.stopPath();
  }

  update(dt, intent) {
    const prevMoving = this.moving;
    const prevRunning = this.running;
    const stepDt = Math.min(0.1, Math.max(0, dt));

    const hasInput = Boolean(intent.dx || intent.dy);
    if (hasInput) {
      this.stopPath();
      const len = Math.hypot(intent.dx, intent.dy);
      const nx = intent.dx / len;
      const ny = intent.dy / len;
      const maxSpeed = intent.run ? RUN_PX : WALK_PX;
      const targetVx = nx * maxSpeed;
      const targetVy = ny * maxSpeed;

      const accelRate = maxSpeed / ACCEL_TIME_S;
      const maxDelta = accelRate * stepDt;
      const dvx = targetVx - this.vx;
      const dvy = targetVy - this.vy;
      const dLen = Math.hypot(dvx, dvy);
      if (dLen <= maxDelta) {
        this.vx = targetVx;
        this.vy = targetVy;
      } else {
        this.vx += (dvx / dLen) * maxDelta;
        this.vy += (dvy / dLen) * maxDelta;
      }

      // Clamp velocity vector to maxSpeed so speed transitions never exceed budget.
      const speed = Math.hypot(this.vx, this.vy);
      if (speed > maxSpeed) {
        this.vx = (this.vx / speed) * maxSpeed;
        this.vy = (this.vy / speed) * maxSpeed;
      }

      const prevX = this.x;
      const prevY = this.y;
      const moved = slideMove(this.x, this.y, this.vx * stepDt, this.vy * stepDt, this.stand);
      this.x = moved.x;
      this.y = moved.y;
      if (moved.blockedX) this.vx = 0;
      if (moved.blockedY) this.vy = 0;

      this.dir = facingWithHysteresis(nx, ny, this.dir);
      const disp = Math.hypot(this.x - prevX, this.y - prevY);
      this.moving = disp > 1e-3;
      this.running = Boolean(intent.run) && this.moving;
    } else if (this.hasPath) {
      const maxSpeed = this.pathRun ? RUN_PX : WALK_PX;
      const currentSpeed = Math.hypot(this.vx, this.vy);
      const nextSpeed = Math.min(maxSpeed, approach(currentSpeed, maxSpeed, (maxSpeed / ACCEL_TIME_S) * stepDt));
      let budget = nextSpeed * stepDt;
      const prevX = this.x;
      const prevY = this.y;
      let lastDx = 0;
      let lastDy = 0;

      while (budget > 1e-5 && this.hasPath) {
        const target = this.path[this.pathIndex];
        const ddx = target.x - this.x;
        const ddy = target.y - this.y;
        const dist = Math.hypot(ddx, ddy);
        if (dist <= ARRIVE_EPSILON_PX) {
          if (this.stand(target.x, target.y)) {
            this.x = target.x;
            this.y = target.y;
          }
          this.pathIndex++;
          continue;
        }
        const step = Math.min(budget, dist);
        const mx = (ddx / dist) * step;
        const my = (ddy / dist) * step;
        const moved = slideMove(this.x, this.y, mx, my, this.stand);
        const actual = Math.hypot(moved.x - this.x, moved.y - this.y);
        this.x = moved.x;
        this.y = moved.y;
        lastDx = ddx;
        lastDy = ddy;
        budget -= step;
        if (dist <= step + ARRIVE_EPSILON_PX) {
          this.pathIndex++;
        } else if (actual < 1e-4) {
          // Unexpectedly blocked on path; stop cleanly instead of stalling forever.
          this.stopPath();
          break;
        }
      }

      if (Math.hypot(lastDx, lastDy) > 1e-4) {
        this.dir = facingWithHysteresis(lastDx, lastDy, this.dir);
        const norm = Math.hypot(lastDx, lastDy);
        this.vx = (lastDx / norm) * nextSpeed;
        this.vy = (lastDy / norm) * nextSpeed;
      }

      const disp = Math.hypot(this.x - prevX, this.y - prevY);
      if (!this.hasPath) {
        this.vx = 0;
        this.vy = 0;
        this.moving = false;
        this.running = false;
      } else {
        this.moving = disp > 1e-3;
        this.running = this.pathRun && this.moving;
      }
    } else {
      // Crisp deceleration when keys are released; keep facing direction steady.
      const speed = Math.hypot(this.vx, this.vy);
      if (speed > STOP_EPSILON_PX_S && stepDt > 0) {
        const decel = (RUN_PX / DECEL_TIME_S) * stepDt;
        const nextSpeed = Math.max(0, speed - decel);
        const scale = nextSpeed / speed;
        this.vx *= scale;
        this.vy *= scale;
        const prevX = this.x;
        const prevY = this.y;
        const moved = slideMove(this.x, this.y, this.vx * stepDt, this.vy * stepDt, this.stand);
        this.x = moved.x;
        this.y = moved.y;
        if (moved.blockedX) this.vx = 0;
        if (moved.blockedY) this.vy = 0;
        this.moving = Math.hypot(this.x - prevX, this.y - prevY) > 1e-3 && nextSpeed > STOP_EPSILON_PX_S;
        this.running = false;
      } else {
        this.vx = 0;
        this.vy = 0;
        this.moving = false;
        this.running = false;
      }
    }

    if (prevMoving !== this.moving || prevRunning !== this.running) this.animT = 0;
    else this.animT += stepDt * 1000;
  }
}
