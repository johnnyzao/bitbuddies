/** Optional local artwork. The renderer uses procedural furniture when the catalogue is empty. */
interface ImageSurface {
  img: HTMLImageElement;
  w: number;
  h: number;
}

export interface WallArtAsset extends ImageSurface {
  id: string;
  kind: 'painting' | 'poster';
  tiles: number;
  variant?: string;
  framed?: ImageSurface;
}

export interface WorldAssets {
  wallArt: WallArtAsset[];
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null ? value as Record<string, unknown> : undefined;
}

function assetPath(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.includes('..')) return;
  const relative = value.replace(/^\/+/, '');
  if (relative) return import.meta.env.BASE_URL + 'assets/' + relative;
}

export async function loadWorldAssets(signal?: AbortSignal): Promise<WorldAssets | null> {
  const images = new Map<string, Promise<ImageSurface | undefined>>();

  function readImage(file: unknown): Promise<ImageSurface | undefined> | undefined {
    const url = assetPath(file);
    if (!url || signal?.aborted) return;
    let pending = images.get(url);
    if (!pending) {
      const img = new Image();
      img.src = url;
      pending = img.decode().then(() => img.naturalWidth && img.naturalHeight
        ? { img, w: img.naturalWidth, h: img.naturalHeight } : undefined).catch(() => undefined);
      images.set(url, pending);
    }
    return pending;
  }

  async function loadPiece(value: unknown): Promise<WallArtAsset | undefined> {
    const piece = record(value);
    if (!piece || (piece.kind !== 'poster' && piece.kind !== 'painting') || !assetPath(piece.file)) return;
    const [image, framed] = await Promise.all([readImage(piece.file), readImage(record(piece.framed)?.file)]);
    if (!image) return;
    const defaultTiles = piece.kind === 'poster' ? 1 : image.w > 40 ? 4 : 2;
    return {
      ...image, id: String(piece.id), kind: piece.kind,
      tiles: typeof piece.tiles === 'number' && piece.tiles > 0 ? piece.tiles : defaultTiles,
      variant: typeof piece.variant === 'string' ? piece.variant : undefined, framed,
    };
  }

  try {
    const response = await fetch(import.meta.env.BASE_URL + 'assets/manifest.json', { cache: 'no-cache', signal });
    if (!response.ok || !response.headers.get('content-type')?.includes('json')) return null;
    const catalogue = record(await response.json())?.wallArt;
    if (!Array.isArray(catalogue)) return null;
    const pieces = await Promise.all(catalogue.map(loadPiece));
    const wallArt = pieces.filter((piece): piece is WallArtAsset => !!piece);
    return wallArt.length && !signal?.aborted ? { wallArt } : null;
  } catch {
    return null;
  }
}
