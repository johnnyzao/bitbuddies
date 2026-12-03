import * as T from './vendor/three.module.js';
import { addMesh } from './models.mjs';

const roomWidth = 16.6;
const back = -4.60;
const front = 13.0;
const depth = front - back;
const centreZ = (front + back) / 2;
const height = 7.18;
const crest = new URL('../../assets/brand/crista/crista-fixa.svg#noite', import.meta.url);

function randomSequence(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function painted(width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'), width, height);
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function wash(ctx, x, y, width, height, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(width, height);
  const ink = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  ink.addColorStop(0, color);
  ink.addColorStop(1, 'transparent');
  ctx.fillStyle = ink;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();
}

function woodMap() {
  return painted(512, 128, (ctx, w, h) => {
    const rand = randomSequence(3811);
    ctx.fillStyle = '#dcc7af';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 320; i++) {
      const y = rand() * h;
      const x = rand() * w - 160;
      const len = 40 + rand() * 260;
      const bend = 1 + Math.sin(y * .18) * 2;
      ctx.lineWidth = .28 + rand() * .95;
      ctx.strokeStyle = rand() < .46 ? '#f8e7ca70' : '#916e511f';
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.bezierCurveTo(x + len * .5, y + bend * 2, x + len * .68, y - bend, x + len, y);
      ctx.stroke();
    }
  });
}

function oakFloor() {
  return painted(1536, 1536, (ctx, w, h) => {
    const rand = randomSequence(782331);
    ctx.fillStyle = '#856247';
    ctx.fillRect(0, 0, w, h);
    const courses = 54;
    const rowHeight = h / courses;
    for (let row = 0; row < courses; row++) {
      const top = row * rowHeight;
      for (let left = -rand() * 260; left < w;) {
        const len = 174 + rand() * 190;
        const tone = Math.round(3 + rand() * 10);
        ctx.fillStyle = `rgb(${159 + tone},${119 + tone},${84 + tone})`;
        ctx.fillRect(left + .9, top + .9, len - .9, rowHeight - .9);
        for (let i = 0; i < 25; i++) {
          const y = top + 1.4 + rand() * (rowHeight - 3);
          const start = left + rand() * len * .48;
          const end = left + len * (.52 + rand() * .47);
          const drift = Math.sin(i * .38 + left) * 1.5;
          ctx.strokeStyle = i % 3 ? '#5f42280e' : '#fff1ca22';
          ctx.lineWidth = .4 + rand() * .74;
          ctx.beginPath();
          ctx.moveTo(start, y);
          ctx.bezierCurveTo(start + 32, y + drift * 1.6, end - 37, y - drift, end, y);
          ctx.stroke();
        }
        left += len;
      }
    }
    // Light from the voids attached to the boards. The shaft and light follow the same projection of the room.
    ctx.save();
    ctx.filter = 'blur(13px)';
    ctx.fillStyle = '#ffdda72b';
    for (const side of [-1, 1]) {
      for (let n = 0; n < 5; n++) {
        const start = 105 + n * 241;
        const edge = side < 0 ? -18 : w + 18;
        const reach = side < 0 ? 325 : -218;
        ctx.beginPath();
        ctx.moveTo(edge, start);
        ctx.lineTo(edge + reach, start + 122);
        ctx.lineTo(edge + reach, start + 235);
        ctx.lineTo(edge, start + 142);
        ctx.fill();
      }
    }
    ctx.restore();
    wash(ctx, w * .05, h * .53, w * .64, h * .62, '#ffe7be22');
    const cove = ctx.createLinearGradient(0, 0, 0, h * .12);
    cove.addColorStop(0, '#48322359');
    cove.addColorStop(.34, '#563c2520');
    cove.addColorStop(1, 'transparent');
    ctx.fillStyle = cove;
    ctx.fillRect(0, 0, w, h * .12);
    for (const [x, z, width, length, opacity] of [
      [0, -3.90, 2.75, .79, .39], [-3.04, -3.91, .78, .63, .33],
      [3.20, -3.86, .78, .62, .32], [6.12, -1.91, 1.44, 1.18, .31],
      [-6.46, -2.65, 1.55, .84, .30],
    ]) {
      wash(ctx, (x / roomWidth + .5) * w, (z - back) / depth * h,
        width / roomWidth * w, length / depth * h, `rgba(49,31,22,${opacity})`);
    }
  });
}

function plasterMap() {
  return painted(768, 384, (ctx, w, h) => {
    const rand = randomSequence(419);
    const shade = ctx.createLinearGradient(0, 0, 0, h);
    shade.addColorStop(0, '#b79c82');
    shade.addColorStop(.12, '#d6bda4');
    shade.addColorStop(.52, '#dfc7af');
    shade.addColorStop(.87, '#d8bea7');
    shade.addColorStop(1, '#b59a82');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 780; i++) {
      const radius = 2 + rand() * 20;
      wash(ctx, rand() * w, rand() * h, radius * 1.5, radius, i % 3 ? '#8163470b' : '#fff4d90e');
    }
    for (let i = 0; i < 13500; i++) {
      ctx.fillStyle = i % 2 ? '#705e440b' : '#fff3da14';
      ctx.fillRect(rand() * w, rand() * h, 1.2, .85);
    }
  });
}

