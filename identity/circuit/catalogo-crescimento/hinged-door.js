(() => {
  'use strict';

  // Width foreshortening and depth are separate. The leaf first moves inward,
  // then its opening widens as the plane turns away from the camera.
  const poses = [
    [0,   0, 0, 0, 0, 0, 0],
    [48,  1, 1, 1, 1, 0, 1],
    [106, 2, 2, 2, 1, 1, 1],
    [164, 4, 3, 3, 2, 1, 2],
    [222, 6, 4, 4, 3, 2, 2],
    [294, 7, 5, 5, 3, 2, 3],
    [364, 8, 5, 6, 4, 2, 3],
  ];
  const duration = poses.at(-1)[0];
  const threshold = 189;
  const pixel = (g, x, y, w, h, color) => {
    g.fillStyle = color;
    g.fillRect(x, y, w, h);
  };

  function getPose(age) {
    return poses.findLastIndex(([time]) => age >= time);
  }

  function step(age, opening) {
    const next = Math.max(0, Math.min(poses.length - 1, getPose(age) + (opening ? 1 : -1)));
    return poses[next][0];
  }

  function sourceColumn(i, leafWidth, visiting) {
    const features = visiting ? [0, 3, 5, 6, 7] : [0, 3, 8, 14, 15, 17];
    const end = features.at(-1);
    let dest = 0, src = 0;
    for (const feature of features.slice(1)) {
      const projected = Math.round(feature * (leafWidth - 1) / end);
      if (projected <= dest) continue;
      if (i <= projected) return Math.round(src + (feature - src) * (i - dest) / (projected - dest));
      dest = projected;
      src = feature;
    }
    return end;
  }

  function draw(g, { x, visiting, night, age, backdrop, crop }) {
    const phase = getPose(age);
    if (phase <= 0) return; // The rest pose is the unmodified Circuit sprite.
    const [, ownNarrow, ownTop, ownBottom, visitNarrow, visitTop, visitBottom] = poses[phase];
    const width = visiting ? 8 : 18;
    const hinge = x + (visiting ? 9 : -9), side = visiting ? -1 : 1;
    const narrow = visiting ? visitNarrow : ownNarrow;
    const tiltTop = visiting ? visitTop : ownTop;
    const tiltBottom = visiting ? visitBottom : ownBottom;
    const leafWidth = width - narrow;
    const free = hinge + side * (leafWidth - 1);
    const originalEdge = hinge + side * (width - 1);
    const openingX = visiting ? originalEdge : free + 1;
    const topAt = t => Math.round(152 + (visiting ? 5 * t : 0));
    const bottomAt = t => Math.round(188 - (visiting ? 3 * t : 0));

    // Replace only the original leaf silhouette with the recess. The frame,
    // hinge column and exterior steps stay from the source scenery.
    for (let i = 1; i < width; i++) {
      const t = i / (width - 1);
      const top = topAt(t), bottom = bottomAt(t);
      pixel(g, hinge + side * i, top, 1, bottom - top, night ? '#473328' : '#654837');
    }
    const lightEdge = visiting ? openingX : originalEdge;
    pixel(g, openingX, 158, narrow, 27, night ? '#c4834e' : '#bc895a');
    pixel(g, lightEdge, 156, 1, 30, night ? '#ffda95' : '#efc790');
    pixel(g, openingX, 185, narrow, 2, night ? '#ffdfa2' : '#ffe5ae');

    // The light emerges from the gap. It never relocates the sill itself.
    for (let row = 0; row < Math.min(7, narrow + 1); row++) {
      const spread = Math.floor(row * .65);
      const color = night ? row < 3 ? '#ffd58e6b' : '#e5b16b3a' : row < 3 ? '#ffdd9275' : '#cda05e3f';
      pixel(g, openingX - spread, threshold + row, narrow + spread * 2, 1, color);
    }

    // A native pixel column maps to one strip of the source leaf, compressed
    // between hinged and free corners. Glass and rail follow the same plane.
    for (let i = 1; i < leafWidth; i++) {
      const t = i / (leafWidth - 1);
      const index = sourceColumn(i, leafWidth, visiting);
      const sourceT = index / (width - 1);
      const sourceX = hinge + side * index;
      const sourceTop = topAt(sourceT), sourceBottom = bottomAt(sourceT);
      const top = topAt(t) + Math.round(tiltTop * t);
      const bottom = bottomAt(t) - Math.round(tiltBottom * t);
      const destX = hinge + side * i;
      g.drawImage(backdrop, sourceX - crop.x, sourceTop - crop.y, 1, sourceBottom - sourceTop,
        destX, top, 1, bottom - top);
      if (i === leafWidth - 1) pixel(g, destX, top, 1, bottom - top, night ? '#2b393b8c' : '#24343879');
    }

    // Preserve the catchlight at 1× even when nearest-column sampling would
    // omit the handle. Project its height with the rest of the free edge.
    const handleT = visiting ? 6 / 7 : 15 / 17;
    const handleX = hinge + side * Math.round(handleT * (leafWidth - 1));
    const handleTop = topAt(handleT) + Math.round(tiltTop * handleT);
    const handleBottom = bottomAt(handleT) - Math.round(tiltBottom * handleT);
    const handleY = Math.round(handleTop + (173 - topAt(handleT)) / (bottomAt(handleT) - topAt(handleT)) * (handleBottom - handleTop));
    pixel(g, handleX, handleY, 1, 2, '#c5e1d7');
  }

  window.CircuitHingedDoor = { draw, duration, step };
})();
