"use strict";
(() => {
  // actors-source.ts
  var ROW = { down: 0, left: 1, up: 2, right: 3 };
  var CAST = [0, 1, 2, 0];
  var WIDTH = 24;
  var HEIGHT = 34;
  var FOOT_X = 12;
  var FOOT_Y = 31;
  var atlas = new Image();
  atlas.src = new URL("assets/cast.png", document.currentScript.src).href;
  var ready = atlas.decode();
  function draw(ctx, avatar, x, y, direction, pose, time) {
    const row = CAST[avatar] * 4 + ROW[direction];
    const stride = pose === "walk" ? 100 : pose === "run" ? 64 : 0;
    const frame = stride ? 2 + Math.floor(time / stride) % 8 : Number((time + avatar * 600) % 3e3 >= 2860);
    const behindDesk = pose === "type" ? 5 : 0;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(
      atlas,
      frame * WIDTH,
      row * HEIGHT,
      WIDTH,
      HEIGHT,
      Math.round(x) - FOOT_X,
      Math.round(y) - FOOT_Y + behindDesk,
      WIDTH,
      HEIGHT
    );
  }
  Object.assign(window, { CircuitActors: { draw, ready } });
})();
