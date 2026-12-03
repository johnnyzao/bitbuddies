import * as T from './vendor/three.module.js';

// The points belong to a grid of 1000 units on each approved PNG.
const art = new URL('../../assets/agents/concept/elenco-3d/', import.meta.url);
const frameSize = 704;
const grid = frameSize / 1000;

const cast = {
  latina: {
    file: 'latina-recorte.png', top: 62, ground: 940, height: 2.76, scale: [.8, 1.13, .87], hip: [499, 529],
    head: { pivot: [499, 222], outline: [[374, 37], [636, 37], [636, 220], [374, 220]] },
    arms: [
      { pivot: [334, 297], elbow: [305, 426], wrist: [297, 553], tip: [306, 572], joints: [[22, .12], [17, -.15]], outline: [[310, 313], [319, 320], [332, 324], [343, 323], [351, 318], [350, 328], [345, 346], [341, 357], [340, 406], [342, 472], [364, 640], [250, 640], [249, 445]] },
      { pivot: [599, 316], elbow: [635, 440], wrist: [670, 552], tip: [669, 573], joints: [[22, -.24], [17, -.18]], outline: [[568, 344], [579, 337], [594, 337], [609, 331], [617, 325], [650, 349], [705, 474], [735, 640], [627, 640], [635, 574], [640, 549], [633, 522], [614, 486], [607, 471], [581, 410]] },
    ],
    legs: [
      { pivot: [433, 544], knee: [412, 686], ankle: [377, 857], tip: [365, 928], joints: [[22, .16], [18, .13]], outline: [[390, 525], [407, 527], [427, 535], [448, 542], [458, 549], [459, 661], [416, 870], [425, 980], [295, 980], [313, 862], [359, 658]] },
      { pivot: [548, 555], knee: [545, 686], ankle: [535, 855], tip: [554, 928], joints: [[22, .08], [18, .08]], outline: [[504, 570], [523, 570], [547, 564], [569, 555], [577, 551], [580, 608], [581, 780], [593, 858], [635, 887], [642, 978], [487, 979], [481, 877], [493, 710]] },
    ],
  },
  lume: {
    file: 'lume.png', top: 163, ground: 886, height: 1.66, scale: [1.06, .72, 1], hip: [492, 722],
    arms: [
      { pivot: [232, 459], elbow: [221, 512], wrist: [198, 645], tip: [204, 676], joints: [[24, .26], [38, .02]], outline: [[182, 455], [199, 465], [218, 470], [242, 474], [260, 473], [278, 469], [274, 500], [265, 520], [266, 543], [280, 573], [289, 620], [280, 769], [102, 768], [100, 514]] },
      { pivot: [758, 459], elbow: [772, 514], wrist: [789, 644], tip: [788, 678], joints: [[24, -.26], [38, -.02]], outline: [[716, 457], [734, 463], [755, 466], [773, 465], [794, 456], [844, 464], [887, 527], [889, 766], [709, 770], [704, 607], [713, 568], [721, 538], [719, 510]] },
    ],
    legs: [
      { pivot: [374, 754], knee: [374, 778], ankle: [372, 799], tip: [363, 878], socketSample: [334, 777, 79], joints: [[13, .02], [25, .06]], outline: [[314, 758], [331, 763], [350, 766], [382, 769], [412, 768], [430, 763], [457, 882], [445, 917], [264, 917], [271, 809]] },
      { pivot: [596, 754], knee: [596, 778], ankle: [603, 799], tip: [596, 878], socketSample: [547, 777, 92], joints: [[13, -.02], [25, -.06]], outline: [[535, 762], [546, 767], [566, 769], [597, 769], [623, 766], [643, 762], [658, 758], [709, 817], [719, 919], [490, 919], [486, 845], [501, 809]] },
    ],
  },
};

export async function loadRenders(names = Object.keys(cast)) {
  return Object.fromEntries(await Promise.all(names.map(async name => {
    const image = new Image();
    image.src = new URL(cast[name].file, art).href;
    await image.decode();
    return [name, image];
  })));
}

function newCanvas(width = frameSize, height = frameSize) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function shapeOf(points) {
  const path = new Path2D();
  path.moveTo(points[0][0], points[0][1]);
  for (const [x, y] of points.slice(1)) path.lineTo(x, y);
  path.closePath();
  return path;
}

