import { factPair } from './fact-pair';

type Definition<K> = readonly [key: K, label: string, value?: Node];

/** Keeps one stable definition and value per measurement, including pre-mounted controls. */
export class DrawerMeasures<K extends string> {
  readonly el = document.createElement('dl');
  private readonly terms = new Map<K, ReturnType<typeof factPair>>();

  constructor(definitions: readonly Definition<K>[]) {
    this.el.className = 'ui-facts ui-stats';
    const content = document.createDocumentFragment();
    for (const [key,label,value] of definitions) {
      const pair = factPair(label, value);
      this.terms.set(key, pair);
      content.append(pair.row);
    }
    this.el.append(content);
  }

  label(key: K, label: string): void {
    const pair = this.terms.get(key);
    if (pair && pair.term.textContent !== label) pair.term.textContent = label;
  }

  set(key: K, value: string | null): void {
    const pair = this.terms.get(key);
    if (!pair) return;
    this.show(key,value !== null);
    if (value !== null && pair.detail.textContent !== value) pair.detail.textContent = value;
  }

  show(key: K, present: boolean): void {
    const pair = this.terms.get(key);
    if (!pair) return;
    if (pair.row.hidden === present) pair.row.hidden = !present;
  }
}
