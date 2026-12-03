const bandHeight = 32;

/** Screen-space reservations queried during a single overlay frame. */
export class OverlayOccupancy {
  private readonly bands = new Map<number, number[]>();
  private readonly edges: number[] = [];
  private readonly spare: number[][] = [];

  clear(): void {
    for (const list of this.bands.values()) {
      list.length = 0;
      this.spare.push(list);
    }
    this.bands.clear();
    this.edges.length = 0;
  }

  add(x: number, y: number, width: number, height: number): void {
    if (width <= 0 || height <= 0) return;
    const index = this.edges.length;
    const bottom = y + height;
    this.edges.push(x, y, x + width, bottom);
    for (let band = Math.floor(y / bandHeight); band < Math.ceil(bottom / bandHeight); band++) {
      let slots = this.bands.get(band);
      if (!slots) {
        slots = this.spare.pop() ?? [];
        this.bands.set(band, slots);
      }
      slots.push(index);
    }
  }

  covers(x: number, y: number, width: number, height: number): boolean {
    if (width <= 0 || height <= 0) return false;
    const bottom = y + height;
    const right = x + width;
    const last = Math.ceil(bottom / bandHeight);
    for (let band = Math.floor(y / bandHeight); band < last; band++) {
      const slots = this.bands.get(band);
      if (!slots) continue;
      for (const i of slots) {
        if (right > this.edges[i] && bottom > this.edges[i + 1] &&
            x < this.edges[i + 2] && y < this.edges[i + 3]) return true;
      }
    }
    return false;
  }
}
