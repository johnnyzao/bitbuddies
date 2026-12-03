import { addDays, dayKeyOf, dayStart, HOUR_MS, hourStart, localHourOf, type AgentRef, type StatsBook, type StatsView, type TimedStatus } from '../daystats';
import { hash32, mulberry32 } from '../hash';
import { tr } from '../i18n';
import { chooseDemoName } from './cast';
import { DEMO_PROJECT_NAMES } from './simulator';

type DemoAccount = StatsView['accounts'][number] & { provider?: string };
type Project = { id: string; name: string; account: DemoAccount; members: string[]; activity: number; pauses: number };

// Morning and afternoon each have a peak. Keep a little overnight activity for long running jobs.
const officeHours = [[0, 0.025], [5, 0.01], [7, 0.12], [10, 0.95], [12, 0.38],
  [15, 1], [17, 0.82], [19, 0.35], [22, 0.16], [24, 0.025]] as const;

function intensity(hour: number): number {
  const i = officeHours.findIndex(([end]) => hour < end);
  if (i <= 0) return officeHours[0][1];
  const [start, low] = officeHours[i - 1];
  const [end, high] = officeHours[i];
  return low + (high - low) * (hour - start) / (end - start);
}

function projectsFor(view: StatsView, seed: number): Project[] {
  const accounts: readonly DemoAccount[] = view.accounts;
  if (!accounts.length || !view.agents.length) return [];
  const usage = new Map<string, Map<string, number>>();
  for (const { roomId, account } of view.agents) {
    let count = usage.get(roomId);
    if (!count) usage.set(roomId, count = new Map());
    count.set(account, (count.get(account) ?? 0) + 1);
  }
  const projects = new Map<string, DemoAccount>();
  const firstRoom = view.agents[0].roomId;
  const root = firstRoom.substring(0, firstRoom.lastIndexOf('/'));
  for (const [id, counts] of usage) {
    projects.set(id, accounts.reduce((leader, candidate) =>
      (counts.get(candidate.id) ?? 0) > (counts.get(leader.id) ?? 0) ? candidate : leader));
  }
  const codex = accounts.find(account => account.provider === 'codex');
  const claude = accounts.filter(account => account.provider !== 'codex');
  const rotation = claude.length ? [claude[0], claude[0], ...claude.slice(1)] : Array.from(accounts);
  const added: string[] = [];
  for (const name of DEMO_PROJECT_NAMES) {
    const id = root + '/' + name;
    if (projects.has(id)) continue;
    const index = hash32(id + ':' + seed) % rotation.length;
    projects.set(id, rotation[index]);
    added.push(id);
  }
  if (codex && added.length) projects.set(added[hash32('codex:' + seed) % added.length], codex);
  const names = new Map(view.rooms.map(room => [room.id, room.name]));
  const taken = new Set(view.agents.map(agent => agent.name));
  return Array.from(projects, ([id, account]) => {
    const sample = mulberry32(hash32(seed + ':' + id));
    const members = Array.from({ length: 3 }, (_, index) => {
      const { name } = chooseDemoName(id + '/fixture/' + index + '/' + seed, taken);
      taken.add(name);
      return name;
    });
    return { id, account, name: names.get(id) ?? id.split('/').at(-1) ?? id, members,
      activity: 0.36 + sample() * 0.72, pauses: 0.06 + sample() * 0.24 };
  });
}

function roomHour(book: StatsBook, project: Project, start: number, end: number, demand: number, seed: number): number {
  const rng = mulberry32(hash32(project.id + ':' + start + ':' + seed));
  const duration = end - start;
  const level = demand * project.activity * (0.72 + rng() * 0.56);
  if (level < 0.04) return 0;
  const mainCount = level > 0.6 ? 2 : 1;
  const { id, name, short, color, provider } = project.account;
  const agent = (tag: string): AgentRef => ({
    key: tag + ':demo-history:' + project.id,
    account: id, accountMeta: { name, short, color },
    room: project.id, roomName: project.name,
  });
  const active = Math.min(0.92, level * (0.55 + rng() * 0.3)) * duration;
  const pause = active * project.pauses;
  const process = active * rng() * 0.12;
  const rest = Math.max(0, mainCount * duration * 0.85 - active - pause - process) * (0.3 + rng() * 0.4);
  const states: Record<TimedStatus, number> = { working: active, waiting: pause, shell: process, idle: rest };
  for (let i = 0; i < mainCount; i++) {
    const ref = agent('m:' + i);
    for (const state of Object.keys(states) as TimedStatus[]) book.addMsAt(ref, state, start, states[state] / mainCount, end);
  }
  const helpers = Math.floor(level * (0.5 + rng() * 2.2));
  for (let child = 0; child < helpers; child++) {
    book.addMsAt(agent('s:' + start + ':' + child), 'working', start, active * (0.15 + rng() * 0.3), end);
  }
  const lead = agent('m:0');
  const at = start + duration / 2;
  const minutes = active / 60_000;
  const tokensIn = Math.round(minutes * (93_000 + rng() * 61_000));
  const tokensOut = Math.round(minutes * (1_050 + rng() * 1_100));
  const amounts = {
    prompts: Math.round(minutes * (0.08 + rng() * 0.1)),
    toolCalls: Math.round(minutes * (1.5 + rng() * 1.5)),
    tasksDone: Math.round(minutes * (0.03 + rng() * 0.06)),
    tokensIn,
    tokensOut,
  } as const;
  for (const [metric, value] of Object.entries(amounts) as [keyof typeof amounts, number][]) book.addCount(lead, metric, value, at);
  if (provider !== 'codex') book.addCount(lead, 'costUSD', Number(((tokensIn * 0.3 + tokensOut * 15) / 1e6).toFixed(4)), at);

  if (pause < 30_000) return 0;
  const episodes = Math.min(3, Math.max(1, Math.round(pause / 60_000)));
  const reasons = [tr("approve a permission"), tr("answer a question"), tr("choose an option"), tr("approve the plan")];
  const baseDuration = Math.round(pause / episodes);
  for (let i = 0; i < episodes; i++) {
    const opening = Math.round(start + (duration / episodes - baseDuration) * rng() + i * duration / episodes);
    const member = project.members[Math.floor(rng() * project.members.length)];
    book.addWait({
      agentId: lead.key + ':' + member,
      agentName: member, roomId: project.id, account: id,
      start: opening, end: opening + baseDuration,
      reason: provider === 'codex' ? tr("approve a command") : reasons[Math.floor(rng() * reasons.length)],
    });
  }
  return pause * 0.82;
}

export function seedDemoHistory(book: StatsBook, view: StatsView, now: number, tz: string, seed = hash32('demo-history:' + hourStart(now))): void {
  const projects = projectsFor(view, seed);
  if (!projects.length) return;
  const yesterday = addDays(dayKeyOf(now, tz), -1);
  for (let t = hourStart(dayStart(yesterday, tz)); t < now; t += HOUR_MS) {
    const end = Math.min(t + HOUR_MS, now);
    const demand = intensity(localHourOf(t, tz));
    let waiting = 0;
    for (const project of projects) waiting += roomHour(book, project, t, end, demand, seed);
    book.addWaitWallAt(t, Math.min(waiting, end - t), end);
  }
}
