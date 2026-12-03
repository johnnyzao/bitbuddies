export type StreetLightMode = 'day' | 'night' | 'auto';

// Only the darkness channel is needed outside. These are the approved street light values.
const sunlight = [
  [0, 1], [4.5, 1], [5.25, .86], [5.9, .56], [6.5, .2], [7.25, 0],
  [16.25, 0], [17.25, .04], [18, .24], [18.6, .55], [19.25, .85], [20, 1], [24, 1],
] as const;
// Spend most of the switch passing through dusk rather than holding full day or night.
const dusk = [[0, 13.5], [.08, 16.25], [.92, 20], [1, 22.5]] as const;
const period = 1200;

function sample(points: readonly (readonly [number, number])[], position: number) {
  const end = points.findIndex(([x], i) => i > 0 && position <= x);
  if (end < 0) return points[points.length - 1][1];
  const [a, from] = points[end - 1], [b, to] = points[end];
  return from + (to - from) * Math.max(0, (position - a) / (b - a));
}

const duskProgress = dusk.map(([fraction, hour]) => [hour, fraction] as const);
const clock = (hour: number) => (hour + 24) % 24;

export function streetDaylight() {
  let mode: StreetLightMode | undefined;
  let hour = 13.5;
  let lastRead = -Infinity;
  let transition: ((now: number) => number) | undefined;
  return (time: number, next: StreetLightMode, date = new Date()) => {
    const changed = mode !== next;
    if (changed || (next === 'auto' && time - lastRead >= 4000)) {
      const target = next === 'day' ? 13.5 : next === 'night' ? 22.5
        : date.getHours() + (date.getMinutes() * 60 + date.getSeconds()) / 3600;
      const current = transition?.(time) ?? hour;
      const first = mode === undefined;
      hour = target;
      mode = next;
      lastRead = time;
      transition = undefined;
      if (!first && target !== current) {
        const throughDusk = changed && Math.min(current, target) >= 13.5 && Math.max(current, target) <= 22.5;
        const start = throughDusk ? sample(duskProgress, current) : current;
        const delta = throughDusk ? sample(duskProgress, target) - start : ((target - current + 36) % 24) - 12;
        const duration = throughDusk ? period * Math.abs(delta) : period;
        transition = now => {
          if (now >= time + duration) return target;
          const value = start + delta * Math.max(0, now - time) / duration;
          return throughDusk ? sample(dusk, value) : clock(value);
        };
      }
    }
    return sample(sunlight, transition?.(time) ?? hour);
  };
}
