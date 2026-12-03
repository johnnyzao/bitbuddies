import coinUrl from '../../../identity/tostoes/adaptacao/bitbuddies-64.png?url';

export { coinUrl };

let image: HTMLImageElement | undefined;
let pixelCoin: HTMLCanvasElement | undefined;

function loadedCoin(): HTMLImageElement | undefined {
  if (!image) {
    image = new Image();
    image.src = coinUrl;
  }
  return image.complete && image.naturalWidth ? image : undefined;
}

export function drawCoin(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, width = size): void {
  const source = loadedCoin();
  if (!source) return;
  const smoothing = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(source, x, y, width, size);
  ctx.imageSmoothingEnabled = smoothing;
}

export function drawPixelCoin(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  if (!pixelCoin) {
    const source = loadedCoin();
    if (!source) return;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 14;
    const pixels = canvas.getContext('2d')!;
    pixels.imageSmoothingEnabled = true;
    pixels.imageSmoothingQuality = 'high';
    pixels.drawImage(source, 0, 0, 14, 14);
    pixelCoin = canvas;
  }
  ctx.drawImage(pixelCoin, x, y);
}