function gardenMap() {
  return painted(1024, 384, (ctx, w, h) => {
    const rand = randomSequence(19231);
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#acc7ca');
    sky.addColorStop(.65, '#f2edce');
    sky.addColorStop(1, '#afae82');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 52; i++) {
      const x = rand() * (w + 110) - 55;
      const top = 32 + rand() * 250;
      const size = 10 + rand() * 36;
      ctx.lineWidth = 1 + size * .055;
      ctx.strokeStyle = '#858264';
      ctx.beginPath();
      ctx.moveTo(x - 5, h);
      ctx.quadraticCurveTo(x + 1, top + 40, x, top);
      ctx.stroke();
      for (let j = 0; j < 72; j++) {
        const angle = rand() * Math.PI * 2;
        const d = Math.sqrt(rand());
        const y = Math.sin(angle) * d * size;
        const lightness = 46 - y / size * 10 + rand() * 13;
        ctx.fillStyle = `hsla(${67 + rand() * 14},23%,${lightness}%,.78)`;
        ctx.beginPath();
        ctx.ellipse(x + Math.cos(angle) * d * size, top + y, 2 + rand() * 7, 3 + rand() * 6, .3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  });
}

// Repeated parts share geometry and a finishing drawing call.
function joinery(group) {
  const cube = new T.BoxGeometry(1, 1, 1);
  const cylinder = new T.CylinderGeometry(1, 1, 1, 28);
  const batches = new Map();
  const transform = new T.Object3D();
  function piece(shape, material, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) {
    if (!batches.has(shape)) batches.set(shape, new Map());
    const surfaces = batches.get(shape);
    if (!surfaces.has(material)) surfaces.set(material, []);
    transform.position.set(x, y, z);
    transform.scale.set(sx, sy, sz);
    transform.rotation.set(rx, ry, rz, 'YXZ');
    transform.updateMatrix();
    surfaces.get(material).push(transform.matrix.clone());
  }
  function finish() {
    for (const [shape, surfaces] of batches) {
      for (const [material, matrices] of surfaces) {
        const mesh = new T.InstancedMesh(shape, material, matrices.length);
        matrices.forEach((matrix, index) => mesh.setMatrixAt(index, matrix));
        mesh.computeBoundingSphere();
        group.add(mesh);
      }
    }
  }
  return { piece, block: (...args) => piece(cube, ...args), round: (...args) => piece(cylinder, ...args), finish };
}

function leafShape() {
  const positions = [], colors = [], indices = [];
  for (let i = 0; i <= 9; i++) {
    const u = i / 9;
    const half = .145 * Math.pow(Math.sin(Math.PI * u), .78) + .001;
    for (let side = -1; side <= 1; side++) {
      positions.push(side * half, .80 * Math.sin(u * 2.05) - Math.abs(side) * half * .30, u * u * .88);
      const shade = (side === 0 ? 1 : side === -1 ? .74 : .86) * (.75 + .25 * u);
      colors.push(shade, shade, shade);
    }
    if (i) {
      const a = (i - 1) * 3;
      indices.push(a, a + 3, a + 1, a + 1, a + 3, a + 4, a + 1, a + 4, a + 2, a + 2, a + 4, a + 5);
    }
  }
  const shape = new T.BufferGeometry();
  shape.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  shape.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  shape.setIndex(indices);
  shape.computeVertexNormals();
  return shape;
}

export function makeStudioRoom(scene, crestImage) {
  const room = new T.Group();
  room.name = 'BitBuddies Studio';
  scene.add(room);
  const { block, round, piece, finish } = joinery(room);
  const matte = (color, map = null) => new T.MeshStandardMaterial({ color, map, roughness: .94 });
  const grain = woodMap();
  const plaster = matte(0xe1c9b6, plasterMap());
  const timber = matte(0xa17d5d, grain);
  const darkOak = matte(0x72543f, grain);
  const cabinetOak = matte(0xbd9569, grain);
  const paleOak = matte(0xd9b486, grain);
  const bronze = new T.MeshStandardMaterial({ color: 0x514536, roughness: .56, metalness: .37 });
  const brass = new T.MeshStandardMaterial({ color: 0xaf9160, roughness: .48, metalness: .48 });
  const limestone = matte(0xbdb0a0);
  const linen = matte(0xd4c2a5);
  const basalt = matte(0x383b35);
  const floor = addMesh(room, new T.PlaneGeometry(roomWidth, depth), matte(0xe6d1b9, oakFloor()), 0, 0, centreZ);
  floor.rotation.x = -Math.PI / 2;
  block(plaster, 0, height / 2, back - .10, roomWidth, height, .2);
  block(plaster, 0, height / 2, front + .10, roomWidth, height, .2);
  block(timber, 0, height + .10, centreZ, roomWidth, .20, depth);
  // Fine basses in the stucco let the sign and title area breathe.
  const reveal = matte(0xbca591);
  for (const x of [-6.2, -3.65, -1.83, 1.83, 3.65, 6.2]) {
    block(reveal, x, 3.55, back + .007, .016, 6.77, .012);
  }
  for (const z of [back + .05, front - .05]) {
    block(darkOak, 0, .095, z, roomWidth, .19, .085);
    block(timber, 0, 6.72, z, roomWidth, .28, .25);
  }
  for (const z of [-3.72, .68, 5.08, 9.48, 12.77]) {
    block(darkOak, 0, 7.005, z, roomWidth, .35, .26);
  }
  for (const x of [-6.95, -3.96, 3.96, 6.95]) {
    block(timber, x, 6.98, centreZ, .25, .37, depth);
  }
  const view = new T.MeshBasicMaterial({ map: gardenMap(), toneMapped: false });
  const lowWall = .77;
  const glassTop = 5.63;
  for (const side of [-1, 1]) {
    const x = side * roomWidth / 2;
    const outside = addMesh(room, new T.PlaneGeometry(depth + 2, 6.4), view, x + side * .52, 3.05, centreZ);
    outside.rotation.y = -side * Math.PI / 2;
    block(plaster, x, lowWall / 2, centreZ, .20, lowWall, depth);
    block(plaster, x, (height + glassTop) / 2, centreZ, .20, height - glassTop, depth);
    block(paleOak, x - side * .055, lowWall, centreZ, .33, .10, depth);
    block(darkOak, x, glassTop, centreZ, .24, .15, depth);
    for (const y of [2.42, 4.81]) block(bronze, x, y, centreZ, .095, .055, depth);
    for (let i = 0; i <= 8; i++) {
      const z = back + depth * i / 8;
      block(i % 2 ? bronze : timber, x, (lowWall + glassTop) / 2, z, .17, glassTop - lowWall, i % 2 ? .055 : .16);
    }
  }

  // Partitions on wallboards separate the cabinets from the entrance corridor.
  const glass = new T.MeshStandardMaterial({ color: 0xb8d4c8, transparent: true, opacity: .085, roughness: .27, depthWrite: false });
  for (const side of [-1, 1]) {
    const x = side * 4.33;
    const length = 2.34;
    const mid = back + length / 2;
    block(plaster, x, .56, mid, .21, 1.12, length);
    block(darkOak, x, .085, mid, .245, .17, length);
    block(cabinetOak, x, 1.145, mid, .31, .08, length + .10);
    block(glass, x, 3.16, mid, .018, 3.95, length);
    for (const z of [back + .11, mid + .16, back + length - .04]) {
      block(bronze, x, 3.89, z, .084, 5.43, .095);
    }
    for (const y of [3.93, 5.17, 6.58]) block(bronze, x, y, mid, .086, .075, length);
    block(timber, x, 6.73, mid, .27, .29, length + .2);
  }

  const foliage = leafShape();
  const leaves = [0x648047, 0x4e673e, 0x849151, 0x718449].map(color =>
    new T.MeshStandardMaterial({ color, roughness: .86, side: T.DoubleSide, vertexColors: true }));
  const pot = new T.CylinderGeometry(1, .78, 1, 32);
  const soil = matte(0x544637);
  const stalk = matte(0x6c6944);
  function plant(x, base, z, size, seed, tall = false) {
    const rand = randomSequence(seed);
    const py = .49 * size;
    piece(pot, limestone, x, base + py / 2, z, .27 * size, py, .27 * size);
    round(soil, x, base + py, z, .244 * size, .014, .244 * size);
    const rise = tall ? .62 * size : .055 * size;
    round(stalk, x, base + py + rise / 2, z, .032 * size, rise + .02, .032 * size);
    for (let i = 0; i < (tall ? 30 : 18); i++) {
      const angle = i * 2.39996 + rand() * .32;
      const relative = rand();
      const length = size * (tall ? .36 + relative * .28 : .37 + relative * .32);
      const spread = tall ? .15 * relative * size : .03 * size;
      piece(foliage, leaves[i % leaves.length], x + Math.sin(angle) * spread,
        base + py + rise * (.62 + rand() * .4), z + Math.cos(angle) * spread,
        length * (tall ? 1.34 : 1), length, length, -.30 + relative * .84, angle, 0);
    }
  }

  function cupboard(x, z, width, facing = 1) {
    block(darkOak, x, .135, z, width - .18, .24, .55);
    block(darkOak, x, .57, z, width, .76, .65);
    const count = 4;
    for (let i = 0; i < count; i++) {
      const at = x + width * ((i + .5) / count - .5);
      const face = z + facing * .34;
      if (i === 0 || i === count - 1) {
        for (const y of [.39, .75]) {
          block(cabinetOak, at, y, face, width / count - .024, .342, .052);
          block(brass, at, y + .04, face + facing * .047, .19, .027, .04);
        }
      } else {
        block(cabinetOak, at, .57, face, width / count - .024, .70, .052);
        block(brass, at + (i === 1 ? .36 : -.36) * width / count, .65, face + facing * .043, .024, .14, .036);
      }
    }
    block(paleOak, x, .984, z, width + .10, .073, .79);
  }
  cupboard(0, -4.05, 3.96);
  plant(-2.81, 0, -3.96, 1.20, 525, true);
  plant(2.98, 0, -3.91, 1.33, 812, true);
  plant(.98, 1.02, -3.98, .66, 493);
  const paper = matte(0xe3d9bc);
  block(paper, -1.07, 1.135, -4.04, .52, .23, .38);
  block(linen, -1.07, 1.254, -4.04, .54, .035, .40);
  block(bronze, -1.07, 1.15, -3.841, .14, .025, .012);
  const lampShade = new T.MeshStandardMaterial({ color: 0xe3cf9b, emissive: 0xffcf85, emissiveIntensity: .28, roughness: .95 });
  const taperedShade = new T.CylinderGeometry(.20, .27, .36, 32);
  for (const x of [-3.64, 3.66]) {
    round(bronze, x, .045, -4.00, .23, .09, .23);
    round(bronze, x, 1.06, -4.00, .026, 2.04, .026);
    piece(taperedShade, lampShade, x, 2.22, -4.00, 1, 1, 1);
  }

  const bookMaterials = [matte(0x687977), matte(0x9c6d50), paper, matte(0x9d956f), darkOak];
  function shelf(x, width, seed) {
    const rand = randomSequence(seed);
    const z = back + .29;
    block(darkOak, x, 1.62, z - .16, width, 3.18, .07);
    for (const px of [x - width / 2, x, x + width / 2]) block(timber, px, 1.65, z, .072, 3.27, .48);
    for (const y of [.16, .80, 1.53, 2.28, 3.27]) block(cabinetOak, x, y, z, width + .08, .08, .49);
    for (const y of [.86, 1.59, 2.34]) {
      for (const cell of [-1, 1]) {
        const start = x + cell * width / 4 - width / 4 + .12;
        if (rand() > .53) {
          for (let n = 0; n < 2; n++) {
            const px = start + .26 + n * .48;
            block(linen, px, y + .15, z + .026, .42, .30, .36);
            block(bronze, px, y + .19, z + .21, .10, .031, .016);
          }
        } else {
          for (let n = 0; n < 6; n++) {
            const h = .29 + rand() * .20;
            const px = start + n * .136;
            block(bookMaterials[Math.floor(rand() * bookMaterials.length)], px, y + h / 2, z + .047, .102, h, .30);
            block(paper, px, y + .09, z + .203, .069, .018, .01);
          }
        }
      }
    }
    plant(x + width / 2 - .41, 3.32, z, .61, seed + 9);
  }
  shelf(-6.18, 2.62, 415);
  shelf(6.19, 2.84, 192);
  const meetingX = 6.23, meetingZ = -2.03;
  const rug = matte(0x9f7158);
  block(rug, meetingX, .011, meetingZ, 3.07, .020, 2.7);
  round(cabinetOak, meetingX, .49, meetingZ, .28, .93, .28);
  round(darkOak, meetingX, .062, meetingZ, .56, .11, .56);
  round(paleOak, meetingX, 1.01, meetingZ, .95, .10, .79);
  const upholstered = new T.CylinderGeometry(.35, .32, .14, 30);
  const curvedBack = new T.CylinderGeometry(.34, .30, .45, 18, 1, true, -.64 * Math.PI, 1.28 * Math.PI);
  linen.side = T.DoubleSide;
  function chair(x, z, angle) {
    const local = (dx, dz) => [x + dx * Math.cos(angle) + dz * Math.sin(angle), z - dx * Math.sin(angle) + dz * Math.cos(angle)];
    for (const dx of [-.19, .19]) for (const dz of [-.18, .18]) {
      const [px, pz] = local(dx, dz);
      round(darkOak, px, .245, pz, .026, .49, .026, -dz * .34, angle, dx * .34);
    }
    piece(upholstered, linen, x, .52, z, 1, 1, 1);
    const [px, pz] = local(0, .095);
    piece(curvedBack, linen, px, .78, pz, 1, 1, 1, .12, angle, 0);
  }
  chair(meetingX - .65, meetingZ + .71, -.70);
  chair(meetingX + .74, meetingZ + .36, 1.13);
  chair(meetingX + .12, meetingZ - .80, 3.02);
  plant(meetingX, 1.064, meetingZ, .43, 641);

  block(paleOak, -6.30, .98, -2.46, 2.18, .105, .81);
  for (const x of [-7.19, -5.41]) block(timber, x, .47, -2.48, .12, .94, .62);
  chair(-6.53, -1.91, -.38);
  block(bronze, -6.38, 1.17, -2.55, .07, .29, .08);
  block(basalt, -6.38, 1.53, -2.58, .79, .47, .05);
  block(limestone, -6.38, 1.53, -2.61, .77, .45, .044);
  plant(-7.37, 0, -.40, 1.52, 49);
  plant(7.34, 0, -.33, 1.71, 162);

  // The entrance, on the opposite side, completes the room when the camera turns.
  block(darkOak, 0, 1.69, front - .05, 2.76, 3.38, .10);
  for (const x of [-.66, .66]) {
    block(cabinetOak, x, 1.60, front - .125, 1.27, 3.14, .08);
    block(basalt, x, 2.20, front - .176, .77, 1.32, .025);
    block(brass, x * .30, 1.17, front - .186, .036, .35, .045);
  }
  for (const x of [-6.20, 6.20]) {
    cupboard(x, front - .54, 2.27, -1);
    plant(x + .38, 1.025, front - .49, .83, x < 0 ? 65 : 139);
  }

  const plaqueX = -3.77, plaqueY = 3.13, plaqueZ = back + .23;
  block(brass, plaqueX, plaqueY, plaqueZ, 1.79, .68, .105);
  block(basalt, plaqueX, plaqueY, plaqueZ + .060, 1.735, .625, .035);
  const decoded = crestImage?.complete && crestImage.naturalWidth;
  let logo;
  if (decoded) {
    const board = document.createElement('canvas');
    board.width = 520;
    board.height = Math.round(board.width * crestImage.naturalHeight / crestImage.naturalWidth);
    board.getContext('2d').drawImage(crestImage, 0, 0, board.width, board.height);
    logo = new T.CanvasTexture(board);
  } else {
    logo = new T.TextureLoader().load(crest.href);
  }
  logo.colorSpace = T.SRGBColorSpace;
  logo.magFilter = T.NearestFilter;
  const mark = new T.MeshBasicMaterial({ map: logo, transparent: true, depthWrite: false, toneMapped: false });
  addMesh(room, new T.PlaneGeometry(1.37, 1.37 * 32 / 104), mark, plaqueX, plaqueY, plaqueZ + .082);
  finish();
  return room;
}