// The two pieces share the pixels of the kneecap. The intersection is circular for
// continue covered when one of the shafts rotates out of the original axis.
function seam(point, [radius, slope], below) {
  const [x, y] = point;
  const left = y - (x + 100) * slope;
  const right = y + (1100 - x) * slope;
  const path = below
    ? shapeOf([[-100, left], [1100, right], [1100, 1100], [-100, 1100]])
    : shapeOf([[-100, -100], [1100, -100], [1100, right], [-100, left]]);
  path.moveTo(x + radius, y);
  path.arc(x, y, radius, 0, Math.PI * 2);
  return path;
}

function splitRender(image, actor) {
  const body = newCanvas();
  const base = body.getContext('2d');
  base.setTransform(grid, 0, 0, grid, 0, 0);
  base.drawImage(image, 0, 0, 1000, 1000);
  base.globalCompositeOperation = 'destination-out';

  function cut(part) {
    const path = shapeOf(part.outline);
    base.fill(path);
    base.lineWidth = 1.5;
    base.stroke(path);
    const xs = part.outline.map(([x]) => x);
    const ys = part.outline.map(([, y]) => y);
    const left = Math.floor(Math.min(...xs) * grid) - 1;
    const right = Math.ceil(Math.max(...xs) * grid) + 1;
    function layer(clips, topY = 0, bottomY = 1000) {
      const top = Math.floor(Math.max(topY, Math.min(...ys, part.pivot[1] - 16)) * grid) - 1;
      const bottom = Math.ceil(Math.min(bottomY, Math.max(...ys)) * grid) + 1;
      const canvas = newCanvas(right - left, bottom - top);
      const ctx = canvas.getContext('2d');
      ctx.setTransform(grid, 0, 0, grid, -left, -top);
      if (part.socketSample && topY === 0) {
        // The piston continues inside the hip. Restore this portion with the
        // visible section of the same piece avoids a crack when the trunk tilts.
        const [x, y, width, lip = 0] = part.socketSample;
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(x - lip, part.pivot[1] - 10, width + 2 * lip, y - part.pivot[1] + 12, 10);
        ctx.clip();
        ctx.drawImage(image, x * image.width / 1000, y * image.height / 1000, width * image.width / 1000, 2 * image.height / 1000, x - lip, part.pivot[1] - 10, width + 2 * lip, y - part.pivot[1] + 12);
        ctx.restore();
      }
      ctx.clip(path);
      for (const clip of clips) ctx.clip(clip);
      ctx.drawImage(image, 0, 0, 1000, 1000);
      return { canvas, x: left / grid, y: top / grid };
    }
    if (!part.joints) return { ...part, image: layer([]) };
    const middle = part.elbow ?? part.knee;
    const end = part.wrist ?? part.ankle;
    const [first, last] = part.joints;
    // The margin includes the slope of the cut at the total width of the piece.
    const margin = joint => Math.max(joint[0], (right - left) / grid * Math.abs(joint[1])) + 3;
    return {
      ...part, middle, end,
      upper: layer([seam(middle, first, false)], 0, middle[1] + margin(first)),
      lower: layer([seam(middle, first, true), seam(end, last, false)], middle[1] - margin(first), end[1] + margin(last)),
      extremity: layer([seam(end, last, true)], end[1] - margin(last)),
    };
  }
  return { body, arms: actor.arms.map(cut), legs: actor.legs.map(cut), head: actor.head && cut(actor.head) };
}

const angleOf = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);
const lengthOf = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);

function rotatedPoint(from, to, angle, length = 1) {
  const dx = (to[0] - from[0]) * length;
  const dy = (to[1] - from[1]) * length;
  return [dx * Math.cos(angle) - dy * Math.sin(angle), dx * Math.sin(angle) + dy * Math.cos(angle)];
}

function add(a, b) { return [a[0] + b[0], a[1] + b[1]]; }

function drawPart(context, image, pivot, at, angle = 0, stretch = 1, axis = 0) {
  context.save();
  context.translate(...at);
  context.rotate(angle);
  if (stretch !== 1) {
    context.rotate(axis);
    context.scale(stretch, 1);
    context.rotate(-axis);
  }
  context.drawImage(image.canvas, image.x - pivot[0], image.y - pivot[1], image.canvas.width / grid, image.canvas.height / grid);
  context.restore();
}

function drawLink(context, image, start, end, from, to) {
  const axis = angleOf(start, end);
  drawPart(context, image, start, from, angleOf(from, to) - axis, lengthOf(from, to) / lengthOf(start, end), axis);
}

