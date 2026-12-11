import type { ViewInsets } from './api';
import type { Camera } from './camera';
import { officeOverview, putCamera, roomPose, updateOfficeBounds } from './office-viewport';
import type { Sim } from './sim/sim';

const CAMERA_TRANSITION_MS = 420;
const TRACK_ABOVE_FEET = 12;
const insetSides = ['top', 'right', 'bottom', 'left'] as const;

export class OfficeCameraDirector {
  moved = false;
  private framed = false;
  private columns = -1;

  constructor(private readonly camera: Camera, private readonly current: () => Sim, private readonly wallTime = () => Date.now()) {}

  resetScene(): void { this.columns = -1; }

  frame(instant: boolean): void {
    this.camera.follow = null;
    const pose = officeOverview(this.camera, this.current().building.cols);
    putCamera(this.camera, pose, this.wallTime(), instant ? 0 : CAMERA_TRANSITION_MS);
  }

  restoreOverview(): void {
    this.moved = false;
    this.frame(false);
  }

  bounds(): void { updateOfficeBounds(this.camera, this.current().building.cols); }

  refreshLayout(): void {
    const sim = this.current();
    if (sim.building.cols === this.columns) return;
    this.columns = sim.building.cols;
    this.bounds();
    if (!this.framed && sim.initialized) {
      this.frame(true);
      this.framed = true;
    } else if (!this.moved) this.frame(false);
  }

  focusAgent(id: string, options: { follow?: boolean } = {}): void {
    const person = this.current().person(id);
    if (!person) return;
    const camera = this.camera;
    const zoom = Math.max(camera.zoom, camera.snapZoom(3));
    this.moved = true;
    putCamera(camera, { ...camera.centerFor(person.x, person.y - TRACK_ABOVE_FEET, zoom), zoom }, this.wallTime(), CAMERA_TRANSITION_MS);
    camera.follow = options.follow ? id : null;
  }

  focusRoom(id: string): void {
    const sim = this.current();
    const rect = sim.rooms.get(id)?.layout.rect ?? sim.building.core.find(area => area.id === id)?.rect;
    if (!rect) return;
    this.moved = true;
    this.camera.follow = null;
    putCamera(this.camera, roomPose(this.camera, rect), this.wallTime(), CAMERA_TRANSITION_MS);
  }

  beginManualMotion(): void {
    this.moved = true;
    this.camera.follow = null;
    this.camera.stop();
  }

  zoomSteps(steps: number, x = this.camera.viewW / 2, y = this.camera.viewH / 2): void {
    this.zoom(this.camera.stepZoom(steps), x, y);
  }

  zoomBy(factor: number): void {
    if (!Number.isFinite(factor) || factor <= 0 || factor === 1) return;
    const camera = this.camera;
    const target = camera.snapZoom(camera.zoom * factor, factor > 1 ? 'up' : 'down');
    if (Math.abs(target - camera.zoom) < 1e-3) this.zoomSteps(factor > 1 ? 1 : -1);
    else this.zoom(target, camera.viewW / 2, camera.viewH / 2);
  }

  private zoom(scale: number, x: number, y: number): void {
    this.moved = true;
    this.camera.zoomAt(scale, x, y, this.wallTime(), true);
  }

  insets(patch: Partial<ViewInsets>): void {
    const next = { ...this.camera.insets };
    for (const side of insetSides) {
      const value = patch[side];
      if (typeof value === 'number' && Number.isFinite(value)) next[side] = Math.max(value, 0);
    }
    this.camera.insets = next;
    this.bounds();
    if (!this.moved && this.framed) this.frame(false);
  }

  advance(real: number, elapsed: number): void {
    const camera = this.camera;
    const followed = camera.follow && this.current().person(camera.follow);
    if (!followed) camera.follow = null;
    const target = followed ? camera.centerFor(followed.x, followed.y - TRACK_ABOVE_FEET, camera.zoom) : null;
    camera.update(real, target, elapsed);
  }
}
