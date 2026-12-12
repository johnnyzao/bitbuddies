// Original landscape miniatures, drawn on a low resolution grid.
const artworks = new Map<number, string>();
export function scenery(id: number): string {
  if (artworks.has(id)) return artworks.get(id)!;
  const c = document.createElement('canvas');
  c.width = 200;
  c.height = 72;
  const g = c.getContext('2d')!;
  let seed = 910 + id * 71;
  const r = (n: number) => Math.floor(((seed = (seed * 16807) % 2147483647) / 2147483647) * n);
  function box(x: number, y: number, w: number, h: number, color: string | CanvasGradient) {
    g.fillStyle = color;
    g.fillRect(Math.floor(x), Math.floor(y), Math.floor(w), Math.floor(h));
  }
  function line(x: number, y: number, X: number, Y: number, col: string, w = 1) {
    let l = Math.max(Math.abs(x - X), Math.abs(y - Y), 1);
    for (let i = 0; i <= l; i++) box(Math.round(x + ((X - x) * i) / l), Math.round(y + ((Y - y) * i) / l), w, w, col);
  }
  function circle(x: number, y: number, R: number, col: string) {
    for (let j = -R; j <= R; j++) {
      let v = Math.round(Math.sqrt(R * R - j * j));
      box(x - v, y + j, 2 * v + 1, 1, col);
    }
  }
  function sky(...cols: string[]) {
    let gr = g.createLinearGradient(0, 0, 0, 68);
    cols.forEach((s, i) => gr.addColorStop(i / (cols.length - 1), s));
    box(0, 0, 200, 72, gr);
  }
  function glow(x: number, y: number, R: number, col: string) {
    let gr = g.createRadialGradient(x, y, 0, x, y, R);
    gr.addColorStop(0, col);
    gr.addColorStop(1, 'transparent');
    box(x - R, y - R, 2 * R, 2 * R, gr);
  }
  function stars(count: number, col: string) {
    for (let i = 0; i < count; i++) {
      let x = r(200),
        y = r(50);
      box(x, y, 1, 1, col);
      if (i % 14 === 0) {
        box(x - 1, y, 3, 1, col);
        box(x, y - 1, 1, 3, col);
      }
    }
  }
  function clouds(col: string, base = 4) {
    for (let i = 0; i < 21; i++) {
      let x = r(213) - 15,
        y = base + r(32);
      box(x - 5, y, 8 + r(27), 1, col);
      if (i % 2) {
        box(x, y - 2, 12 + r(10), 2, col);
        box(x + 4, y - 4, 7, 3, col);
      }
    }
  }
  function ridge(y: number, h: number, col: string) {
    let z = r(6);
    for (let x = 0; x < 200; x++) {
      z = Math.min(6, Math.max(0, z + r(3) - 1));
      box(x, y + z + Math.sin(x / 12) * h + Math.cos(x / 6) * 3, 1, 71, col);
    }
  }
  function sea(y: number, col: string, light: string, x: number) {
    box(0, y, 200, 72, col);
    for (let j = 0; j < 110; j++) box(r(200), y + r(72 - y), r(10) + 1, 1, '#ffffff33');
    for (let j = y; j < 72; j += 2) box(x - r(11), j, 5 + r(14), 1, light);
  }
  function pine(x: number, y: number, h: number, col: string) {
    box(x, y - h, 1, h, col);
    for (let j = 2; j < h * 0.92; j++) {
      let w = Math.floor(j * 0.23 * (j % 6 < 2 ? 0.7 : 1));
      box(x - w, y - h + j, w * 2 + 1, 1, col);
    }
  }
  function trees(col: string, h: number, y = 73) {
    for (let i = 0; i < 32; i++) pine(r(200), y, h + r(15), col);
  }
  function city(y: number, h: number, col: string, lit: string) {
    for (let x = -3; x < 205;) {
      let w = 5 + r(11),
        top = y - r(h);
      box(x, top, w, 76, col);
      box(x + 2, top - 2, w / 2, 2, col);
      if (r(3) === 0) box(x + 4, top - 7, 1, 8, col);
      for (let a = x + 2; a < x + w - 1; a += 3)
        for (let b = top + 2; b < 70; b += 4) if (!r(4)) box(a, b, 1 + r(2), 2, lit);
      x += w + 1;
    }
  }
  function birds(x: number, y: number, n: number) {
    for (let i = 0; i < n; i++) {
      let a = x + r(30),
        b = y + r(10);
      line(a - 2, b - 1, a, b, '#492e46');
      line(a, b, a + 2, b - 1, '#492e46');
    }
  }
  function palm(x: number, y: number, h: number, ink: string) {
    line(x, y, x + 4, y - h, ink, 2);
    for (let a of [-1, 1])
      for (let b of [-1, 2, 6]) {
        let X = x + 4,
          Y = y - h;
        for (let i = 0; i < 10; i++) box(X + i * a, Y + Math.pow(i - 5, 2) / 6 - b, i > 7 ? 1 : 2, 2, ink);
      }
  }
  function roof(x: number, y: number, w: number, col: string, light: string) {
    for (let j = 0; j < 7; j++) {
      box(x + j - 2, y - j, w + 4 - j * 2, 1, col);
      box(x + j - 2, y - j, w * 0.54 - j, 1, light);
      for (let k = 0; k < w - j * 2; k += 4) box(x + j + k, y - j, 1, 1, '#64193844');
    }
  }
  const ink = '#111937',
    ice = '#a9e9e9',
    cream = '#fff1bc';
  if (id === 0) {
    sky('#192552', '#3452a1', '#26b2c3', '#f5bc83');
    stars(48, '#acf8ff');
    glow(49, 17, 29, '#7beeff66');
    circle(49, 17, 8, '#dafff5');
    circle(52, 14, 7, '#325293');
    clouds('#71d8ed52', 22);
    city(55, 21, '#25588a', '#81e5e5');
    city(65, 23, '#193563', '#f7a58d');
    for (let x of [13, 167]) {
      box(x, 20, 2, 52, ink);
      box(x - 3, 24, 8, 2, ink);
      for (let t = 0; t < 3; t++) {
        for (let i = 0; i < 83; i++)
          box(x + (x > 100 ? -i : i), 23 + t * 4 + Math.sin((i / 83) * 3.14) * 10 + i * 0.1, 1, 1, '#11213e');
      }
    }
    box(64, 29, 76, 45, ink);
    box(69, 25, 65, 4, '#203d56');
    box(71, 23, 56, 2, ink);
    box(65, 29, 74, 2, '#75e4eb');
    box(114, 17, 13, 6, '#13304b');
    box(117, 16, 8, 1, ice);
    line(123, 17, 123, 6, ink);
    box(123, 5, 1, 2, '#ff8480');
    line(118, 17, 123, 10, ink);
    for (let y of [34, 51, 68]) {
      for (let x = 68; x < 136; x += 10) {
        let warm = r(4) === 0;
        box(x, y, 9, 13, warm ? '#ff9679' : '#21879f');
        box(x, y, 9, 6, warm ? '#ffda90' : '#6de6da');
        box(x, y + 6, 9, 1, '#1c5168');
        box(x + 3, y + 10, 5, 2, ink);
        box(x + 4, y + 8, 3, 2, '#214259');
        if (!r(2)) box(x + 1, y + 7, 1, 6, '#194257');
      }
      box(62, y + 13, 80, 2, '#102038');
      box(63, y + 15, 78, 1, '#407597');
    }
    box(84, 4, 30, 24, ink);
    box(85, 5, 28, 21, ice);
    box(86, 6, 26, 19, ink);
    for (let [x, v] of [
      [89, '01110100011000110001100011000101110'],
      [100, '00100011000010000100001000010001110'],
    ] as const)
      for (let i = 0; i < 35; i++)
        if (v[i] === '1') box(x + (i % 5) * 2, 9 + Math.floor(i / 5) * 2, 2, 2, x === 89 ? ice : '#98addf');
    glow(98, 17, 24, '#80ffff20');
    for (let i = 0; i < 48; i++) {
      let x = r(200);
      if (x < 69 || x > 138) circle(x, 67 + r(10), r(9) + 3, '#0f233e');
    }
  } else if (id === 1) {
    sky('#995599', '#ff8a78', '#ffcb86', '#ffe2a0');
    circle(141, 28, 13, '#fff2b0');
    clouds('#ffdea699', 1);
    birds(35, 12, 4);
    ridge(38, 4, '#ba6176');
    ridge(47, 4, '#884566');
    function hotel(x: number, y: number, w: number, face: string, shade: string, tiles: string, high: string) {
      box(x, y, w, 71, face);
      box(x + w * 0.66, y, w * 0.34 + 1, 71, shade);
      box(x, y, w, 2, '#762d49');
      for (let j = y + 5; j < 72; j += 11) {
        for (let a = x + 3; a < x + w - 3; a += 7) {
          box(a - 1, j - 1, 5, 7, shade);
          box(a, j, 3, 5, '#433150');
          box(a, j, 2, 3, r(3) ? '#793e4b' : cream);
          box(a - 1, j + 5, 5, 1, '#fff1c1');
          if (!r(2)) box(a - 1, j + 3, 5, 2, '#7e4952');
        }
        box(x, j + 7, w, 1, '#974d54');
      }
      roof(x, y, w, tiles, high);
    }
    for (let x = -5; x < 204; x += 19) hotel(x, 42 + r(11), 20, '#eb9265', '#bc5d5a', '#a64347', '#e76641');
    hotel(63, 31, 71, '#ffe4a1', '#e99564', '#ad3947', '#f35d39');
    hotel(86, 21, 27, '#fff0c1', '#ed986b', '#ac3946', '#f26339');
    box(99, 4, 1, 11, ink);
    box(100, 5, 10, 5, '#db3847');
    box(100, 5, 4, 5, '#23816e');
    box(103, 7, 2, 1, '#ffd86b');
    for (let x of [60, 131]) {
      box(x, 23, 6, 7, '#ec9862');
      box(x - 1, 22, 8, 2, '#973c40');
    }
    box(81, 35, 37, 11, '#6f3045');
    box(82, 36, 35, 9, '#285474');
    box(83, 37, 33, 7, '#336e87');
    let chars = ['101101111101101', '111101101101111', '111010010010010', '111100110100111', '100100100100111'];
    chars.forEach((s, j) => {
      for (let k = 0; k < 15; k++) if (+s[k]) box(86 + j * 6 + (k % 3) * 2, 38 + Math.floor(k / 3), 2, 1, cream);
    });
    for (let x of [3, 20, 148, 171, 189]) palm(x, 74, 17 + r(22), '#452749');
    for (let x of [-10, 26, 118, 163]) roof(x, 68 + r(7), 46, '#752d4b', '#b64340');
  } else if (id === 2) {
    sky('#0c2943', '#216473', '#60baa3', '#fff6a6');
    stars(45, '#9bffed');
    clouds('#82eeec36', 5);
    for (let j = 0; j < 200; j++) {
      let y = 42 - Math.pow((j - 100) / 25, 2);
      box(j, y, 1, 23, '#193144');
      box(j, y, 1, 1, ice);
      for (let k = 0; k < 12; k++) box(j, y + 2 + r(17), 1, 1, ['#badfe0', '#397692', '#e2c47c', '#20556a'][r(4)]);
    }
    for (let x of [25, 164]) {
      line(x + 6, 42, x + 6, 15, ink, 2);
      box(x - 2, 9, 19, 10, ink);
      for (let j = 0; j < 5; j++) for (let k = 0; k < 2; k++) box(x + j * 3, 11 + k * 3, 2, 2, '#fffde8');
      glow(x + 7, 14, 28, '#f0ffff90');
    }
    box(0, 55, 200, 17, '#24875c');
    for (let a = -120; a < 120; a += 40)
      for (let j = 0; j < 17; j++) box(100 + a * (1 + j / 35), 55 + j, 20 + j * 0.5, 1, '#39a769');
    line(0, 58, 200, 58, '#b3edbb');
    line(100, 56, 100, 72, cream);
    for (let i = 0; i < 60; i++) box(r(200), r(50), 1, 2, ['#fff9b2', '#8ef4ae', '#ffc541'][r(3)]);
    glow(99, 29, 40, '#ffde6e77');
    for (let s of [-1, 1]) {
      for (let [x, y, X, Y] of [
        [11, 18, 20, 18],
        [20, 18, 17, 29],
        [17, 29, 10, 34],
        [10, 34, 7, 33],
      ])
        line(99 + x * s, y, 99 + X * s, Y, '#e88d29', 3);
      line(99 + s * 11, 18, 99 + s * 20, 18, cream);
    }
    for (let j = 0; j < 31; j++) {
      let v = Math.max(3, 14 - Math.floor((j * j) / 55));
      box(100 - v, 12 + j, v * 2 + 1, 1, '#ab541e');
      box(101 - v, 12 + j, v * 1.6, 1, '#fba024');
      box(102 - v, 12 + j, v, 1, '#ffe472');
      box(103 - v, 12 + j, 2, 1, cream);
    }
    box(84, 11, 33, 3, '#ffd452');
    box(84, 11, 33, 1, cream);
    box(96, 42, 9, 8, '#f6a125');
    box(97, 42, 3, 7, '#fff599');
    box(92, 49, 17, 4, '#fbc046');
    box(88, 53, 25, 8, '#372139');
    box(86, 60, 29, 3, '#181f32');
    box(94, 55, 13, 4, '#feda68');
    for (let y = 0; y < 9; y++) {
      let d = [1, 1, 2, 5, 4, 3, 3, 4, 4][y];
      box(100 - d, 19 + y, d * 2, 1, '#a95920');
    }
    box(99, 26, 2, 2, '#ffcd53');
  } else if (id === 3) {
    sky('#301b5a', '#8046af', '#f180b0');
    stars(90, '#ffd2fa');
    ridge(35, 6, '#63318b');
    ridge(42, 5, '#482069');
    trees('#321954', 29);
    trees('#1e1849', 13);
    glow(101, 35, 44, '#ffd9fcbb');
    for (let i = 0; i < 44; i++) box(68 + r(65), r(45), 1, 1, '#ffd9e5');
    box(58, 62, 81, 10, '#171735');
    box(58, 61, 81, 2, '#a178cf');
    for (let j = 0; j < 2; j++) {
      let y = j ? 35 : 18;
      box(75, y, 51, j ? 26 : 15, '#201839');
      box(77, y + 2, 47, j ? 20 : 11, '#ab61ca');
      box(78, y + 3, 44, j ? 18 : 9, '#652e91');
      for (let x of [80, 114]) {
        box(x, y + 1, 7, j ? 23 : 14, '#482460');
        box(x, y + 1, 5, j ? 22 : 14, '#ffac58');
        box(x, y + 1, 2, j ? 22 : 14, '#ffe9a7');
      }
      box(76, y + 1, 48, 1, '#ffd391');
    }
    box(76, 32, 49, 4, '#ffabd7');
    box(77, 32, 47, 2, '#fffcd7');
    box(94, 33, 13, 14, '#1b142c');
    box(95, 34, 11, 11, '#ffc251');
    box(99, 37, 3, 5, '#692b53');
    glow(99, 32, 18, '#fffeb782');
  } else if (id === 9) {
    sky('#2b2350', '#c64779', '#fc965c', '#ffe19d');
    circle(78, 29, 15, '#ffecb6');
    clouds('#ffc68d77', 12);
    city(48, 15, '#933451', '#ffa16c');
    sea(47, '#673360', '#f98466', 79);
    for (let x of [40, 151]) {
      box(x - 2, 11, 5, 45, '#281d3b');
      box(x - 3, 13, 7, 3, '#562040');
      box(x - 5, 52, 11, 5, ink);
      box(x, 10, 1, 2, '#fffaae');
    }
    for (let j = 0; j < 200; j++) {
      let y = 12 + 20 * Math.sin(((j - 40) / 111) * Math.PI) ** 2;
      box(j, y, 1, 2, '#21152f');
      if (j % 5 === 0) box(j, y, 1, 39 - y, '#3c223f');
      if (j % 4 === 0) box(j, 37, 2, 1, '#ffeb9e');
    }
    box(0, 38, 200, 4, '#291934');
    birds(98, 7, 3);
    for (let j = 0; j < 86; j++) {
      let x = r(200);
      if (x < 50 || x > 138) circle(x, 59 + r(16) + 10 * Math.sin(x / 22), r(7) + 2, '#1b1630');
    }
  } else if (id === 11) {
    sky('#090f29', '#323a75', '#668ecc');
    stars(130, '#e1faff');
    circle(161, 16, 6, cream);
    glow(161, 16, 20, '#ffffba44');
    ridge(41, 5, '#313b67');
    ridge(47, 4, '#1e2c47');
    trees('#101d37', 16);
    for (let [a, b, x, y] of [
      [69, 39, 129, 39],
      [84, 39, 96, 23],
      [96, 23, 110, 23],
      [110, 23, 124, 39],
    ]) {
      line(a, b, x, y, '#85fff0', 2);
    }
    for (let [a, b] of [
      [68, 40],
      [85, 40],
      [97, 23],
      [110, 23],
      [129, 40],
    ]) {
      circle(a, b, 5, '#101d37');
      circle(a, b, 4, ice);
      circle(a, b, 2, '#204267');
      glow(a, b, 9, '#52dce255');
    }
  } else if (id === 7) {
    sky('#304d60', '#50b7a4', '#f8df99');
    clouds('#ecffdb72');
    ridge(36, 5, '#36878a');
    ridge(46, 4, '#256d6a');
    trees('#19495a', 9);
    box(0, 58, 200, 14, '#17384c');
    box(0, 58, 200, 2, '#70c7a6');
    for (let [x, h] of [
      [49, 3],
      [63, 6],
      [133, 4],
      [147, 2],
    ])
      for (let k = 0; k < h; k++) {
        box(x, 54 - k * 5, 13, 5, '#bb5a25');
        box(x, 54 - k * 5, 13, 3, '#ffd262');
        box(x + 2, 54 - k * 5, 2, 3, cream);
      }
    circle(101, 39, 20, '#8e3855');
    circle(99, 38, 19, '#ff8992');
    circle(109, 40, 16, '#fc7c80');
    box(86, 50, 8, 10, '#fb8583');
    box(111, 50, 7, 10, '#fb8583');
    box(117, 28, 5, 7, '#8e3855');
    box(121, 36, 9, 10, '#f49bab');
    box(126, 38, 2, 5, '#8e3855');
    box(115, 34, 2, 3, ink);
    box(96, 21, 11, 2, '#852745');
    circle(101, 10, 7, '#e99029');
    circle(101, 9, 6, '#ffdb68');
    box(100, 5, 2, 9, cream);
    line(82, 39, 77, 32, '#fc7c80', 2);
    line(77, 32, 74, 35, '#fc7c80', 2);
  } else if (id === 4 || id === 6) {
    const day = id === 4 || id === 6;
    if (day) sky('#3773b4', '#57cbd6', '#ffe8a6');
    else sky('#311e58', '#d35580', '#ffb96a');
    circle(136, 23, 12, cream);
    clouds('#ffecc276', 2);
    ridge(37, 6, day ? '#4b9298' : '#8f4267');
    ridge(45, 5, day ? '#256b7d' : '#52355f');
    sea(49, day ? '#2388a0' : '#754473', '#ffeaa475', 136);
    birds(39, 14, 5);
    if (id === 4) {
      for (let j = 0; j < 5; j++) box(74 + j * 2, 54 + j, 48 - j * 4, 1, ink);
      box(99, 8, 1, 47, ink);
      for (let j = 0; j < 40; j++) {
        box(97 - j * 0.53, 10 + j, j * 0.53 + 1, 1, cream);
        box(101, 15 + j * 0.9, j * 0.59, 1, '#eb7956');
      }
      box(100, 8, 9, 3, '#f25251');
    } else {
      for (let j = 0; j < 54; j++) {
        let w = 4 + j / 14;
        box(68 - w, 13 + j, 2 * w, 1, Math.floor(j / 9) % 2 ? '#f05f49' : cream);
        box(68 + w - 3, 13 + j, 4, 1, '#763f56');
      }
      box(60, 12, 17, 3, ink);
      box(62, 5, 13, 7, ink);
      box(65, 6, 7, 5, '#fff9b7');
      roof(62, 5, 13, '#8e3841', '#ff6534');
      glow(68, 9, 17, '#fffba57a');
      for (let i = 0; i < 68; i++) circle(r(100), 62 + r(20), r(9), ink);
    }
    for (let x of [3, 179, 191]) palm(x, 76, 24 + r(14), ink);
  } else if (id === 5) {
    sky('#212142', id === 5 ? '#42769c' : '#ac507b', '#f8b081');
    stars(43, cream);
    city(48, 26, '#342b52', '#e7ac88');
    box(0, 56, 200, 16, '#3b2537');
    box(0, 56, 200, 2, '#fa9973');
    for (let x of [21, 162]) {
      box(x, 0, 4, 57, ink);
      box(x - 15, 47, 26, 9, '#aa6549');
      for (let i = 0; i < 8; i++) circle(x - 12 + r(22), 41 - r(13), 4, '#26716b');
    }
    box(95, 42, 10, 13, ink);
    box(86, 54, 28, 3, ink);
    box(65, 8, 70, 41, ink);
    box(68, 11, 64, 34, '#192e42');
    if (id === 5) {
      for (let j = 0; j < 8; j++) {
        let x = 74 + r(11);
        box(x, 15 + j * 3, 8 + r(24), 1, [ice, '#fa9973', '#b7a7fe'][r(3)]);
      }
      line(111, 31, 119, 35, ice, 2);
      line(111, 39, 119, 35, ice, 2);
      box(120, 39, 8, 2, ice);
    } else {
      for (let j = 0; j < 10; j++) box(71 + j * 6, 39 - j * 2, 4, 3 + j * 2, '#6ee4ae');
      line(72, 34, 124, 14, '#ffd07e', 2);
    }
    box(74, 60, 47, 4, '#a68794');
    box(142, 46, 9, 11, cream);
    box(151, 48, 3, 6, cream);
    box(151, 49, 2, 4, '#754859');
  } else {
    sky('#3e3a79', '#d9869d', '#fed88c');
    stars(35, cream);
    circle(118, 22, 12, cream);
    ridge(32, 7, '#955381');
    ridge(39, 5, '#50396c');
    trees('#282b54', 22);
    if (id === 8) {
      box(78, 26, 44, 37, '#672e62');
      box(80, 28, 40, 32, '#f497b7');
      box(82, 30, 35, 28, '#ffd8cc');
      box(88, 18, 24, 9, '#d67870');
      box(90, 8, 20, 12, '#ffc678');
      box(91, 9, 9, 10, cream);
      circle(100, 44, 9, '#ad4e70');
      circle(100, 44, 6, '#ffd090');
    } else {
      for (let j = 0; j < 2; j++) {
        let x = 62 + j * 39;
        box(x, 15, 39, 46, '#753840');
        box(x + 1, 13, 36, 44, cream);
        for (let k = 0; k < 9; k++) box(x + 5, 19 + 4 * k, 14 + r(14), 1, '#b06a5c');
      }
      box(103, 12, 4, 50, '#df5740');
    }
  }
  let url = c.toDataURL();
  artworks.set(id, url);
  return url;
}
