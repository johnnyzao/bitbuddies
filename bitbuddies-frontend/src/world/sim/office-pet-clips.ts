export const petIds = ['maya', 'rybo'] as const;
export type PetId = typeof petIds[number];
export const petNames: Readonly<Record<PetId, string>> = { maya: 'Maya', rybo: 'Rybo' };

export const petRows = {
  idle: 0, walk: 1, food: 2, belly: 3, bark: 4, sit: 5, sleep: 6,
} as const;
export type PetAction = keyof typeof petRows;
export type PetInteraction = 'food' | 'belly' | 'bark';

// At half scale the planted paw travels two world pixels backwards during
// its stance. A short ground-distance cycle keeps that sweep near the route pace.
export const PET_WALK_CYCLE_PX = 5;

const frames: Record<PetAction, readonly number[]> = {
  idle: [520, 200, 320, 130],
  walk: [110, 100, 100, 110, 110, 100, 100, 110],
  food: [180, 130, 110, 150, 100, 145, 130, 320],
  belly: [160, 125, 150, 230, 160, 170, 180, 160],
  bark: [230, 105, 85, 125, 150, 90, 115, 200],
  sit: [140, 110, 125, 520, 460, 110, 150, 175],
  sleep: [160, 200, 260, 420, 600, 600, 600, 600],
};

function sum(timing: readonly number[]): number {
  return timing.reduce((total, frame) => total + frame, 0);
}

export function petClipDuration(action: PetAction): number {
  return sum(frames[action]);
}

export function officePetWalkFrame(distance: number): number {
  const phase = Math.max(0, distance) % PET_WALK_CYCLE_PX / PET_WALK_CYCLE_PX;
  return sample(frames.walk, phase * petClipDuration('walk'));
}

function sample(timing: readonly number[], time: number): number {
  for (let frame = 0; frame < timing.length - 1; frame++) {
    if (time < timing[frame]) return frame;
    time -= timing[frame];
  }
  return timing.length - 1;
}

const sitEntry = frames.sit.slice(0, 3);
const sitHold = frames.sit.slice(3, 6);
const sitExit = frames.sit.slice(6);
const sleepEntry = frames.sleep.slice(0, 4);
const sleepHold = frames.sleep.slice(4);
const sleepExit = [180, 160, 150];

/** Enter a rest once, hold it, and stand up before the next route. */
export function officePetFrame(action: PetAction, elapsed: number, duration: number): number {
  const at = Math.max(0, elapsed);
  if (action === 'sit') {
    const exitAt = duration - sum(sitExit);
    if (at >= exitAt) return 6 + sample(sitExit, at - exitAt);
    if (at < sum(sitEntry)) return sample(sitEntry, at);
    return 3 + sample(sitHold, (at - sum(sitEntry)) % sum(sitHold));
  }
  if (action === 'sleep') {
    const exitAt = duration - sum(sleepExit);
    if (at >= exitAt) return 2 - sample(sleepExit, at - exitAt);
    if (at < sum(sleepEntry)) return sample(sleepEntry, at);
    return 4 + sample(sleepHold, (at - sum(sleepEntry)) % sum(sleepHold));
  }
  const timing = frames[action];
  return sample(timing, action === 'walk' || action === 'idle' ? at % sum(timing) : at);
}
