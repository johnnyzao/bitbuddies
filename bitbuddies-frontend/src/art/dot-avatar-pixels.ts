export const DOT_AVATAR_EDGE = 16;
export const DOT_AVATAR_PIXEL_COUNT = DOT_AVATAR_EDGE * DOT_AVATAR_EDGE;
const CHANNELS = 4;
const BYTE_COUNT = DOT_AVATAR_PIXEL_COUNT * CHANNELS;

/** Use this fixed-size raster instead of storing an uploaded image or a URL. */
export function readDotAvatarPixels(encoded: unknown): Uint8ClampedArray<ArrayBuffer> | undefined {
  if (typeof encoded !== 'string' || encoded.length !== Math.ceil(BYTE_COUNT / 3) * 4 ||
      !/^[A-Za-z0-9+/]+==$/.test(encoded)) return;
  try {
    const bytes = atob(encoded);
    if (bytes.length !== BYTE_COUNT) return;
    const result = Uint8ClampedArray.from(bytes, c => c.charCodeAt(0));
    let opaque = 0;
    for (let i = 3; i < result.length; i += CHANNELS) {
      if (result[i] === 255) opaque++;
      else if (result[i] !== 0 || result[i - 1] || result[i - 2] || result[i - 3]) return;
    }
    if (opaque >= 4) return result;
  } catch { /* Invalid persisted raster. */ }
}

export function normalizeDotAvatar(input: Uint8ClampedArray): string | undefined {
  if (input.length !== BYTE_COUNT) return;
  const edge = DOT_AVATAR_EDGE;
  const raster = new Uint8ClampedArray(input);
  const boundary = Array.from({ length: DOT_AVATAR_PIXEL_COUNT }, (_, i) => i)
    .filter(i => i % edge === 0 || i % edge === edge - 1 || i < edge || i >= edge * (edge - 1));
  const colorAt = (i: number) => i * CHANNELS;
  const corners = [0, edge - 1, edge * (edge - 1), edge * edge - 1].map(colorAt);
  const hasTransparentEdge = boundary.some(i => raster[colorAt(i) + 3] < 128);
  const similar = (a: number, b: number) =>
    [0, 1, 2].every(channel => Math.abs(raster[a + channel] - raster[b + channel]) <= 38);
  const backdrop = corners.find(a => corners.filter(b => similar(a, b)).length >= 3);

  // Only clear backdrop-coloured pixels connected to the outside of an opaque capture.
  // Areas of the face in the same colour must survive if they are surrounded by artwork.
  if (!hasTransparentEdge && backdrop !== undefined) {
    const removed = new Set<number>();
    const stack = boundary.filter(i => similar(colorAt(i), backdrop));
    while (stack.length) {
      const i = stack.pop()!;
      if (removed.has(i) || !similar(colorAt(i), backdrop)) continue;
      removed.add(i);
      if (i % edge > 0) stack.push(i - 1);
      if (i % edge < edge - 1) stack.push(i + 1);
      if (i >= edge) stack.push(i - edge);
      if (i < edge * (edge - 1)) stack.push(i + edge);
    }
    for (const i of removed) raster[colorAt(i) + 3] = 0;
  }
  for (let i = 0; i < raster.length; i += CHANNELS) {
    if (raster[i + 3] < 128) raster.fill(0, i, i + CHANNELS);
    else {
      for (let c = 0; c < 3; c++) raster[i + c] = Math.round(raster[i + c] / 17) * 17;
      raster[i + 3] = 255;
    }
  }
  const encoded = btoa(String.fromCharCode(...raster));
  return readDotAvatarPixels(encoded) ? encoded : undefined;
}
