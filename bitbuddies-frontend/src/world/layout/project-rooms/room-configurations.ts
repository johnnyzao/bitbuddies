import { roomFinishes } from './finishes';
import { collaborationOptions, composeRoom, supportOptions } from './room-combinations';
import { families, planRoom, type Facing, type Plan } from './rooms';

export type RoomConfiguration = {
  family: number;
  version: number;
  finish: number;
  collaboration: number;
  support: number;
  mirrored: boolean;
};

const orientations = 2;
const finishCount = roomFinishes(0).length;
const modulesPerOrientation = collaborationOptions.length * supportOptions.length;
const choicesPerPlan = finishCount * modulesPerOrientation * orientations;

export function combinationsForFamily(family: number): number {
  return families[family].variants.length * choicesPerPlan;
}

export const combinationsPerSide = families.reduce((total, _family, index) => total + combinationsForFamily(index), 0);

export function configurationAt(family: number, index: number): RoomConfiguration {
  return {
    family,
    version: Math.floor(index / choicesPerPlan),
    mirrored: Math.floor(index / (modulesPerOrientation * finishCount)) % orientations === 1,
    finish: Math.floor(index / modulesPerOrientation) % finishCount,
    collaboration: Math.floor(index / supportOptions.length) % collaborationOptions.length,
    support: index % supportOptions.length,
  };
}

export function projectRoomConfiguration(roomSeed: number): RoomConfiguration {
  const seed = roomSeed >>> 0;
  const family = seed % families.length;
  const sample = Math.floor(seed / families.length);
  const versionCount = families[family].variants.length;
  const version = sample % versionCount;
  const choices = Math.floor(sample / versionCount) % choicesPerPlan;
  return configurationAt(family, version * choicesPerPlan + choices);
}

const mirroredFacing: Record<Facing, Facing> = { up: 'up', down: 'down', left: 'right', right: 'left' };

export function configuredPlan(config: RoomConfiguration): Plan {
  const { family, version, collaboration, support, mirrored } = config;
  const base = planRoom(family, version);
  const plan = composeRoom(base, family, version, collaboration, support);
  if (!mirrored) return plan;
  return {
    pieces: plan.pieces.map(({ kind, x, ...piece }) => ({
      ...piece,
      kind: kind === 'deskLeft' ? 'deskRight' : kind === 'deskRight' ? 'deskLeft' : kind,
      x: 16 - x - piece.w,
    })),
    seats: plan.seats.map(({ x, y, facing }) => ({ x: 15 - x, y, facing: mirroredFacing[facing] })),
    rugs: plan.rugs.map(({ x, ...rug }) => ({ ...rug, x: 16 - x - rug.w })),
  };
}
