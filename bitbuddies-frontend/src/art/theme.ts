import type { RoomTheme } from './api';
import { roomFinishes } from '../world/layout/project-rooms/finishes';
import { combinationsPerSide, projectRoomConfiguration } from '../world/layout/project-rooms/room-configurations';

export const THEME_COUNT = combinationsPerSide;

export function roomTheme(seed: number): RoomTheme {
  const index = ((Math.floor(seed) % THEME_COUNT) + THEME_COUNT) % THEME_COUNT;
  const { family, finish } = projectRoomConfiguration(index);
  const { theme } = roomFinishes(family)[finish];
  return {
    carpet: theme.textile,
    carpet2: theme.floor[0],
    wall: { base: theme.wall, trim: theme.trim, pattern: 'tiles' },
    accent: theme.accent,
    deskVariant: 'wood',
    chairVariant: 'blue',
  };
}
