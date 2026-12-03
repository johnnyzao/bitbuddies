import type { Selection } from './api';
import type { Hit } from './input';

type Point = { x: number; y: number };
type Listener<T> = (value: T) => void;

interface InteractionPort {
  hit(x: number, y: number): Hit;
  focus(target: NonNullable<Selection>): void;
  follow(id: string | null): void;
  followEnabled(): boolean;
  exists(target: NonNullable<Selection>): boolean;
  cursor(agent: string | null): void;
}

export class OfficeInteraction {
  private readonly changes = new Set<Listener<Selection>>();
  private readonly hovers = new Set<Listener<string | null>>();
  private pointer: Point | null = null;
  private hovered: string | null = null;
  private picked: Selection = null;

  constructor(private readonly port: InteractionPort) {}

  get selection(): Selection { return this.picked; }
  get agent(): string | null { return this.picked?.type === 'agent' ? this.picked.id : null; }

  onSelect(callback: Listener<Selection>): () => void { return this.listen(this.changes, callback); }
  onHover(callback: Listener<string | null>): () => void { return this.listen(this.hovers, callback); }

  private listen<T>(list: Set<Listener<T>>, callback: Listener<T>): () => void {
    list.add(callback);
    return () => { list.delete(callback); };
  }

  select(target: Selection, focus = false): void {
    const changed = target?.type !== this.picked?.type || target?.id !== this.picked?.id;
    this.picked = target;
    if (this.port.followEnabled()) this.port.follow(this.agent);
    if (target && focus) this.port.focus(target);
    if (changed) for (const listener of this.changes) listener(this.picked);
  }

  prune(): void {
    if (this.picked && !this.port.exists(this.picked)) this.select(null);
  }

  move(x: number, y: number, inside: boolean): void {
    this.pointer = inside ? { x, y } : null;
    if (inside) this.scanPointer();
    else this.setHover(null);
  }

  scanPointer(): void {
    if (!this.pointer) return;
    const target = this.port.hit(this.pointer.x, this.pointer.y);
    this.setHover(target?.type === 'agent' ? target.id : null);
  }

  resetHover(leave: boolean): void {
    this.setHover(null);
    if (leave) this.pointer = null;
  }

  private setHover(id: string | null): void {
    if (this.hovered === id) return;
    this.hovered = id;
    this.port.cursor(id);
    for (const listener of this.hovers) listener(id);
  }

  marks(): { agent: string | null; room: string | null; hover: string | null } {
    return { agent: this.agent, room: this.picked?.type === 'room' ? this.picked.id : null, hover: this.hovered };
  }

  detach(): void {
    this.changes.clear();
    this.hovers.clear();
  }
}
