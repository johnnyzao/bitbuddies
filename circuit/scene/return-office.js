// Native pixel art for the office return link. The photo is a drawing reference only.
export const RETURN_WIDTH = 64;
export const RETURN_HEIGHT = 36;
export const FOOT_Y = 31;
export const STEP_MS = 105;
export const RETURN_POSES = [
  { x: 46, bob: 0, legs: 'rest' },
  { x: 44, bob: 0, legs: 'contact' },
  { x: 42, bob: -1, legs: 'pass' },
  { x: 40, bob: 0, legs: 'opposite' },
  { x: 38, bob: -1, legs: 'push' },
  { x: 36, bob: 0, legs: 'rest' },
];

const characterPalette = {
  X: '#10191d', D: '#212c2f', G: '#3e4a46', H: '#56635c',
  P: '#ffdaae', S: '#d99470', C: '#f4e3cd',
  W: '#f3f5e8', L: '#b8c2b5', Q: '#6f847e',
};

// 3/4 left. The frames share the bald silhouette, glasses, beard and jacket.
const jacket = [
  '.....XXXX......',
  '...XXPPPSXX....',
  '..XPPPPPPSX....',
  '..XPPPPPPSX....',
  '..XXXXXXXXSD...',
  '.XXCXDXCXSS....',
  '..XXXXXXXSX....',
  '..XSPPPSXX.....',
  '...XXXXXXX.....',
  '...XXDXSSXXX...',
  '..XXDDXXCHDXX..',
  '..XGHXWXXGGDX..',
  '.XDGXXWWXHGDX..',
  '.XDGLXWWXLLGX..',
  '.XGLLXWWXLLGX..',
  '.XDGGXWWXGGDX..',
  '..XXXWLCXGDDX..',
  '...XDWLCXDDX...',
  '...XXXXXDDXX...',
];

// Native lower-body poses. The upper seam stays behind the jacket.
const feet = {
  rest: [
    '...XDGDDDGXX...',
    '...XGGXDDGX....',
    '...XLGXDDDX....',
    '...XDGXGDDX....',
    '...XDGXXDDX....',
    '...XDDXXDDX....',
    '..XXDDXXDDX....',
    '..XWLDXXWLX....',
    '.XXWLXXXWLXX...',
    '.XWWXX.XWWWX...',
    '.XXXX..XXXXX...',
  ],
  contact: [
    '...XDGDDDGXX...',
    '...XGGXDDDGX...',
    '..XLGXXDDDGX...',
    '..XDGX.XDDDX...',
    '.XDDX...XDDDX..',
    '.XDDX...XDDDX..',
    '.XDDX...XDDDX..',
    '.XWLX...XWLDX..',
    'XXWLX...XWWLX..',
    'XWWLX...XXWWWX.',
    'XXXXX....XXXXX.',
  ],
  pass: [
    '...XDGDDDGXX...',
    '...XGGXDDGX....',
    '...XLGXDDGX....',
    '...XDGXXDDX....',
    '...XDDXXDDDX...',
    '...XDDXXWLDX...',
    '...XDDXXXWWX...',
    '...XWLX.XXXX...',
    '..XXWLX........',
    '..XWWWX........',
    '..XXXXX........',
  ],
  opposite: [
    '...XDGDDDGXX...',
    '...XDDXGGDGX...',
    '..XDDDXXLGGX...',
    '..XDDX.XDGGX...',
    '.XDDX...XLGDX..',
    '.XDDX...XDGDX..',
    '.XDDX...XGDDX..',
    '.XQLX...XWLDX..',
    'XXWLX...XWWLX..',
    'XWWLX...XXWWWX.',
    'XXXXX....XXXXX.',
  ],
  push: [
    '...XDGDDDGXX...',
    '...XGGXDDGX....',
    '...XLGXDDGX....',
    '...XDGXXDDX....',
    '...XDDXXDDX....',
    '..XXWLXXDDX....',
    '.XXWLLXXDDX....',
    '.XWWXXXWLDX....',
    '.XXXX.XXWLX....',
    '......XWWWX....',
    '......XXXXX....',
  ],
};

