import type { Dir } from './api';

/** Local grid coordinates and laptop anchors on the approved round table. */
type Station = { x: number; y: number; dx: number; dy: number; direction: Dir; orientation: 'rear' | 'side' | 'front'; mirror: 1 | -1; laptop: readonly [number, number] };

export const INTELLIGENCE_TABLE = { width: 148, height: 91, ax: 74, ay: 84, cubeX: 74, cubeY: 52 } as const;

export const INTELLIGENCE_STATIONS = [
  { x: 5, y: 4, dx: 0, dy: 7, direction: 'down', orientation: 'rear', mirror: 1, laptop: [34, 32] },
  { x: 7, y: 4, dx: 8, dy: 7, direction: 'down', orientation: 'rear', mirror: 1, laptop: [74, 26] },
  { x: 10, y: 4, dx: 0, dy: 7, direction: 'down', orientation: 'rear', mirror: -1, laptop: [114, 32] },
  { x: 3, y: 6, dx: 0, dy: 4, direction: 'right', orientation: 'side', mirror: 1, laptop: [25, 50] },
  { x: 12, y: 6, dx: 0, dy: 4, direction: 'left', orientation: 'side', mirror: -1, laptop: [123, 50] },
  { x: 3, y: 8, dx: 0, dy: 0, direction: 'right', orientation: 'side', mirror: 1, laptop: [25, 67] },
  { x: 12, y: 8, dx: 0, dy: 0, direction: 'left', orientation: 'side', mirror: -1, laptop: [123, 67] },
  { x: 5, y: 9, dx: 0, dy: -4, direction: 'up', orientation: 'front', mirror: 1, laptop: [35, 75] },
  { x: 7, y: 9, dx: 8, dy: -4, direction: 'up', orientation: 'front', mirror: 1, laptop: [74, 75] },
  { x: 10, y: 9, dx: 0, dy: -4, direction: 'up', orientation: 'front', mirror: -1, laptop: [113, 75] },
] as const satisfies readonly Station[];
