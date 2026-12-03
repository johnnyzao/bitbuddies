type Point = { x: number; y: number };
type Size = { width: number; height: number };

// Keep the anchor next to the field, trying the opposite side before sliding along an edge.
function fit(anchor: number, panel: number, view: number): number {
  const inset = 8;
  const limit = view - inset - panel;
  if (limit < inset) return inset;
  if (anchor < inset) return inset;
  if (anchor <= limit) return anchor;
  const opposite = anchor - panel;
  return opposite >= inset && opposite <= limit ? opposite : limit;
}

export function renamePlacement(anchor: Point, panel: Size, viewport: Size): Point {
  return { x: fit(anchor.x, panel.width, viewport.width), y: fit(anchor.y, panel.height, viewport.height) };
}
