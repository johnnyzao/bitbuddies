export interface FurnitureDrawing {
  width: number;
  height: number;
  paint(context: CanvasRenderingContext2D, x: number, y: number, variant: string | undefined, state: number, seed: number): void;
}

export const officeFurniture: Record<string, FurnitureDrawing>;
export const planningComputer: FurnitureDrawing;
