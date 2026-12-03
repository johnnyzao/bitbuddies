// BitBuddies original coatings, designed in pixels at the scale of the building.
// The reasons keep the size on the map. The last board or slab ends in the cutout.
function brush(ctx, x, y, w, h) {
  return (color, left, top, width = 1, height = 1) => {
    const right = Math.min(w, left + width);
    const bottom = Math.min(h, top + height);
    left = Math.max(0, left);
    top = Math.max(0, top);
    if (right <= left || bottom <= top) return;
    ctx.fillStyle = color;
    ctx.fillRect(x + left, y + top, right - left, bottom - top);
  };
}

function variation(column, row) {
  let value = Math.imul(column + 71, 1597334677) ^ Math.imul(row + 29, 381201581);
  value = Math.imul(value ^ (value >>> 16), 2246822519);
  return (value ^ (value >>> 13)) >>> 0;
}

function pine(ctx, x, y, w, h, theme) {
  const rect = brush(ctx, x, y, w, h);
  const boards = [theme.floor[0], "#c2986d", "#bc9269", "#b68c63", "#c09a73"];
  const grains = ["#b58a60", "#ba9067", "#b38a62", "#ae845d", "#b68e67"];
  const highlights = ["#c79e74", "#cba37a", "#c49b72", "#be946b", "#c8a17a"];
  for (let top = 0, row = 0; top < h; top += 7, row++) {
    let left = -(variation(0, row) % 29);
    for (let column = 0; left < w; column++) {
      const seed = variation(column, row);
      const width = 34 + seed % 25;
      const tone = (seed >>> 5) % boards.length;
      const grain = grains[tone];
      const light = highlights[tone];
      rect(boards[tone], left, top, width, 7);
      rect("#a7815c", left, top + 6, width);
      rect("#aa815c", left, top, 1, 6);
      rect(light, left + 2, top, 4 + (seed >>> 10) % 14);
      const start = left + 3 + (seed >>> 9) % 8;
      if ((column + 2 * row) % 5 === 0) {
        // The fibers open around the dark eye and close back to the right.
        rect(grain, start, top + 3, 6);
        rect(grain, start + 6, top + 2, 6);
        rect(grain, start + 12, top + 3, 7);
        rect(grain, start + 6, top + 4, 6);
        rect("#a87e58", start + 8, top + 3, 3);
        rect(light, start + 5, top + 5, 6);
      } else {
        const length = 8 + (seed >>> 16) % 12;
        rect(grain, start, top + 3, length);
        rect(grain, start + length, top + 2, 4);
        if (seed % 3 === 0) rect(light, start + 5, top + 4, length - 3);
      }
      left += width;
    }
  }
}

// The color of the bed and the drawings on the faces depend on the quarry.
function masonry(ctx, x, y, w, h, tileW, tileH, palette, face, stagger = true) {
  const rect = brush(ctx, x, y, w, h);
  rect(palette.joint, 0, 0, w, h);
  for (let top = 0, row = 0; top < h; top += tileH, row++) {
    const offset = stagger && row % 2 ? Math.floor(tileW / 2) : 0;
    for (let left = -offset, column = 0; left < w; left += tileW, column++) {
      const seed = variation(column, row);
      rect(palette.body[seed % palette.body.length], left + 1, top + 1, tileW - 1, tileH - 1);
      face(rect, left, top, seed, palette);
    }
  }
}

function corridorLimestone(ctx, x, y, w, h, theme) {
  const palette = {
    joint: "#b3a68f", body: [theme.stone[0], "#c7baa3", "#cbbfa8", "#c4b8a1"],
    light: "#d7cbb4", vein: "#bcb098",
  };
  masonry(ctx, x, y, w, h, 18, 11, palette, (rect, left, top, seed, p) => {
    rect(p.light, left + 2, top + 1, 4 + (seed >>> 6) % 9);
    if (seed % 4 === 0) {
      // Oblique fracture that disappears in the thickness of the slab.
      rect(p.vein, left + 3, top + 7, 3);
      rect(p.vein, left + 6, top + 6, 5);
      rect(p.vein, left + 11, top + 5, 2);
      rect(p.light, left + 7, top + 7, 3);
    } else if (seed % 4 === 1) {
      rect(p.vein, left + 13, top + 8, 2);
      rect(p.joint, left + 16, top + 10, 2);
      rect(p.light, left + 15, top + 9, 2);
    }
  });
}

function receptionLimestone(ctx, x, y, w, h) {
  const palette = {
    joint: "#b7a692", body: ["#d0c1aa", "#cebea9", "#ccbaa5", "#d3c3ad"],
    rose: "#c2ad9b", shell: "#decfb9",
  };
  masonry(ctx, x, y, w, h, 12, 9, palette, (rect, left, top, seed, p) => {
    rect("#d7c8b3", left + 1, top + 1, 3 + (seed >>> 8) % 5);
    if (seed % 5 < 2) {
      // Small pink lenses and closed shell sections in the lioz.
      rect(p.rose, left + 4, top + 4, 3);
      rect(p.rose, left + 3, top + 5);
      rect(p.rose, left + 5, top + 6, 3);
      rect(p.shell, left + 5, top + 5, 2);
    } else if (seed % 5 === 2) {
      rect(p.rose, left + 8, top + 7, 3);
      rect(p.rose, left + 6, top + 8, 2);
    }
  });
}

