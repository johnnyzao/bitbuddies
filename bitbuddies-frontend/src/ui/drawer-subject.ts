export interface DrawerReading<T> { current: T | undefined; report: T | undefined }

/** A drawer can retain a report for an ended subject, but never across subject changes. */
export class DrawerSubject<T extends { id: string }> {
  private key = '';
  private retained?: T;

  get id(): string { return this.key; }
  get report(): T | null { return this.retained ?? null; }

  select(id: string): boolean {
    if (this.key === id) return false;
    this.retained = undefined;
    this.key = id;
    return true;
  }

  read(find: (id: string) => T | null | undefined): DrawerReading<T> {
    if (this.key === '') return { current: undefined, report: undefined };
    const snapshot = find(this.key);
    const sameSubject = snapshot && snapshot.id === this.key ? snapshot : undefined;
    if (sameSubject) this.retained = sameSubject;
    return { current: sameSubject, report: this.retained };
  }
}

type Destination = { id: string; type: 'agent' | 'room' } | null;

/** Repeated frames keep scroll and focus. A changed subject keeps the panel only if its kind matches. */
export function drawerTransition(previous: Destination, next: Destination): 'unchanged' | 'update-subject' | 'replace-view' {
  if (previous === null && next === null) return 'unchanged';
  if (previous?.type !== next?.type) return 'replace-view';
  return previous?.id === next?.id ? 'unchanged' : 'update-subject';
}
