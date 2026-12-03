import { TILE, type Rect } from '../art/api';
import { type Camera, overviewFrame } from './camera';
import { BUILDING_H, COL_W } from './constants';
import type { Hit } from './input';
import { RECEPTION_LANDING } from './layout/geometry';
import type { HeadInfo } from './render/renderer';
import { VISITOR_ID } from './sim/visitor';

type Point = { x: number; y: number };
type CameraPose = Point & { zoom: number };
type Address = { id: string; present: boolean; ghost: boolean; layout: { rect: Rect } };

/** Reconcile the CSS viewport and its drawing buffer without clearing unchanged pixels. */
export class OfficeCanvasViewport {
  constructor(private readonly canvas: HTMLCanvasElement, private readonly camera: Camera,
    private readonly frameBounds: () => void,
    private readonly host: Pick<Window, 'innerWidth' | 'innerHeight' | 'devicePixelRatio'> = window) {}

  refresh = (force = true): void => {
    const { canvas, camera, host } = this;
    const ratio = host.devicePixelRatio || 1;
    const density = ratio < 1 ? 1 : ratio > 3 ? 3 : ratio;
    const measuredWidth = canvas.clientWidth, measuredHeight = canvas.clientHeight;
    if (!force && measuredWidth === camera.viewW && measuredHeight === camera.viewH && density === camera.dpr) return;
    const width = measuredWidth || host.innerWidth, height = measuredHeight || host.innerHeight;
    const bufferWidth = Math.floor(width * density), bufferHeight = Math.floor(height * density);
    if (canvas.width !== bufferWidth || canvas.height !== bufferHeight) {
      canvas.width = bufferWidth;
      canvas.height = bufferHeight;
    }
    camera.setView(width, height, density);
    this.frameBounds();
  };
}

export function officeMenuRoom(hit: Hit, projectAt: () => string | undefined, agentRoom: (id: string) => string | undefined): string | undefined {
  if (!hit) return projectAt();
  return hit.type === 'room' ? hit.id : agentRoom(hit.id);
}

export function visibleOfficeHead(camera: Camera, head: HeadInfo | undefined): Point | null {
  if (!head?.visible) return null;
  const screen = camera.worldToScreen(head.x, head.y - 2);
  const clearances = [screen.x, screen.y, camera.viewW - screen.x, camera.viewH - screen.y];
  return clearances.some(distance => distance < 0) ? null : screen;
}

function envelope(columns: number): Rect {
  const floorAbove = RECEPTION_LANDING.y - 1;
  return {
    x: -3 * TILE, y: floorAbove * TILE, w: (columns * COL_W + 6) * TILE,
    h: (BUILDING_H + 9 - floorAbove) * TILE,
  };
}

export function updateOfficeBounds(camera: Camera, columns: number): void {
  camera.bounds = { x: -7 * TILE, y: -6 * TILE, w: (columns * COL_W + 14) * TILE, h: (BUILDING_H + 18) * TILE };
  camera.minZoom = Math.min(1, Math.max(0.25, camera.fitZoom(envelope(columns), 16)));
  camera.clamp();
}

export function officeOverview(camera: Camera, columns: number): CameraPose {
  const layout = overviewFrame(envelope(columns), camera.viewW, camera.viewH, camera.insets);
  const exact = Math.max(camera.minZoom, layout.zoom);
  const pixel = camera.snapZoom(exact, 'down');
  const zoom = Math.min(pixel < exact * 0.82 ? exact : pixel, 4);
  const center = camera.centerFor(layout.cx, layout.cy, zoom);
  return { x: center.x, y: center.y - layout.dy / zoom, zoom };
}

export function roomPose(camera: Camera, room: Rect): CameraPose {
  const { x, y, w, h } = room;
  const outer = { x: x * TILE, y: y * TILE - 8, w: w * TILE, h: h * TILE + 16 };
  const zoom = Math.max(camera.minZoom, camera.snapZoom(camera.fitZoom(outer, 40), 'down'));
  const scale = Math.min(4, zoom);
  return { ...camera.centerFor(outer.x + outer.w / 2, outer.y + outer.h / 2, scale), zoom: scale };
}

export function officeRoomAt(rooms: Iterable<Address>, world: Point): string | undefined {
  const col = Math.floor(world.x / TILE);
  const row = Math.floor(world.y / TILE);
  for (const address of rooms) {
    if (!address.present || address.ghost) continue;
    const { x, y, w, h } = address.layout.rect;
    if (col >= x && col < x + w && row >= y && row < y + h) return address.id;
  }
}

export function officeHit(
  world: Point, zoom: number, labels: string | null | undefined,
  figures: Iterable<[string, HeadInfo]>, rooms: Iterable<Address>,
): Hit {
  if (labels) return { type: 'agent', id: labels };
  const r = Math.max(1, 3 / zoom);
  let winner: [string, number] | undefined;
  for (const [id, figure] of figures) {
    if (!figure.visible || id === VISITOR_ID) continue;
    const { bx, by, bw, bh, depth } = figure;
    const withinX = world.x >= bx - r && world.x <= bx + bw + r;
    const withinY = world.y >= by - r && world.y <= by + bh + r;
    if (withinX && withinY && depth > (winner?.[1] ?? -Infinity)) winner = [id, depth];
  }
  if (winner?.[0]) return { type: 'agent', id: winner[0] };
  const room = officeRoomAt(rooms, world);
  return room === undefined ? null : { type: 'room', id: room };
}

export function visibleSurface(camera: Camera, board: Rect | null | undefined): Rect | null {
  if (!board) return null;
  const start = camera.worldToScreen(board.x, board.y);
  const end = camera.worldToScreen(board.x + board.w, board.y + board.h);
  if (start.x >= camera.viewW || start.y >= camera.viewH || end.x <= 0 || end.y <= 0) return null;
  return { ...start, w: end.x - start.x, h: end.y - start.y };
}

export function putCamera(camera: Camera, pose: CameraPose, at: number, duration: number): void {
  if (duration > 0) {
    camera.animateTo(pose.x, pose.y, pose.zoom, at, duration);
    return;
  }
  camera.stop();
  camera.x = pose.x;
  camera.y = pose.y;
  camera.zoom = pose.zoom;
  camera.clamp();
}
