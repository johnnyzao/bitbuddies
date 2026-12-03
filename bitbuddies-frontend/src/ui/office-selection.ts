import type { Selection, WorldApi } from '../world/api';

type Options = Parameters<WorldApi['select']>[1];
type SelectionPorts = {
  focus(target: Selection): void;
  releaseGuard(): void;
  layout(refocus: boolean): void;
  external(previous: Selection, current: Selection): void;
  commit: WorldApi['select'];
  changed(): void;
};

/** Present the requested layout before the camera moves. The world still owns the accepted selection. */
export class OfficeSelection {
  private commands = 0;

  constructor(private current: Selection, private readonly ports: SelectionPorts) {}

  get target(): Selection {
    return this.current;
  }

  request(target: Selection, options?: Options): void {
    const previous = this.current;
    const io = this.ports;
    io.focus(options?.focus ? target : null);
    this.current = target;
    io.releaseGuard();
    io.layout(false);
    this.commands++;
    try {
      io.commit(target, options);
    } catch (error) {
      this.current = previous;
      io.layout(true);
      throw error;
    } finally {
      this.commands--;
    }
  }

  accept(target: Selection): void {
    const previous = this.current;
    this.current = target;
    const fromCanvas = this.commands === 0;
    if (fromCanvas) this.ports.external(previous, target);
    this.ports.layout(fromCanvas);
    this.ports.changed();
  }

  center(): void {
    if (this.current) this.request(this.current, { focus: true });
  }
}
