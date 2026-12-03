type RenderPort = {
  hidden: () => boolean;
  nextFrame: (paint: () => void) => void;
  idle: (paint: () => void) => void;
};

/** Burst updates share one browser frame. Hidden tabs still maintain notices and titles. */
export class OfficeRenderQueue {
  private interactive = false;
  private background = false;

  constructor(private readonly io: RenderPort, private readonly full: () => void, private readonly notices: () => void) {}

  changed(): void {
    if (this.io.hidden()) {
      if (this.background) return;
      this.background = true;
      this.io.idle(() => {
        this.background = false;
        this.notices();
      });
    } else {
      if (this.interactive) return;
      this.interactive = true;
      this.io.nextFrame(() => {
        this.interactive = false;
        this.full();
      });
    }
  }
}
