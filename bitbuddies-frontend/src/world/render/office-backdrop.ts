import { TILE, type ArtModule } from '../../art/api';
import { CORE_COLS } from '../constants';
import { slotShell, type ExteriorLayout, type SlotShell } from '../layout/exterior';
import { isReservedSlot, slotAt } from '../layout/geometry';
import { paintFarolPaving } from '../../../../identity/assets/workspace/concept/exterior/rua.js';
import { paintShell, toWallVis, type WallVis } from './scene';

type Facade = { slot: number; windows: WallVis[] };
type ViewTest = (x: number, y: number, width: number, height: number) => boolean;

/** Compile the static exterior and dynamic facade mounts from the same ordered slot plan. */
export function buildOfficeBackdrop(art: ArtModule, outside: ExteriorLayout, columns: number, seed: number,
  paintEntrance: (ctx: CanvasRenderingContext2D) => void) {
  const { x, y, w, h } = outside.bounds;
  const originX = x * TILE, originY = y * TILE;
  const canvas = document.createElement('canvas');
  Object.assign(canvas, { width: w * TILE, height: h * TILE });
  const ink = canvas.getContext('2d')!;
  ink.imageSmoothingEnabled = false;
  ink.translate(-originX, -originY);
  for (const patch of outside.floors) paintFarolPaving(ink, patch.x, patch.y, patch.w, patch.h);

  const shells: SlotShell[] = [];
  const facades: Facade[] = [];
  for (let column = CORE_COLS; column < columns; column++) {
    for (const side of ['north', 'south'] as const) {
      const slot = slotAt(column, side);
      if (isReservedSlot(slot)) continue;
      const lastColumn = column + 1 === columns;
      const shell = slotShell(slot, lastColumn, seed);
      shells.push(shell);
      paintShell(art, ink, [], shell.walls);
      if (shell.windows.length) {
        const areaId = 'shell:' + shell.slot;
        facades.push({ slot: shell.slot, windows: shell.windows.map(placement => toWallVis(placement, areaId)) });
      }
    }
  }
  paintEntrance(ink);
  return { canvas, originX, originY, shells, facades, windows: facades.flatMap(shell => shell.windows) };
}

export function* visibleOfficeWindows(facades: readonly Facade[], visible: ViewTest, covered: (slot: number) => boolean): Iterable<WallVis> {
  for (const facade of facades) {
    if (covered(facade.slot)) continue;
    for (const window of facade.windows) {
      if (visible(window.cx - 24, window.baseY - 40, 48, 44)) yield window;
    }
  }
}
