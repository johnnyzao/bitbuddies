type AnimationPort = {
  request(callback: FrameRequestCallback): number;
  cancel(handle: number): void;
};

/** Owns the animation callback while the office surface is present. */
export class OfficeFrameLoop {
  private waiting: number | undefined;
  private generation = 0;
  private disposed = false;

  constructor(private readonly io: AnimationPort, private readonly frame: FrameRequestCallback) {}

  play(): void {
    if (this.disposed || this.waiting !== undefined) return;
    this.enqueue();
  }

  pause(): void {
    this.generation++;
    const handle = this.waiting;
    this.waiting = undefined;
    if (handle !== undefined) this.io.cancel(handle);
  }

  dispose(): void {
    this.disposed = true;
    this.pause();
  }

  private enqueue(): void {
    const generation = this.generation;
    this.waiting = this.io.request(at => {
      if (this.generation !== generation) return;
      this.waiting = undefined;
      // Prepare the next slot before painting: the frame can hand over to the
      // Circuit and cancel it synchronously.
      this.enqueue();
      this.frame(at);
    });
  }
}
