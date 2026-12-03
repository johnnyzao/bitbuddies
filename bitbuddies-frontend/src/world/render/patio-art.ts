export const FOUNTAIN_FRAMES = 6;

const basinRows = [10, 7, 5, 3, 2, 1, 0, 0, 0, 1, 2, 3, 5, 7, 10];
const waterRows = [8, 5, 3, 1, 0, 0, 0, 1, 3, 5, 8];

/** Source of native grid singing of 48 × 40 , based on ( 24 , 35 ). */
export function paintPatioFountain(ctx: CanvasRenderingContext2D, frame: number): void {
  const px = (color: string, x: number, y: number, w = 1, h = 1) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  };
  const basin = (color: string, y: number) => {
    basinRows.forEach((inset, row) => px(color, 2 + inset, y + row, 44 - inset * 2));
  };

  basin('#626e68', 21);
  basin('#989b87', 19);
  basin('#b7b6a0', 17);
  basin('#ded8bd', 16);
  waterRows.forEach((inset, row) => px(row < 4 ? '#315e6c' : '#497b85', 6 + inset, 18 + row, 36 - inset * 2));
  px('#f0e5c7', 12, 16, 24);
  px('#c9c4a9', 12, 31, 24, 2);
  px('#818976', 15, 33, 18);

  // The pedestal and the upper basin always rest on the same pixels.
  px('#374d50', 20, 23, 8, 2);
  px('#a2a28a', 21, 14, 6, 9);
  px('#d0cbb0', 21, 14, 2, 8);
  px('#757f70', 18, 12, 12, 3);
  px('#aaa994', 16, 10, 16, 3);
  px('#ded8bf', 16, 10, 16);
  px('#548893', 19, 11, 10);
  px('#6e928d', 23, 9, 2, 3);

  // Six phases of the water, the jet maintains its origin, and the rings open in the basin.
  const rise = [4, 3, 2, 2, 3, 4][frame];
  px('#79b4bf', 23, rise + 1, 2, 9 - rise);
  px('#d0e7e5', 23, rise, 1, 5);
  const drops = [[21, 6, 26, 7], [20, 6, 28, 8], [19, 7, 29, 10], [19, 9, 28, 13], [20, 11, 27, 15], [21, 13, 26, 17]];
  const [leftX, leftY, rightX, rightY] = drops[frame];
  px('#b0d7d9', leftX, leftY);
  px('#9bcad0', rightX, rightY, 1, 2);
  px('#83b7be', 16, 14 + frame, 1, 2);
  px('#8fbec4', 31, 14 + (frame + 3) % FOUNTAIN_FRAMES, 1, 2);
  const ripple = 2 + frame;
  px('#759fa9', 15 - ripple, 26, ripple * 2);
  px('#a4c5c6', 33 - ripple, 23, ripple * 2);
  px('#6d98a3', 26, 28, 7);
}

/** 34 × 24 grid terracotta bed based on ( 17 , 20 ). */
export function paintPatioPlanter(ctx: CanvasRenderingContext2D, planting: number): void {
  const px = (color: string, x: number, y: number, w = 1, h = 1) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  };
  px('#6e4a39', 3, 10, 28, 10);
  px('#a96750', 4, 12, 26, 6);
  px('#c78261', 5, 13, 24, 2);
  px('#905741', 5, 18, 24);
  px('#d79368', 2, 9, 30, 4);
  px('#e3ab7e', 4, 8, 26);
  px('#594738', 4, 9, 26, 2);
  px('#836049', 6, 10, 22);

  const palettes = [
    ['#526d4d', '#87a06a', '#dbc283', [[8, 6], [14, 4], [20, 5], [25, 6]]],
    ['#526b5b', '#94a582', '#c4b0ce', [[8, 5], [13, 3], [19, 2], [25, 4]]],
    ['#526744', '#88a060', '#e3b19a', [[7, 7], [13, 5], [19, 6], [25, 5]]],
  ] as const;
  const [stem, leaf, petal, plants] = palettes[planting % palettes.length];
  for (const [x, y] of plants) {
    px(stem, x, y, 2, 11 - y);
    px(leaf, x - 2, y + 3, 3, 1);
    px(leaf, x + 1, y + 2, 3, 2);
    px(petal, x - 1, y, 3);
    px(petal, x, y - 1, 1, 3);
    px('#f1d59b', x, y);
  }
}
