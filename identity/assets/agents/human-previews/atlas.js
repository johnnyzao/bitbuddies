export const humanSprite = { width: 24, height: 34, footX: 12, footY: 31 };
const directions = ['sul', 'oeste', 'norte', 'este'];

export async function loadHumanAtlas() {
  const image = new Image();
  image.src = new URL('./cast.png', import.meta.url).href;
  await image.decode();
  return image;
}

export function drawPreviewHuman(ctx, atlas, index, direction, x, y) {
  const { width, height, footX, footY } = humanSprite;
  const row = (index % 3) * directions.length + Math.max(0, directions.indexOf(direction));
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(atlas, 0, row * height, width, height, Math.round(x - footX), Math.round(y - footY), width, height);
}