const themes = {
  day: {
    wall: '#dce8ed', steel: '#4b6071', recess: '#2b414d', lintel: '#8fa7b4',
    plaque: '#d4e5e9', curb: '#8ba5a8', stone: '#b8c8c9', grout: '#92a8ac',
    shadow: '#617b83', signal: '#57929c', active: '#a9e9e9',
  },
  night: {
    wall: '#25333d', steel: '#17242b', recess: '#131d22', lintel: '#687e9a',
    plaque: '#c4dbe3', curb: '#69878b', stone: '#4a626b', grout: '#334954',
    shadow: '#283e49', signal: '#6bb5bd', active: '#a9e9e9',
  },
};

export function drawReturnOffice(ctx, seal, frame = 0, night = false) {
  const pose = RETURN_POSES[frame];
  const arrived = frame === RETURN_POSES.length - 1;
  const p = themes[night ? 'night' : 'day'];
  const rect = (x, y, w, h, color) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  };
  const pixels = (rows, left, top) => {
    rows.forEach((row, y) => [...row].forEach((value, x) => {
      if (value !== '.') rect(left + x, top + y, 1, 1, characterPalette[value]);
    }));
  };

  ctx.imageSmoothingEnabled = false;
  rect(0, 0, RETURN_WIDTH, RETURN_HEIGHT, p.wall);
  rect(0, 30, RETURN_WIDTH, 6, p.stone);
  rect(0, 30, RETURN_WIDTH, 1, p.curb);
  rect(0, 35, RETURN_WIDTH, 1, p.grout);
  for (const x of [3, 26, 49]) rect(x, 32, 1, 3, p.grout);
  for (const x of [26, 29]) rect(x, 33, 2, 1, arrived ? p.active : p.signal);

  // The actual 01 mark labels the office entrance. It is not a waypoint on the street.
  rect(3, 7, 21, 24, p.shadow);
  rect(4, 5, 20, 25, p.recess);
  rect(5, 7, 18, 19, p.steel);
  rect(6, 8, 16, 16, p.plaque);
  rect(4, 5, 20, 1, arrived ? p.active : p.lintel);
  rect(7, 26, 6, 1, arrived ? p.active : p.signal);
  rect(3, 30, 22, 1, p.lintel);
  if (seal) ctx.drawImage(seal, 6, 8);

  const left = pose.x - 7;
  rect(pose.x - 5, FOOT_Y + 1, 11, 1, p.shadow);
  pixels(feet[pose.legs], left, FOOT_Y - 10);
  pixels(jacket, left, 3 + pose.bob);
  if (pose.legs === 'contact' || pose.legs === 'pass') {
    rect(left + 1, 17 + pose.bob, 2, 2, characterPalette.G);
    rect(left + 1, 19 + pose.bob, 2, 1, characterPalette.S);
  } else {
    rect(left + 11, 19 + pose.bob, 2, 2, characterPalette.X);
    rect(left + 11, 20 + pose.bob, 1, 1, characterPalette.S);
  }
}

function mountOfficeReturn(link) {
  const canvas = link.querySelector('canvas');
  const ctx = canvas?.getContext('2d');
  if (!ctx) return;
  const root = document.documentElement;
  const seal = new Image(16, 16);
  let frame = 0, raf = 0, pointer = false, focus = false;
  const paint = () => drawReturnOffice(ctx, seal.complete && seal.naturalWidth ? seal : null, frame, root.dataset.theme === 'noite');
  const setFrame = next => { frame = next; paint(); };
  const sync = () => {
    cancelAnimationFrame(raf);
    if (!pointer && !focus) return setFrame(0);
    if (frame !== 0) return;
    const start = performance.now();
    const tick = now => {
      const next = Math.min(RETURN_POSES.length - 1, 1 + Math.max(0, Math.floor((now - start) / STEP_MS)));
      if (next !== frame) setFrame(next);
      if (frame < RETURN_POSES.length - 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  };

  link.addEventListener('pointerenter', event => {
    if (event.pointerType === 'touch' || pointer) return;
    const alreadyActive = focus;
    pointer = true;
    if (!alreadyActive) sync();
  });
  link.addEventListener('pointerleave', () => { pointer = false; if (!focus) sync(); });
  link.addEventListener('focus', () => {
    focus = link.matches(':focus-visible');
    if (focus && !pointer) sync();
  });
  link.addEventListener('blur', () => { focus = false; if (!pointer) sync(); });
  new MutationObserver(paint).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  seal.addEventListener('load', paint, { once: true });
  seal.src = new URL('./assets/return-office-01.png', import.meta.url).href;
  paint();
}

if (typeof document !== 'undefined') {
  document.querySelectorAll('.account-office-link').forEach(mountOfficeReturn);
}
