import * as T from './vendor/three.module.js';

const sphere = new T.SphereGeometry(1, 24, 16);
const rod = new T.CylinderGeometry(1, 1, 1, 14);
const up = new T.Vector3(0, 1, 0);
const delta = new T.Vector3();
const profiles = {
  bitbuddies: { shell: 0xc8842c, edge: 0xe8ab53, shadow: 0x9e6326, dark: 0x343132, eye: 0xffe8b2, height: 1 },
  latina: { shell: 0xeee6d1, edge: 0xf8f2e3, shadow: 0xb76143, dark: 0x202c47, eye: 0xece7d4, height: 1.13 },
  lume: { shell: 0x9a5374, edge: 0xc8809f, shadow: 0x67334d, dark: 0x352a3a, eye: 0xffcf87, height: .72 },
};

export function ceramic(color, roughness = .31, metalness = .09) {
  return new T.MeshPhysicalMaterial({ color, roughness, metalness, clearcoat: .54, clearcoatRoughness: .2 });
}

export function addMesh(parent, geometry, material, x = 0, y = 0, z = 0) {
  const mesh = new T.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

export function ellipsoid(parent, material, x, y, z, sx, sy, sz) {
  const mesh = addMesh(parent, sphere, material, x, y, z);
  mesh.scale.set(sx, sy, sz);
  return mesh;
}

export function panel(parent, points, depth, bevel, material, x = 0, y = 0, z = 0) {
  const shape = new T.Shape();
  shape.moveTo(...points[0]);
  for (const point of points.slice(1)) shape.lineTo(...point);
  shape.closePath();
  const geometry = new T.ExtrudeGeometry(shape, { depth, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, steps: 1 });
  geometry.translate(0, 0, -depth / 2);
  return addMesh(parent, geometry, material, x, y, z);
}

export function box(parent, x, y, z, width, height, depth, bevel, material) {
  const w = width / 2 - bevel;
  const h = height / 2 - bevel;
  const corner = Math.min(w, h) * .28;
  return panel(parent, [[-w + corner, -h], [w - corner, -h], [w, -h + corner], [w, h - corner], [w - corner, h], [-w + corner, h], [-w, h - corner], [-w, -h + corner]], depth - 2 * bevel, bevel, material, x, y, z);
}

function setSegment(mesh, a, b, width, depth = width) {
  delta.subVectors(b, a);
  mesh.position.copy(a).addScaledVector(delta, .5);
  mesh.scale.set(width, delta.length(), depth);
  mesh.quaternion.setFromUnitVectors(up, delta.normalize());
}

function limb(parent, colors, kind, type) {
  const joint = ellipsoid(parent, colors.dark, 0, 0, 0, .114, .113, .115);
  const pivot = ellipsoid(parent, colors.pin, 0, 0, 0, .09, .085, .033);
  const upper = addMesh(parent, rod, colors.dark);
  const lower = addMesh(parent, rod, colors.shadow);
  const latinaArm = type === 'latina' && kind === 'arm';
  const casing = latinaArm
    ? box(parent, 0, 0, 0, .165, .265, .164, .033, colors.shell)
    : box(parent, 0, 0, 0, .29, .39, .31, .035, colors.shell);
  if (latinaArm) {
    const end = new T.Group();
    parent.add(end);
    ellipsoid(end, colors.dark, 0, 0, .02, .104, .134, .108);
    ellipsoid(end, colors.shadow, 0, -.068, .016, .109, .051, .113);
    return { joint, pivot, upper, lower, casing, end };
  }
  const end = kind === 'arm'
    ? box(parent, 0, 0, 0, .255, .27, .26, .05, colors.shell)
    : box(parent, 0, 0, 0, .39, .245, .54, .038, colors.shell);
  if (kind === 'arm') {
    ellipsoid(end, colors.edge, .093, -.018, .048, .056, .095, .087);
  } else {
    box(end, 0, -.092, .015, .41, .09, .55, .012, colors.dark);
    box(end, 0, -.031, .18, .318, .12, .205, .023, colors.edge);
    if (type === 'latina') end.scale.set(.81, 1, .87);
  }
  return { joint, pivot, upper, lower, casing, end };
}

function poseLimb(parts, start, middle, end, kind) {
  setSegment(parts.upper, start, middle, kind === 'arm' ? .095 : .113);
  setSegment(parts.lower, middle, end, kind === 'arm' ? .091 : .105);
  parts.joint.position.copy(middle);
  parts.pivot.position.copy(middle).z += .102;
  const casingStart = middle.clone().lerp(end, .19);
  const casingEnd = middle.clone().lerp(end, .86);
  setSegment(parts.casing, casingStart, casingEnd, 1);
  parts.casing.scale.y /= .27;
  parts.end.position.copy(end);
  if (kind === 'arm') {
    parts.end.quaternion.copy(parts.lower.quaternion);
  } else {
    parts.end.position.z += .095;
  }
}

function eyes(head, colors, separation, y, z, size, type) {
  const pupils = [];
  for (const side of [-1, 1]) {
    const x = separation * side;
    const socket = type === 'lume' ? colors.pin : colors.dark;
    ellipsoid(head, socket, x, y, z, size * 1.15, size * 1.19, .059);
    ellipsoid(head, colors.eye, x, y, z + .039, size, size * 1.03, .064);
    const eye = ellipsoid(head, colors.dark, x + .009, y, z + .097, size * .42, size * .56, .026);
    eye.userData.open = eye.scale.y;
    ellipsoid(eye, colors.spark, -.19, .26, .63, .29, .25, .2);
    pupils.push(eye);
  }
  return pupils;
}

function headFor(root, colors, type) {
  const head = new T.Group();
  root.add(head);
  let pupils;
  if (type === 'bitbuddies') {
    const crest = [[-.62, -.02], [-.69, .13], [-.68, .34], [-.51, .49], [-.27, .53], [.02, .59], [.34, .69], [.54, .79], [.62, .78], [.64, .59], [.69, .42], [.66, .13], [.52, -.05], [.37, -.12], [-.36, -.12]];
    panel(head, crest, .49, .104, colors.shadow, 0, 0, -.03);
    panel(head, crest.map(([x, y]) => [x * .962, y * .969]), .37, .10, colors.shell, 0, .005, -.036);
    panel(head, crest.map(([x, y]) => [x * .995, y * .99]), .063, .072, colors.dark, 0, .004, .253);
    panel(head, crest.map(([x, y]) => [x * .974, y * .962]), .10, .066, colors.shell, 0, .013, .265);
    panel(head, [[-.51, .44], [-.34, .49], [-.08, .55], [.32, .68], [.57, .78], [.59, .68], [.36, .55], [.02, .44], [-.32, .4], [-.53, .35]], .026, .026, colors.edge, 0, .008, .344);
    panel(head, [[-.59, .14], [-.47, .023], [-.29, -.06], [.34, -.061], [.56, .059], [.61, .18], [.46, .083], [.31, .026], [-.3, .026], [-.49, .081]], .025, .017, colors.shadow, 0, 0, .354);
    pupils = eyes(head, colors, .25, .218, .368, .147, type);
    box(head, .03, -.002, .386, .126, .041, .024, .012, colors.dark);
  } else if (type === 'latina') {
    ellipsoid(head, colors.shell, 0, .231, -.022, .463, .403, .370);
    for (const side of [-1, 1]) {
      ellipsoid(head, colors.dark, side * .427, .206, -.012, .107, .182, .176);
      ellipsoid(head, colors.shadow, side * .499, .209, -.012, .082, .138, .136);
    }
    pupils = eyes(head, colors, .156, .222, .338, .094, type);
  } else {
    box(head, 0, .27, 0, 1.17, .65, .69, .126, colors.shadow);
    box(head, 0, .33, .02, 1.14, .54, .7, .13, colors.shell);
    box(head, 0, .26, .326, .86, .4, .14, .08, colors.dark);
    pupils = eyes(head, colors, .158, .266, .405, .071, type);
    box(head, .02, .143, .409, .109, .031, .025, .01, colors.eye);
  }
  return { head, pupils };
}

function bodyFor(parent, colors, type) {
  if (type === 'latina') {
    ellipsoid(parent, colors.dark, 0, .18, 0, .30, .207, .239);
    ellipsoid(parent, colors.dark, -.032, .46, 0, .322, .381, .227);
    ellipsoid(parent, colors.shell, -.026, .48, -.115, .301, .339, .166);
    const sail = [[-.454, .665], [-.351, .765], [-.229, .731], [.339, .43], [.306, .251], [.157, .103], [.014, .064], [-.19, .154], [-.361, .386]];
    panel(parent, sail, .236, .083, colors.shell, 0, 0, .131);
    panel(parent, [[-.338, .648], [-.247, .686], [-.025, .503], [.194, .285], [.131, .164], [-.006, .25], [-.203, .467]], .062, .052, colors.edge, 0, 0, .279);
    const shoulder = new T.Vector3(-.401, .702, .338);
    const hip = new T.Vector3(.218, .138, .405);
    setSegment(addMesh(parent, rod, colors.dark), shoulder, hip, .085);
    for (const pos of [.24, .54, .79]) {
      setSegment(addMesh(parent, rod, colors.shadow), shoulder.clone().lerp(hip, pos - .036), shoulder.clone().lerp(hip, pos + .036), .108);
    }
    ellipsoid(parent, colors.dark, hip.x, hip.y, hip.z, .158, .144, .102);
    ellipsoid(parent, colors.shadow, hip.x, hip.y, hip.z + .071, .105, .097, .049);
    ellipsoid(parent, colors.dark, 0, .815, 0, .195, .115, .194);
    return;
  }
  box(parent, 0, .12, 0, .67, .35, .52, .068, colors.dark);
  box(parent, 0, .13, .054, .647, .24, .479, .042, colors.shadow);
  const torso = [[-.33, .5], [.34, .5], [.39, .36], [.28, .046], [.14, -.04], [-.17, -.04], [-.32, .065], [-.39, .34]];
  panel(parent, torso, .46, .072, colors.dark, 0, .27, 0);
  panel(parent, torso.map(([x, y]) => [x * .96, y * .99]), .438, .058, colors.shell, 0, .296, .043);
  if (type === 'bitbuddies') {
    panel(parent, [[-.185, .075], [.18, .075], [0, -.12]], .045, .022, colors.shadow, 0, .608, .303);
    panel(parent, [[-.148, .061], [.145, .061], [0, -.087]], .033, .017, colors.eye, 0, .615, .341);
  } else {
    box(parent, 0, .53, .273, .62, .46, .16, .068, colors.shadow);
    box(parent, -.15, .53, .336, .31, .448, .19, .057, colors.edge);
    box(parent, .15, .53, .336, .31, .448, .19, .057, colors.shell);
    const core = new T.MeshStandardMaterial({ color: 0xffad5a, emissive: 0xf98d36, emissiveIntensity: .5 });
    box(parent, 0, .532, .451, .056, .307, .024, .009, core);
  }
  ellipsoid(parent, colors.dark, 0, .815, 0, .214, .115, .208);
}

export function makeAgent(type) {
  const model = profiles[type];
  const colors = {
    shell: ceramic(model.shell), edge: ceramic(model.edge), shadow: ceramic(model.shadow),
    dark: ceramic(model.dark, .39, .19), pin: ceramic(model.edge, .29, .36),
    eye: ceramic(model.eye, .25, .02), spark: new T.MeshBasicMaterial({ color: 0xffffff }),
  };
  const root = new T.Group();
  root.scale.set(type === 'latina' ? .8 : type === 'lume' ? 1.06 : 1, model.height, type === 'latina' ? .87 : 1);
  const body = new T.Group();
  root.add(body);
  body.position.y = .84;
  bodyFor(body, colors, type);
  const { head, pupils } = headFor(body, colors, type);
  head.position.y = .907;

  const arms = [-1, 1].map(side => {
    const tallShoulder = type === 'latina' && side < 0;
    ellipsoid(body, colors.shell, side * .478, tallShoulder ? .663 : .591, -.008, .166, tallShoulder ? .191 : .163, .154);
    if (type === 'latina') ellipsoid(body, colors.shadow, side * .533, tallShoulder ? .627 : .559, .080, .117, .106, .075);
    return limb(root, colors, 'arm', type);
  });
  const legs = [-1, 1].map(() => limb(root, colors, 'leg', type));
  return { root, body, head, arms, legs, pupils, type };
}

export function poseAgent(agent, pose = {}) {
  const { root, body, head, arms, legs, pupils } = agent;
  const sway = pose.sway ?? 0;
  const bob = pose.bob ?? 0;
  root.position.set(pose.x ?? 0, 0, pose.z ?? 0);
  root.rotation.y = pose.turn ?? 0;
  body.position.y = .84 + bob;
  body.rotation.set(pose.torsoPitch ?? 0, 0, sway);
  head.rotation.set(pose.pitch ?? 0, pose.look ?? 0, pose.tilt ?? 0);
  for (const pupil of pupils) pupil.scale.y = pupil.userData.open * (pose.blink ?? 1);
  for (const [i, side] of [-1, 1].entries()) {
    const stride = pose.feet?.[i] ?? { forward: 0, lift: 0 };
    const hip = new T.Vector3(side * .235, .925 + bob, 0);
    const foot = new T.Vector3(side * .254, (agent.type === 'latina' ? .137 : .167) + stride.lift, stride.forward);
    const knee = new T.Vector3(side * .245, (hip.y + foot.y) * .5, .078 + stride.forward * .47);
    poseLimb(legs[i], hip, knee, foot, 'leg');

    const shoulder = new T.Vector3(side * .48, 1.43 + bob + (agent.type === 'latina' && side < 0 ? .072 : 0), 0);
    const target = pose.hands?.[i];
    const palm = target ? new T.Vector3(...target) : new T.Vector3(side * .685, .75 + bob, .08 - stride.forward * .54);
    const elbow = shoulder.clone().lerp(palm, .54);
    elbow.x += side * .06;
    elbow.y -= target ? .125 : 0;
    elbow.z -= target ? .105 : .04;
    poseLimb(arms[i], shoulder, elbow, palm, 'arm');
  }
  root.updateMatrixWorld(true);
}

export function createLatinaVolume(scene) {
  const agent = makeAgent('latina');
  agent.root.name = 'Latina';
  scene.add(agent.root);
  const footPosition = new T.Vector3();
  return {
    move(pose) {
      poseAgent(agent, pose);
      return agent.legs.map(({ end }) => {
        end.getWorldPosition(footPosition);
        return { step: { world: [footPosition.x, footPosition.z - .07], lift: 0 } };
      });
    },
  };
}
