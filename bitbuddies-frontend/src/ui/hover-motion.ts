export interface HoverFrames {
  enqueue(advance: () => void): number;
  discard(id: number): void;
}

/** A stale frame can never reposition the card for a target that was replaced. */
export class HoverMotion {
  private target: string | null = null;
  private ticket: number | undefined;
  private revision = 0;

  constructor(private readonly request: HoverFrames, private readonly place: (id: string) => void) {}

  follow(next: string | null): void {
    if (this.target === next) return;
    const generation = ++this.revision;
    if (this.ticket !== undefined) this.request.discard(this.ticket);
    this.ticket = undefined;
    this.target = next;
    if (next === null) return;
    const update = () => {
      if (this.revision !== generation) return;
      this.ticket = undefined;
      this.place(next);
      if (this.revision === generation) this.ticket = this.request.enqueue(update);
    };
    update();
  }
}
