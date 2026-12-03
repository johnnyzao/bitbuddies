/** A keyboard shortcut follows the rendered request, not a component reused for another agent. */
export class PermissionFocus {
  private target: { agent: string; clock: number } | undefined;
  private clock = 0;

  request(agent: string): void {
    this.target = { agent, clock: ++this.clock };
  }

  present(agent: string, card: HTMLElement, current: () => boolean): void {
    const queued = this.target;
    if (queued?.agent !== agent) return;
    this.target = undefined;
    requestAnimationFrame(() => {
      if (this.clock !== queued.clock || card.hidden || !card.isConnected || !current()) return;
      card.focus({ preventScroll: true });
      card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
  }
}
