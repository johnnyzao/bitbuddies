// The R09 interior shell, without demonstration characters or office data.
(() => {
  function draw(ctx, mode) {
    const day = mode === 'day';
    const r = (x, y, w, h, color) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); };
    const edge = day ? '#6d8693' : '#223541';
    r(0, 0, 640, 320, day ? '#8ba5b2' : '#263944');
    r(60, 35, 520, 262, '#182733');
    r(63, 38, 514, 256, edge);
    r(72, 48, 496, 230, day ? '#bdac91' : '#695b54');
    const textures = day ? ['#c5b196', '#d2bda0', '#cbb89c'] : ['#6b5b51', '#755f51', '#816d5f'];
    for (let row = 0; row < 17; row++) for (let col = 0; col < 25; col++) {
      r(74 + col * 19, 124 + row * 9, 18, 8, textures[(row * 17 + col * 53 + row * col) % 3]);
    }
    r(72, 48, 496, 75, day ? '#adc1c9' : '#3a505e');
    r(72, 116, 496, 6, edge);
    r(72, 48, 496, 2, '#e1edf080');
    for (const x of [105, 238, 371]) {
      r(x, 57, 105, 43, edge);
      r(x + 3, 59, 99, 38, day ? '#739da8' : '#162833');
      r(x + 7, 63, 90, 29, day ? '#c1e3e3' : '#345260');
      r(x + 49, 59, 4, 38, edge);
      r(x, 97, 105, 4, day ? '#e2e8e4' : '#587178');
      r(x + 10, 78, 35, 14, day ? '#a4c5c6' : '#293f47');
      r(x + 69, 82, 16, 10, day ? '#9eb6b5' : '#304e59');
    }
    for (const x of [111, 415]) {
      r(x - 6, 175, 103, 9, '#1b283448');
      r(x + 3, 162, 5, 23, '#33454c');
      r(x + 83, 162, 5, 23, '#33454c');
      r(x, 158, 92, 12, day ? '#60818a' : '#47616a');
      r(x, 156, 92, 10, day ? '#b9cbc6' : '#779294');
      r(x + 26, 151, 19, 10, '#293a45');
      r(x + 28, 153, 14, 6, '#a9e9e9');
      r(x + 62, 158, 8, 5, '#d7aa69');
    }
    r(250, 220, 141, 45, day ? '#7f9da3' : '#425e6a');
    r(257, 226, 127, 33, day ? '#8fadb4' : '#506c79');
    r(70, 273, 499, 7, edge);
    r(302, 269, 37, 12, '#a9e9e9');
    r(306, 281, 29, 6, '#456470');
  }
  window.CircuitVisitArt = { draw };
})();
