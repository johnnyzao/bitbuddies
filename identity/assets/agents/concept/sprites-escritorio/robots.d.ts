type Direction = 'sul' | 'norte' | 'este' | 'oeste';
type Action = 'idle' | 'walk' | 'work';
type Gesture = 'wait' | 'sleep' | 'raise_hand' | 'talk' | 'read' | 'stretch' | 'game' | 'play' | 'rps' | 'groom' | 'cheer' | 'laugh' | 'sulk';
type HeldItem = 'none' | 'coffee' | 'water' | 'papers' | 'laptop' | 'book' | 'box' | 'paddle' | 'popcorn' | 'controller' | 'rock' | 'paper' | 'scissors' | 'phone' | 'lipstick' | 'comb';

export const sprite: { width: number; height: number; footX: number; footY: number };
export const robots: readonly { id: string; name: string }[];
export const stepMs: number;
export const walkFrames: number;
export const idleMs: number;
export const gestureTiming: Readonly<Record<Gesture, { readonly frames: number; readonly duration: number }>>;
export function createSpriteAtlas(options?: { work?: boolean }): HTMLCanvasElement;
export function drawRobotPose(ctx: CanvasRenderingContext2D, index: number, direction: Direction, action: Action | Gesture | 'use' | 'drink', phase: number, seated: boolean, held?: HeldItem | null): void;
export function drawSeatedRobot(ctx: CanvasRenderingContext2D, index: number, direction: Direction, action: Action, phase: number): void;
export function drawRobot(ctx: CanvasRenderingContext2D, atlas: HTMLCanvasElement, index: number, direction: Direction, action: Action, phase: number, x: number, y: number): void;
