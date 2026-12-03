export const depthLayers = ['furniture', 'foreground', 'person', 'street', 'vehicle'] as const;
export type DepthLayer = typeof depthLayers[number];

type Bucket<T> = Map<DepthLayer, T[]>;

/** Within a row, layer priority is fixed and submissions to the same layer stay in order. */
export class OfficeDepthQueue<T> {
  private readonly rows = new Map<number, Bucket<T>>();
  private readonly reuse: Bucket<T>[] = [];

  put(row: number, layer: DepthLayer, value: T): void {
    let bucket = this.rows.get(row);
    if (!bucket) {
      bucket = this.reuse.pop() ?? new Map();
      this.rows.set(row, bucket);
    }
    const values = bucket.get(layer);
    if (values) values.push(value);
    else bucket.set(layer, [value]);
  }

  paint(draw: (value: T) => void): void {
    try {
      const sorted = Array.from(this.rows.keys()).sort((top, bottom) => top - bottom);
      for (const row of sorted) {
        const bucket = this.rows.get(row)!;
        for (const layer of depthLayers) bucket.get(layer)?.forEach(draw);
      }
    } finally {
      this.clear();
    }
  }

  clear(): void {
    // Do not keep removed actors or rooms reachable between frames.
    for (const bucket of this.rows.values()) {
      for (const values of bucket.values()) values.length = 0;
      this.reuse.push(bucket);
    }
    this.rows.clear();
  }
}
