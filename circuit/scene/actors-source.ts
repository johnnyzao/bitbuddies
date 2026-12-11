// The street, account stage and native office use the same approved cast and poses.
import { appearanceKey } from '../../bitbuddies-frontend/src/art/character/appearance';
import { bitbuddiesAppearance, comparisonSeeds } from '../../bitbuddies-frontend/src/art/character/cast';
import {
  getCircuitPlayerAppearance,
  hasCircuitPlayerLocalDraft,
  hasStoredCircuitPlayerAppearance,
  hasStoredCircuitPlayerWardrobe,
  hydrateCircuitAccountAppearance,
  loadWardrobeSlots,
  markCircuitPlayerLocalDraft,
  sameCircuitAppearance,
  sanitizeCircuitAppearance,
  serializeWireAppearance,
  serializeWireWardrobe,
  subscribeCircuitPlayerAppearance,
} from '../../bitbuddies-frontend/src/art/character/circuit-player';
import { renderOfficeHuman, POSE_DURATION, POSE_FRAMES } from '../../bitbuddies-frontend/src/art/character/office-human-render';
import type { Appearance, Dir, Pose } from '../../bitbuddies-frontend/src/art/api';

const otherAppearances = [3, 10, 15].map(index => bitbuddiesAppearance(comparisonSeeds[index]));
const cache = new Map<string, { canvas: HTMLCanvasElement; ax: number; ay: number }>();
const MAX_CACHE_ENTRIES = 512;
const scale = 0.8;

subscribeCircuitPlayerAppearance(() => {
  for (const key of cache.keys()) {
    if (key.startsWith('0:')) cache.delete(key);
  }
});

function appearanceFor(avatar: number): Appearance {
  return avatar === 0 ? getCircuitPlayerAppearance() : otherAppearances[(avatar - 1) % otherAppearances.length] ?? otherAppearances[0];
}

function spriteFor(avatar: number | Appearance, dir: Dir, pose: Pose, time: number) {
  const frame = Math.floor(time / POSE_DURATION[pose]) % POSE_FRAMES[pose];
  let resolved: Appearance;
  let key: string;
  if (typeof avatar === 'number') {
    resolved = appearanceFor(avatar);
    key = [avatar, dir, pose, frame].join(':');
  } else {
    const sanitized = sanitizeCircuitAppearance(avatar);
    if (sanitized) {
      resolved = sanitized;
      key = [appearanceKey(resolved), dir, pose, frame].join(':');
    } else {
      resolved = appearanceFor(1);
      key = [1, dir, pose, frame].join(':');
    }
  }
  let sprite = cache.get(key);
  if (!sprite) {
    if (cache.size >= MAX_CACHE_ENTRIES) cache.clear();
    const { buf, ax, ay } = renderOfficeHuman({ appearance: resolved, dir, pose, frame });
    const canvas = document.createElement('canvas');
    canvas.width = buf.w;
    canvas.height = buf.h;
    canvas.getContext('2d')!.putImageData(new ImageData(buf.data, buf.w, buf.h), 0, 0);
    sprite = { canvas, ax, ay };
    cache.set(key, sprite);
  }
  return sprite;
}

function draw(ctx: CanvasRenderingContext2D, avatar: number | Appearance, x: number, y: number, dir: Dir, pose: Pose, time: number) {
  const sprite = spriteFor(avatar, dir, pose, time);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(sprite.canvas, Math.round(x - sprite.ax * scale), Math.round(y - sprite.ay * scale),
    Math.round(sprite.canvas.width * scale), Math.round(sprite.canvas.height * scale));
}

function drawPreview(
  canvas: HTMLCanvasElement,
  avatar: number | Appearance = 0,
  options: { dir?: Dir; pose?: Pose; time?: number } = {},
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const sprite = spriteFor(avatar, options.dir ?? 'down', options.pose ?? 'stand', options.time ?? 0);
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  ctx.imageSmoothingEnabled = false;
  const zoom = Math.max(1, Math.floor(Math.min((w - 4) / sprite.canvas.width, (h - 4) / sprite.canvas.height)));
  const drawW = sprite.canvas.width * zoom;
  const drawH = sprite.canvas.height * zoom;
  const drawX = Math.round((w - drawW) / 2);
  const drawY = Math.round(h - drawH - 2);
  ctx.drawImage(sprite.canvas, drawX, drawY, drawW, drawH);
}

function playerState() {
  const appearance = getCircuitPlayerAppearance();
  return {
    appearance,
    hasStoredAppearance: hasStoredCircuitPlayerAppearance(),
    hasStoredWardrobe: hasStoredCircuitPlayerWardrobe(),
    hasLocalDraft: hasCircuitPlayerLocalDraft(),
    wirePayload: {
      appearance: serializeWireAppearance(appearance),
      wardrobe: serializeWireWardrobe(loadWardrobeSlots()),
    },
  };
}

Object.assign(window, {
  CircuitActors: {
    draw,
    drawPreview,
    playerState,
    sameAppearance: sameCircuitAppearance,
    hydrateAccount: hydrateCircuitAccountAppearance,
    clearLocalDraft: () => markCircuitPlayerLocalDraft(false),
  },
});
