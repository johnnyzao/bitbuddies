const FNV_OFFSET = 0x811c9dc5;
const DRAW_STEP = 0x6d2b79f5;
const UINT32_RANGE = 2 ** 32;

/** Mix UTF-16 code units so persisted visual seeds stay stable. */
export function hash32(input: string): number {
  let state = FNV_OFFSET;
  for (let offset = 0; offset < input.length; offset++) {
    const word = state ^ input.charCodeAt(offset);
    // The FNV prime is 2^24 + 2^8 + 2^7 + 2^4 + 2^1 + 1.
    state = ((word << 24) + (word << 8) + (word << 7) + (word << 4) + (word << 1) + word) | 0;
  }
  return state >>> 0;
}

function sampleWord(origin: number, draw: number): number {
  const word = (origin + Math.imul(draw, DRAW_STEP)) | 0;
  const stirred = Math.imul(word ^ (word >>> 15), word | 1);
  const folded = stirred ^ ((stirred + Math.imul(stirred ^ (stirred >>> 7), stirred | 61)) | 0);
  return (folded ^ (folded >>> 14)) >>> 0;
}

/** Step through the Mulberry sequence by draw index rather than mutating its seed. */
export function mulberry32(seed: number): () => number {
  const origin = seed | 0;
  let draw = 0;
  return () => {
    draw = (draw + 1) | 0;
    return sampleWord(origin, draw) / UINT32_RANGE;
  };
}
