// Points share Rust's 8 px cells. Paths use the centres and direct input uses the same mask.
const directions = [[1, 0], [0, 1], [-1, 0], [0, -1]];
export const walkSpeed = 80;
export const runSpeed = 138;

export function walkGrid(scene) {
  const size = scene.grid;
  const cols = scene.width / size;
  const rows = scene.height / size;
  const cells = new Uint8Array(cols * rows);
  function setWalkable(walkable) {
    for (const [y, row] of walkable.entries()) {
      for (let x = 0; x < cols; x++) cells[y * cols + x] = Number(row[x] === '.');
    }
  }
  setWalkable(scene.walkable);
  const cell = ([x, y]) => x >= 0 && y >= 0 && x < scene.width && y < scene.height
    ? Math.floor(y / size) * cols + Math.floor(x / size) : -1;
  const center = index => [(index % cols + .5) * size, (Math.floor(index / cols) + .5) * size];
  const free = point => cells[cell(point)] === 1;

  function nearest(point, available = () => true) {
    if (free(point) && available(cell(point))) return point;
    let best;
    let distance = Infinity;
    for (let index = 0; index < cells.length; index++) {
      if (!cells[index] || !available(index)) continue;
      const at = center(index);
      const score = (at[0] - point[0]) ** 2 + (at[1] - point[1]) ** 2;
      if (score < distance) { best = at; distance = score; }
    }
    return best;
  }

  function route(from, to) {
    const start = cell(from);
    const goal = cell(to);
    if (!cells[start] || !cells[goal]) return null;
    if (start === goal) return [to];
    const parents = new Int16Array(cells.length).fill(-1);
    const queue = new Int16Array(cells.length);
    parents[start] = start;
    queue[0] = start;
    for (let read = 0, write = 1; read < write; read++) {
      const current = queue[read];
      if (current === goal) {
        const path = [to];
        for (let index = goal; index !== start; index = parents[index]) path.push(center(index));
        return [center(start), ...path.reverse()];
      }
      const x = current % cols;
      const y = Math.floor(current / cols);
      for (const [dx, dy] of directions) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        const next = ny * cols + nx;
        if (!cells[next] || parents[next] !== -1) continue;
        parents[next] = current;
        queue[write++] = next;
      }
    }
    return null;
  }
  return { free, nearest, cell, route, setWalkable };
}

export function facing(dx, dy) {
  return Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'este' : 'oeste') : (dy > 0 ? 'sul' : 'norte');
}

export function walkDirect(grid, at, dx, dy, distance) {
  const size = Math.hypot(dx, dy);
  if (!size || !distance) return at;
  const x = at[0] + distance * dx / size;
  const y = at[1] + distance * dy / size;
  const horizontal = grid.free([x, at[1]]) ? x : at[0];
  const vertical = grid.free([horizontal, y]) ? y : at[1];
  return [horizontal, vertical];
}

export function followPath(actor, steps, distance) {
  while (steps.length && distance > 0) {
    const next = steps[0];
    const dx = next[0] - actor.at[0];
    const dy = next[1] - actor.at[1];
    const remaining = Math.hypot(dx, dy);
    if (remaining > 0) actor.direction = facing(dx, dy);
    const step = Math.min(remaining, distance);
    actor.stride += step;
    if (step === remaining) {
      actor.at = steps.shift();
      distance -= step;
    } else {
      actor.at = [actor.at[0] + dx * step / remaining, actor.at[1] + dy * step / remaining];
      break;
    }
  }
}

export const coffeeApproach = [468, 292];

const officeStops = [
  { at: coffeeApproach, direction: 'oeste', pause: 4200, activity: 'coffee' },
  { at: [241, 272], direction: 'este', pause: 2500 },
  { at: [274, 194], direction: 'sul', pause: 2100 },
  { at: [517, 316], direction: 'sul', pause: 2600 },
  { at: [113, 186], direction: 'norte', pause: 2450 },
  { at: [382, 201], direction: 'este', pause: 2500 },
];

const streetStops = [
  { at: [481, 228], direction: 'oeste', pause: 1700 },
  { at: [155, 249], direction: 'este', pause: 2200 },
  { at: [390, 278], direction: 'norte', pause: 1850 },
  { at: [421, 104], direction: 'sul', pause: 2100 },
];

export function agentMotion(grid, street = false) {
  const stops = street ? streetStops : officeStops;
  let agents = new Map();
  const seedFor = id => Array.from(id).reduce((sum, char) => (Math.imul(sum, 33) + char.charCodeAt(0)) >>> 0, 5381);
  const nextPause = agent => 6000 + ((agent.seed + agent.visits * 673) % 9000);

  function sync(descriptors, now, exit, projects = new Set()) {
    const occupied = new Set();
    const next = new Map();
    for (const [index, descriptor] of descriptors.entries()) {
      const home = grid.nearest(descriptor.home, cell => !occupied.has(cell));
      occupied.add(grid.cell(home));
      const agent = agents.get(descriptor.key) ?? {
        at: home, home, direction: descriptor.homeDirection, stride: 0, visits: 0, steps: [],
        seed: seedFor(descriptor.key), goal: null, nextAt: now + 1300 + index * 810,
      };
      const reassigned = agent.home[0] !== home[0] || agent.home[1] !== home[1];
      const statusChanged = agent.status && descriptor.status !== agent.status;
      Object.assign(agent, descriptor, { home, hidden: false });
      if (reassigned || statusChanged) {
        agent.goal = null;
        agent.steps = grid.route(agent.at, home) ?? [];
        agent.nextAt = now + nextPause(agent);
      }
      next.set(descriptor.key, agent);
    }
    for (const [key, agent] of agents) {
      if (next.has(key) || agent.hidden || !exit || (agent.status !== 'departing' && !projects.has(agent.project))) continue;
      if (agent.status !== 'departing') {
        agent.status = 'departing';
        agent.tag = null;
        agent.goal = null;
        agent.steps = grid.route(agent.at, exit) ?? [];
      }
      next.set(key, agent);
    }
    agents = next;
    return Array.from(agents.values());
  }

  function update(now, elapsed) {
    for (const agent of agents.values()) {
      if (agent.hidden) continue;
      if (agent.steps.length) {
        const base = agent.status === 'waiting' ? 96 : agent.status === 'idle' ? 55 : 85;
        const speed = base + (agent.seed % 9) - 4;
        followPath(agent, agent.steps, speed * elapsed / 1000);
        if (!agent.steps.length) {
          agent.direction = agent.goal?.direction ?? agent.homeDirection;
          agent.arrivedAt = now;
          agent.nextAt = now + (agent.goal?.pause ?? nextPause(agent));
        }
      } else if (agent.status === 'idle' && now >= agent.nextAt) {
        if (agent.goal) {
          agent.goal = null;
          agent.steps = grid.route(agent.at, agent.home) ?? [];
        } else {
          const otherStops = new Set(Array.from(agents.values(), item => item.goal?.at));
          const offset = (agent.seed + agent.visits++) % stops.length;
          for (let trial = 0; trial < stops.length; trial++) {
            const goal = stops[(offset + trial) % stops.length];
            if (otherStops.has(goal.at)) continue;
            const path = grid.route(agent.at, grid.nearest(goal.at));
            if (!path) continue;
            agent.goal = goal;
            agent.steps = path;
            break;
          }
        }
        agent.nextAt = now + nextPause(agent);
      }
      if (agent.status === 'departing' && !agent.steps.length) agent.hidden = true;
    }
  }
  return { sync, update };
}
