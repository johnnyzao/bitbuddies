export interface FeedScrollMetrics {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
}

/** Following the newest entry is independent of whether the tape is visible. */
export class FeedViewport {
  private hovered = false;
  private awayFromEnd = false;

  get held(): boolean { return this.hovered || this.awayFromEnd; }

  pointer(inside: boolean): void {
    this.hovered = inside;
  }

  measure({ scrollTop, scrollHeight, clientHeight }: FeedScrollMetrics): void {
    const gap = Math.max(0, scrollHeight - clientHeight - scrollTop);
    this.awayFromEnd = gap > 24;
  }

  followTail(): void {
    this.hovered = false;
    this.awayFromEnd = false;
  }

  acceptsEntries(expanded: boolean): boolean {
    return !expanded || !this.held;
  }
}
