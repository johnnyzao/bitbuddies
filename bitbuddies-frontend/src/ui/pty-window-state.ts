import type { PtyInfo } from '../../../shared/types';

type Target = { kind: 'local'; pty: PtyInfo; selectWhenReady: boolean } | { kind: 'external'; agent: string };

/** A window owns one screen, independent of the sessions attached to it. */
export class LazyPtyScreen<T> {
  private load?: Promise<T>;
  private screen?: T;

  constructor(private readonly mount: () => Promise<T>) {}

  get mounted(): T | undefined { return this.screen; }

  ready(): Promise<T> {
    return this.load ??= this.mount().then(screen => {
      this.screen = screen;
      return screen;
    });
  }
}

export class PtyWindowState {
  private target: Target | null = null;
  private intent = 0;
  private connection = 0;

  get open(): boolean { return this.target !== null; }
  get external(): string | null { return this.target?.kind === 'external' ? this.target.agent : null; }
  get local(): PtyInfo | null { return this.target?.kind === 'local' ? this.target.pty : null; }

  newIntent(): number { return ++this.intent; }
  stillWanted(intent: number): boolean { return intent === this.intent; }

  outside(agent: string): void {
    this.target = { kind: 'external', agent };
    this.connection++;
  }

  bind(pty: PtyInfo, selectWhenReady = false): number {
    this.target = { kind: 'local', pty, selectWhenReady };
    return ++this.connection;
  }

  bound(token: number): boolean { return token === this.connection; }

  close(): void {
    this.newIntent();
    this.connection++;
    this.target = null;
  }

  refresh(pty: PtyInfo): void {
    if (this.target?.kind === 'local' && this.target.pty.id === pty.id) this.target.pty = pty;
  }

  claimSelection(agent: string): boolean {
    const target = this.target;
    if (target?.kind !== 'local' || !target.selectWhenReady || target.pty.agentId !== agent) return false;
    target.selectWhenReady = false;
    return true;
  }
}
