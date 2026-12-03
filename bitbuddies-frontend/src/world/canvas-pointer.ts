type ViewportPointer = { clientX: number; clientY: number };
type CanvasBounds = Pick<HTMLElement, 'getBoundingClientRect'>;

/** Canvas gestures and pick tests both consume CSS pixels relative to the canvas. */
export function canvasPointer(target: CanvasBounds, event: ViewportPointer): { x: number; y: number } {
  const { left, top } = target.getBoundingClientRect();
  return { x: event.clientX - left, y: event.clientY - top };
}
