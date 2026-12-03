export const CAR_WIDTH: number;
export const CAR_HEIGHT: number;
export const CAR_WHEEL_PHASES: number;
export const CAR_PHASE_DISTANCE: number;
export const carProfiles: ReadonlyArray<{
  make: string;
  model: string;
  file: string;
  paint: string;
  sheet: string;
}>;
export function loadCarProfiles(): readonly HTMLImageElement[];
export function carWheelPhase(distance: number): number;
export function paintCar(
  context: CanvasRenderingContext2D,
  image: HTMLImageElement | undefined,
  phase: number,
  facing: -1 | 1,
  x: number,
  y: number,
): void;