function kitchenTile(ctx, x, y, w, h, theme) {
  const palette = {
    joint: "#99a799", body: [theme.kitchen[0], "#adb9aa", "#b8c1b0", "#b1bdad"],
    light: "#c6cfbb", edge: "#a6b2a2",
  };
  masonry(ctx, x, y, w, h, 12, 10, palette, (rect, left, top, seed, p) => {
    rect(p.light, left + 2, top + 1, 5 + seed % 4);
    rect("#bdc7b5", left + 1, top + 2, 1, 3);
    rect(p.edge, left + 7, top + 9, 5);
    if (seed % 7 === 0) {
      rect("#aa9e86", left + 11, top + 7, 1, 2);
      rect("#c8b9a0", left + 10, top + 8);
    }
  }, false);
}

function pavement(ctx, x, y, w, h) {
  const palette = {
    joint: "#a39781", body: ["#b9ad94", "#b5aa93", "#bcb098", "#b7ad98"],
    edge: "#c9bca2", grit: "#aa9f88",
  };
  masonry(ctx, x, y, w, h, 15, 8, palette, (rect, left, top, seed, p) => {
    const nick = 2 + (seed >>> 7) % 7;
    rect(p.edge, left + 2, top + 1, 6);
    rect(p.grit, left + nick, top + 5, 2);
    if (seed % 3 === 0) {
      rect(p.joint, left + 1, top + 1, 2);
      rect(p.edge, left + 1, top + 2, 2);
      rect("#bfb39a", left + nick + 3, top + 4, 3);
    }
  });
}

// A single tile of eight pixels fits on the shoulder and horizontal strip.
const leafTile = [
  "..ss...", ".sa...s", "..a..sa", "...gag.", ".sa.g..", "sa...s.", "a.....s",
];
function azulejo(ctx, x, y, w, h, theme) {
  const rect = brush(ctx, x, y, w, h);
  const enamel = { s: "#9bb3a5", a: "#6a9288", g: theme.accent };
  rect("#abae9b", 0, 0, w, h);
  const vertical = w < h;
  const topEdge = vertical ? 0 : Math.floor((h % 8) / 2);
  for (let top = topEdge, row = 0; top < h; top += 8, row++) {
    for (let left = 0, column = 0; left < w; left += 8, column++) {
      const mirrored = (column + row) % 2;
      rect(mirrored ? "#dddcc6" : "#d7d9c3", left + 1, top + 1, 7, 7);
      rect("#ece7cf", left + 2, top + 1, 4);
      leafTile.forEach((line, dy) => {
        for (let dx = 0; dx < line.length; dx++) {
          if (line[dx] !== ".") rect(enamel[line[dx]], left + 1 + (mirrored ? 6 - dx : dx), top + 1 + dy);
        }
      });
    }
  }
  if (vertical) {
    rect("#78958a", 0, 0, 1, h);
  } else {
    rect("#78958a", 0, 0, w);
    rect("#78958a", 0, h - 1, w);
    if (topEdge > 0) rect(theme.paper, 0, h - topEdge, w);
  }
}

function rug(ctx, x, y, w, h, theme) {
  const rect = brush(ctx, x, y, w, h);
  rect("#86584d", 0, 0, w, h);
  rect(theme.rug[0], 1, 1, w - 2, h - 2);
  rect("#b47d66", 2, 2, w - 4, h - 4);
  rect("#9e6859", 3, 3, w - 6, h - 6);
  rect("#bc8c70", 6, 6, w - 12, h - 12);
  rect(theme.rug[1], 7, 7, w - 14, h - 14);
  for (let dx = 7; dx < w - 8; dx += 7) {
    for (const dy of [3, h - 6]) {
      rect("#ba8970", dx, dy + 1, 2);
      rect("#cf9d7b", dx + 2, dy, 2);
      rect("#ba8970", dx + 4, dy + 1);
    }
  }
  for (let dy = 8; dy < h - 8; dy += 6) {
    for (const dx of [3, w - 6]) {
      rect("#bb896f", dx + 1, dy, 1, 2);
      rect("#c79678", dx, dy + 2);
    }
  }
  // Small threads interrupted in the wool field, more spaced than on the edge.
  for (let dy = 10, row = 0; dy < h - 9; dy += 4, row++) {
    for (let dx = 10 + variation(0, row) % 9; dx < w - 12; dx += 15) {
      rect(row % 3 === 0 ? "#b07868" : "#a46d60", dx, dy, 2 + variation(dx, row) % 3);
    }
  }
}