function armPose(arm, shoulder, target, side, swing, twist) {
  const { pivot, middle, end, tip } = arm;
  const a = lengthOf(pivot, middle);
  const b = lengthOf(middle, end);
  const glove = rotatedPoint(end, tip, twist);
  let reach = 1;
  let upperReach = 1;
  let upper = swing;
  let lower = swing * .66;
  if (target) {
    const d = Math.max(.001, lengthOf(shoulder, target));
    const shaft = rotatedPoint(middle, end, 0);
    const neutral = add(shaft, glove);
    if (d > a + Math.hypot(...neutral)) {
      // d = a·k + .k·foreararm + glove
      // when the designed contact exceeds reach at rest.
      const product = d * a + shaft[0] * glove[0] + shaft[1] * glove[1];
      const residual = d * d - glove[0] ** 2 - glove[1] ** 2;
      reach = residual / (product + Math.sqrt(Math.max(0, product ** 2 - (a * a - b * b) * residual)));
    }
    const distal = add([shaft[0] * reach, shaft[1] * reach], glove);
    const c = Math.hypot(...distal);
    const upperLength = T.MathUtils.clamp(a * reach, Math.abs(c - d), c + d);
    upperReach = upperLength / a;
    const cosine = T.MathUtils.clamp((d * d + upperLength ** 2 - c * c) / (2 * d * upperLength), -1, 1);
    upper = angleOf(shoulder, target) - side * Math.acos(cosine) - angleOf(pivot, middle);
    const elbow = add(shoulder, rotatedPoint(pivot, middle, upper, upperReach));
    lower = angleOf(elbow, target) - Math.atan2(distal[1], distal[0]);
  }
  const elbow = add(shoulder, rotatedPoint(pivot, middle, upper, upperReach));
  const wrist = add(elbow, rotatedPoint(middle, end, lower, reach));
  return { shoulder, elbow, wrist, palm: lower + twist };
}

