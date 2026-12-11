import type { AppearanceParts } from '../../../shared/appearance';
import type { FurnitureKind } from './office-fixture-catalog';

export type { FurnitureKind } from './office-fixture-catalog';

// One square in the office plan, measured in unscaled canvas pixels.
export const TILE = 16;

export type Dir = 'down' | 'up' | 'left' | 'right';

export type Pose =
  | 'stand'
  | 'walk'
  | 'run'
  | 'sit'
  | 'type'
  | 'sleep'
  | 'drink'
  | 'use'
  | 'raise_hand'
  | 'talk'
  | 'stretch'
  | 'read'
  | 'play'
  | 'wait'
  | 'cheer'
  | 'laugh'
  | 'game'
  | 'rps'
  | 'groom'
  | 'sulk';

export type HeldItem = 'none' | 'coffee' | 'water' | 'papers' | 'laptop' | 'book' | 'box' | 'paddle' | 'popcorn'
  | 'controller'
  | 'rock'
  | 'paper'
  | 'scissors'
  | 'phone'
  | 'lipstick'
  | 'comb';

export type HairStyle =
  | 'short' | 'buzz' | 'spiky' | 'side_part' | 'curly' | 'afro' | 'bob' | 'long' | 'ponytail' | 'bun' | 'pigtails'
  | 'mohawk' | 'bald' | 'wavy';

export type TopStyle = 'tshirt' | 'hoodie' | 'shirt_tie' | 'sweater' | 'jacket' | 'blouse' | 'polo';

export type Accessory = 'none' | 'glasses' | 'sunglasses' | 'headphones' | 'cap' | 'beanie' | 'earrings' | 'bow';

export const BITBUDDIES_SUBAGENT_LANYARD = '#f6c660';

export interface Appearance {
  skin: string;
  hair: string;
  hairStyle: HairStyle;
  eyes: string;
  top: string;
  topAccent: string;
  topStyle: TopStyle;
  bottom: string;
  shoes: string;
  accessory: Accessory;
  accessoryColor: string;
  lanyard: string | null;
  look: 'f' | 'm';
  facialHair?: 'none' | 'stubble' | 'beard' | 'mustache' | 'goatee';
  bottomStyle?: 'pants' | 'shorts' | 'skirt';
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type SpriteRectName = 'screen' | 'board' | 'frame' | 'glass' | 'face' | 'tv' | 'sign' | 'art' | 'glow'
  | 'screen2' | 'book' | 'terminal';

export interface Sprite {
  canvas: HTMLCanvasElement;
  // Point that the scene aligns with the actor's feet or the bottom center
  // of the fixture's placement on the plan.
  ax: number;
  ay: number;
  rects?: Partial<Record<SpriteRectName, Rect>>;
}

export interface FurnitureSprites {
  base: Sprite;
  // Drawn after the actor that occupies this tile.
  front?: Sprite;
}

export type PortraitExpression = 'glance' | 'blink' | 'smile';

export interface CharacterFrameRequest {
  appearance: Appearance;
  dir: Dir;
  pose: Pose;
  frame: number;
  held?: HeldItem;
  seated?: boolean;
  costume?: 'santa' | 'witch' | 'pumpkin' | 'vampire';
  variant?: 'salazar';
  dotAvatar?: Uint8ClampedArray<ArrayBuffer>;
  expression?: PortraitExpression;
}

export type FloorKind =
  | 'carpet'
  | 'wood'
  | 'tile_check'
  | 'tile_white'
  | 'concrete'
  | 'marble'
  | 'grass'
  | 'sidewalk'
  | 'street';

export type WallPattern = 'plain' | 'stripes' | 'tiles' | 'wood_panel' | 'brick' | 'glass' | 'marble';

export interface WallStyle {
  base: string;
  trim?: string;
  pattern?: WallPattern;
  exterior?: boolean;
}

export interface Doorway {
  x: number;
  w: number;
}

export type ScreenMode =
  | 'off'
  | 'standby'
  | 'idle'
  | 'code'
  | 'terminal'
  | 'browser'
  | 'search'
  | 'chat'
  | 'docs'
  | 'tasks'
  | 'alert'
  | 'progress'
  | 'show'
  | 'game';

export interface RoomTheme {
  carpet: string;
  carpet2: string;
  wall: WallStyle;
  accent: string;
  deskVariant: string;
  chairVariant: string;
}

export type IconName = 'alert' | 'question' | 'zzz' | 'check' | 'heart' | 'coffee' | 'music' | 'idea' | 'sweat' | 'star' | 'lightning' | 'chat' | 'box' | 'wave'
  | 'hourglass'
  | 'hourglass_flip'
  | 'cobweb'
  | 'storm'
  | 'coin'
  | 'sparkle'
  | 'trophy'
  | 'hand_rock'
  | 'hand_paper'
  | 'hand_scissors';

// Canvas primitives consumed by the BitBuddies world renderer and avatar UI.
export interface ArtModule {
  appearanceFromSeed(seed: number, opts?: { look?: 'f' | 'm'; sub?: boolean; parts?: AppearanceParts }): Appearance;
  characterSprite(req: CharacterFrameRequest): Sprite;
  poseFrameCount(pose: Pose): number;
  poseFrameDuration(pose: Pose): number;
  furnitureSprites(kind: FurnitureKind, variant?: string, state?: number, opts?: { seed?: number }): FurnitureSprites;
  drawFloor(ctx: CanvasRenderingContext2D, kind: FloorKind, x: number, y: number, w: number, h: number, opts: { seed: number; tint?: string; tint2?: string }): void;
  drawRug(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string, seed: number): void;
  drawWallFace(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, style: WallStyle, opts?: { doorways?: Doorway[] }): void;
  drawWallTop(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, style: WallStyle): void;
  drawSouthWall(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, style: WallStyle, opts?: { doorways?: Doorway[] }): void;
  drawScreen(ctx: CanvasRenderingContext2D, r: Rect, mode: ScreenMode, t: number, seed: number): void;
  drawBoard(ctx: CanvasRenderingContext2D, r: Rect, items: readonly { status: 'pending' | 'in_progress' | 'completed' }[], t: number): void;
  drawWindowView(ctx: CanvasRenderingContext2D, r: Rect, hour: number, t: number, seed: number): void;
  drawClock(ctx: CanvasRenderingContext2D, r: Rect, date: Date): void;
  roomTheme(seed: number): RoomTheme;
  iconSprite(name: Exclude<IconName, 'coin'>, elapsedMs?: number): Sprite;
  footballLance?(t: number, seed: number): { lance: number; progress: number; right: boolean; period: number; goalAt: number };
  avatarCanvas(seed: number, opts?: { look?: 'f' | 'm'; sub?: boolean; scale?: number; parts?: AppearanceParts }): HTMLCanvasElement;
}
