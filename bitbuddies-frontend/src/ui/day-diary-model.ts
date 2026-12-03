import { totalMs, zeroMs, type DayStats, type StatusMs, type WaitDayStats } from '../../../shared/daystats';

export function diaryHours(stats: DayStats, project: string) {
  return project ? stats.hours.map(hour => ({ ...hour, ms: hour.rooms?.[project] ?? zeroMs() })) : stats.hours;
}

export function diaryScope(stats: DayStats, project: string, hour: number | undefined): StatusMs {
  if (hour !== undefined) return diaryHours(stats, project).find(row => row.t === hour)?.ms ?? zeroMs();
  return project ? stats.rooms.find(room => room.id === project)?.ms ?? zeroMs() : stats.totals.ms;
}

export function shares(values: readonly number[]) {
  const total = values.reduce((a, b) => a + b, 0);
  return values.map(value => total > 0 ? value / total : 0);
}

export function overlappingWaits(waits: readonly WaitDayStats[]) {
  for (const [i, first] of waits.entries()) {
    for (const second of waits.slice(i + 1)) {
      if (first.agentId === second.agentId) continue;
      const start = Math.max(first.start, second.start);
      const end = Math.min(first.end, second.end);
      if (end > start) return { first, second, start, end, from: Math.min(first.start, second.start), to: Math.max(first.end, second.end) };
    }
  }
  return undefined;
}

export function rankedProjects(stats: DayStats, by: 'working' | 'waiting') {
  return stats.rooms.filter(room => totalMs(room.ms) > 0)
    .sort((a, b) => b.ms[by] - a.ms[by] || a.name.localeCompare(b.name));
}