export function createSprite(scene, camera, image, name) {
  const actor = cast[name];
  const size = actor.height / (actor.ground - actor.top);
  const planes = new T.PlaneGeometry(size * 1000, size * 1000);
  planes.translate(0, (actor.ground - 500) * size, 0);
  const canvas = newCanvas();
  const context = canvas.getContext('2d');
  const render = splitRender(image, actor);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  const material = new T.MeshBasicMaterial({ map, transparent: true, alphaTest: .06, toneMapped: false });
  const sprite = new T.Mesh(planes, material);
  sprite.renderOrder = 4;
  const fadeCanvas = newCanvas(2, 96);
  const fadeContext = fadeCanvas.getContext('2d');
  const fade = fadeContext.createLinearGradient(0, actor.ground / 1000 * 96, 0, (actor.ground - 230) / 1000 * 96);
  fade.addColorStop(0, '#fff');
  fade.addColorStop(.38, '#747474');
  fade.addColorStop(1, '#000');
  fadeContext.fillStyle = fade;
  fadeContext.fillRect(0, 0, 2, 96);
  const reflected = new T.Mesh(planes, new T.MeshBasicMaterial({ map, alphaMap: new T.CanvasTexture(fadeCanvas), transparent: true, alphaTest: .004, opacity: .18, depthWrite: false, toneMapped: false }));
  scene.add(sprite, reflected);

  const offset = new T.Vector3();
  const ray = new T.Vector3();
  const normal = new T.Vector3();
  const right = new T.Vector3();
  let previousStamp = -Infinity;
  const dimensions = new T.Vector3(...actor.scale);

  function projectedPoint(x, y, z) {
    offset.set(x, y, z);
    ray.copy(offset).sub(camera.position);
    offset.copy(sprite.position).sub(camera.position);
    const ratio = offset.dot(normal) / ray.dot(normal);
    offset.copy(camera.position).addScaledVector(ray, ratio).sub(sprite.position);
    return [500 + offset.dot(right) / (size * sprite.scale.x), actor.ground - offset.y / size];
  }

  function projectedHand(pose, [x, y, z]) {
    const turn = pose.turn ?? 0;
    const sin = Math.sin(turn);
    const cos = Math.cos(turn);
    return projectedPoint(pose.x + cos * x * dimensions.x + sin * z * dimensions.z, y * dimensions.y, pose.z - sin * x * dimensions.x + cos * z * dimensions.z);
  }

  function draw(pose, flight) {
    context.setTransform(grid, 0, 0, grid, 0, 0);
    context.clearRect(0, 0, 1000, 1000);
    const lift = -(pose.bob ?? 0) / size;
    const [hx, hy] = actor.hip;
    const tilt = (pose.sway ?? 0) + (render.head ? 0 : (pose.tilt ?? 0) + (pose.look ?? 0) * .09);
    const compression = 1 - (pose.torsoPitch ?? 0) * .22;
    const root = [hx, hy + lift];
    const socket = ([x, y]) => add(root, rotatedPoint([hx, hy], [x, hy + (y - hy) * compression], tilt));
    for (const [i, leg] of render.legs.entries()) {
      const foot = flight[i];
      const hip = socket(leg.pivot);
      const toe = foot.toe;
      const bootAngle = T.MathUtils.clamp(foot.step.lift * foot.step.forward * 1.8, -.09, .09);
      const ankle = add(toe, rotatedPoint(leg.tip, leg.end, bootAngle));
      const advance = lengthOf(leg.pivot, leg.middle) / (lengthOf(leg.pivot, leg.middle) + lengthOf(leg.middle, leg.end));
      const knee = [0, 1].map(axis => leg.middle[axis] + (hip[axis] - leg.pivot[axis]) * (1 - advance) + (ankle[axis] - leg.end[axis]) * advance);
      knee[0] += (i ? 1 : -1) * foot.step.lift * 46;
      drawLink(context, leg.upper, leg.pivot, leg.middle, hip, knee);
      drawLink(context, leg.lower, leg.middle, leg.end, knee, ankle);
      drawPart(context, leg.extremity, leg.end, ankle, bootAngle);
    }

    const armPoses = render.arms.map((arm, i) => {
      const side = i ? 1 : -1;
      const walk = pose.feet?.[i]?.forward ?? 0;
      const target = pose.hands?.[i];
      const swing = tilt + walk * side * .67;
      const angles = armPose(arm, socket(arm.pivot), target && projectedHand(pose, target), name === 'bitbuddies' ? -side : side, swing, pose.wrists?.[i] ?? swing * -.20);
      drawLink(context, arm.upper, arm.pivot, arm.middle, angles.shoulder, angles.elbow);
      return angles;
    });
    context.save();
    context.translate(...root);
    context.rotate(tilt);
    context.scale(1, compression);
    context.drawImage(render.body, -hx, -hy, 1000, 1000);
    context.restore();

    if (render.head) {
      const headTurn = pose.look ?? 0;
      const at = socket(render.head.pivot);
      at[0] += headTurn * 9;
      at[1] += (pose.pitch ?? 0) * 15;
      drawPart(context, render.head.image, render.head.pivot, at, tilt + (pose.tilt ?? 0) + headTurn * .12);
    }
    for (const [i, arm] of render.arms.entries()) {
      const { elbow, wrist, palm } = armPoses[i];
      drawLink(context, arm.lower, arm.middle, arm.end, elbow, wrist);
      drawPart(context, arm.extremity, arm.end, wrist, palm);
    }
    map.needsUpdate = true;
  }

  return {
    move(pose, time) {
      sprite.position.set(pose.x, 0, pose.z);
      const facing = Math.atan2(camera.position.x - pose.x, camera.position.z - pose.z);
      sprite.rotation.y = facing;
      sprite.scale.x = 1 - Math.abs(Math.sin(pose.turn ?? 0)) * .19;
      reflected.position.copy(sprite.position);
      reflected.rotation.copy(sprite.rotation);
      reflected.scale.set(sprite.scale.x, -1, 1);
      normal.set(Math.sin(facing), 0, Math.cos(facing));
      right.set(Math.cos(facing), 0, -Math.sin(facing));

      const flight = actor.legs.map((leg, index) => {
        const step = pose.feet?.[index] ?? { forward: 0, lift: 0 };
        const drift = step.forward * Math.sin(pose.turn ?? 0) * .75;
        let toe;
        if (step.world) {
          toe = projectedPoint(step.world[0], step.lift, step.world[1]);
          toe[1] -= actor.ground - leg.tip[1];
        } else {
          toe = [leg.tip[0] + drift / size, leg.tip[1] - (step.lift + step.forward * .115) / size];
        }
        return { toe, step, footX: (toe[0] - 500) * size * sprite.scale.x };
      });
      if (pose.precise || Math.floor(time * 30) !== Math.floor(previousStamp * 30)) {
        draw(pose, flight);
        previousStamp = time;
      }
      return flight;
    },
    invalidate() { previousStamp = -Infinity; },
  };
}