function limeWall(ctx, x, y, w, h, theme) {
  const rect = brush(ctx, x, y, w, h);
  const cornice = Math.max(1, Math.round(h * 3 / 25));
  const plinth = h - Math.max(1, Math.round(h * 4 / 25));
  rect(theme.wall[1], 0, 0, w, h);
  rect(theme.wall[0], 0, 0, w, cornice);
  rect("#998d79", 0, cornice - 1, w);
  rect("#d8cbb4", 0, cornice, w);
  rect(theme.wall[3], 0, cornice + 1, w);
  for (let left = 3, section = 0; left < w; left += 29, section++) {
    const seed = variation(section, 4);
    const top = cornice + 3 + seed % Math.max(1, plinth - cornice - 5);
    if (top + 1 >= plinth) continue;
    rect("#e1d6bf", left + 4, top, 3 + seed % 5);
    rect("#e4d9c2", left + 1, top + 1, 5);
    rect("#ece1ca", left + 12, top - 1, 3 + seed % 4);
  }
  rect("#d9ceb8", 0, plinth, w);
  rect(theme.wall[2], 0, plinth + 1, w, h - plinth - 1);
  rect("#b3a691", 0, h - 1, w);
}

// In architectural pieces the scale affects each edge of the profile by the same rule.
function fittedBrush(ctx, x, y, w, h, nativeW, nativeH) {
  const rect = brush(ctx, x, y, w, h);
  return (color, left, top, width = 1, height = 1) => {
    const dx = Math.round(left * w / nativeW);
    const dy = Math.round(top * h / nativeH);
    rect(color, dx, dy, Math.round((left + width) * w / nativeW) - dx,
      Math.round((top + height) * h / nativeH) - dy);
  };
}

function windowWithShutters(ctx, x, y, w, h, theme) {
  const rect = fittedBrush(ctx, x, y, w, h, 52, 16);
  // The doors open on the wall.
  rect(theme.wall[0], 4, 0, 44, 15);
  rect("#a49981", 5, 1, 42, 13);
  rect("#ebdfc5", 6, 1, 40);
  rect("#66695b", 7, 2, 38, 11);
  for (let pane = 0; pane < 4; pane++) {
    const left = 8 + pane * 9;
    rect("#aec9c3", left, 3, 8, 9);
    rect("#c9d9c9", left, 3, 8, 3);
    rect("#dce2cc", left, 3, 4);
    rect("#a3bdb6", left + 4, 9, 4, 3);
    rect("#8baba5", left + 6, 11, 2);
    if (pane === 0 || pane === 3) rect("#bdd2c6", left + 1, 8, 2, 3);
    if (pane < 3) rect("#c4bc9f", left + 8, 3, 1, 9);
  }
  rect("#ded4b5", 8, 6, 35);
  rect("#979781", 8, 7, 35);
  rect("#706d5b", 25, 2, 2, 11);
  rect("#e3d6b5", 25, 2, 1, 11);
  rect("#a78a50", 26, 8, 2);
  for (const left of [0, 45]) {
    rect("#405b55", left, 2, 7, 12);
    rect(theme.accent, left + 1, 3, 5, 10);
    rect("#87a398", left + 1, 3, 1, 9);
    for (const top of [4, 7, 10]) {
      rect("#83a094", left + 2, top, 3);
      rect("#476960", left + 2, top + 1, 3);
    }
  }
  rect("#938b77", 4, 13, 44);
  rect("#f1e5ca", 2, 14, 48);
  rect("#c4b8a0", 2, 15, 48);
  rect("#ddd2ba", 4, 15, 29);
}

function threshold(ctx, x, y, w, h, theme) {
  const rect = fittedBrush(ctx, x, y, w, h, 48, 17);
  for (const left of [0, 45]) {
    rect(theme.wall[0], left, 0, 3, 7);
    rect("#bcae96", left, 0, 2, 5);
    rect("#ddd1b7", left, 0, 2);
    rect("#958673", left + 1, 3);
  }
  rect("#a79b86", 3, 5, 42, 3);
  rect(theme.stone[2], 3, 5, 42, 2);
  rect("#ece1c7", 5, 5, 27);
  rect("#c7baa1", 33, 6, 6);
  rect("#bbac96", 38, 5, 3);
  rect("#455b52", 9, 10, 30, 7);
  rect("#809186", 10, 10, 28);
  rect(theme.accent, 10, 11, 28, 5);
  for (let dx = 11; dx < 36; dx += 4) {
    rect("#81968a", dx, 12, 2);
    rect("#637d70", dx + 1, 13, 2);
    rect("#81968a", dx + 2, 14, 2);
  }
}

export const studioSurfaces = {
  soalho: pine,
  calcario: corridorLimestone,
  "calcario-rececao": receptionLimestone,
  ceramica: kitchenTile,
  azulejo,
  tapete: rug,
  passeio: pavement,
  "parede-de-cal": limeWall,
  "janela-com-portadas": windowWithShutters,
  soleira: threshold,
};
