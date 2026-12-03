import * as T from './vendor/three.module.js';
import { addMesh, box, ceramic, ellipsoid, panel } from './models.mjs';

const up = new T.Vector3(0, 1, 0);
const axis = new T.Vector3(0, 0, 1);
const ball = new T.SphereGeometry(1, 24, 18);
const cylinder = new T.CylinderGeometry(1, 1, 1, 24);

function volume(parent, shape, profiles, material, x = 0, y = 0, z = 0) {
  const contour = shape.getPoints(12);
  if (contour[0].distanceToSquared(contour.at(-1)) < 1e-10) contour.pop();
  if (T.ShapeUtils.area(contour) < 0) contour.reverse();

  const sides = contour.length;
  const positions = [];
  const indices = [];
  for (const [depth, sx, sy = sx, offsetY = 0] of profiles) {
    for (const point of contour) positions.push(point.x * sx, point.y * sy + offsetY, depth);
  }
  for (let ring = 0; ring < profiles.length - 1; ring++) {
    for (let point = 0; point < sides; point++) {
      const a = ring * sides + point;
      const b = ring * sides + (point + 1) % sides;
      indices.push(a, b, b + sides, a, b + sides, a + sides);
    }
  }
  const last = (profiles.length - 1) * sides;
  for (const [a, b, c] of T.ShapeUtils.triangulateShape(contour, [])) {
    indices.push(a, c, b, last + a, last + b, last + c);
  }

  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return addMesh(parent, geometry, material, x, y, z);
}

function shapeFrom(points) {
  const shape = new T.Shape();
  shape.moveTo(...points[0]);
  for (const curve of points.slice(1)) shape.bezierCurveTo(...curve);
  shape.closePath();
  return shape;
}

function joint(parent, material, radius, depth = radius) {
  const mesh = addMesh(parent, ball, material);
  mesh.scale.set(radius, radius, depth);
  return mesh;
}

function segment(parent, material, profile, depth = 1) {
  const shape = profile.map(([radius, y]) => new T.Vector2(radius, y));
  const mesh = addMesh(parent, new T.LatheGeometry(shape, 28), material);
  mesh.scale.z = depth;
  return mesh;
}

function ring(parent, material, x, y, z, radius, height, depth = radius) {
  const mesh = addMesh(parent, cylinder, material, x, y, z);
  mesh.scale.set(radius, height, depth);
  return mesh;
}

function helmet(body, material) {
  const pivot = new T.Group();
  pivot.position.y = .35;
  body.add(pivot);
  const crown = new T.Group();
  crown.position.y = .37;
  pivot.add(crown);

  const contour = shapeFrom([
    [-.65, -.10],
    [-.67, .012, -.55, .17, -.46, .22],
    [-.34, .29, -.11, .25, .12, .32],
    [.30, .37, .44, .51, .48, .476],
    [.532, .463, .486, .361, .529, .30],
    [.57, .24, .647, .174, .66, .048],
    [.688, -.10, .602, -.228, .526, -.281],
    [.462, -.336, .420, -.415, .296, -.42],
    [.109, -.431, -.157, -.428, -.317, -.423],
    [-.439, -.421, -.491, -.354, -.548, -.293],
    [-.607, -.232, -.65, -.184, -.65, -.10],
  ]);
  const shell = volume(crown, contour, [
    [-.351, .35], [-.338, .56], [-.312, .72], [-.259, .86], [-.186, .95],
    [-.092, .989], [.028, 1], [.135, .991], [.218, .94], [.273, .84],
    [.306, .70], [.316, .53],
  ], material.ochre);
  const shellColor = [];
  const surface = shell.geometry.getAttribute('position');
  for (let i = 0; i < surface.count; i++) {
    const shade = T.MathUtils.lerp(.75, 1, T.MathUtils.smoothstep(surface.getY(i), -.43, -.04));
    shellColor.push(shade, shade, shade);
  }
  shell.geometry.setAttribute('color', new T.Float32BufferAttribute(shellColor, 3));
  shell.material = material.ochre.clone();
  shell.material.vertexColors = true;

  const eyeRim = new T.TorusGeometry(.148, .008, 10, 44);
  const eyes = [-1, 1].map(side => {
    const eye = new T.Group();
    eye.position.set(side * .260, -.095, .291);
    eye.rotation.y = side * .125;
    crown.add(eye);
    ellipsoid(eye, material.gasket, 0, 0, -.004, .161, .168, .058);
    addMesh(eye, eyeRim, material.gasket, 0, 0, .039).scale.y = 1.055;
    ellipsoid(eye, material.cream, 0, 0, .034, .143, .151, .057);
    ellipsoid(eye, material.pupil, -side * .019, .003, .082, .055, .081, .018);
    return eye;
  });
  box(crown, -.025, -.303, .297, .147, .038, .028, .009, material.gasket);
  return { pivot, eyes };
}

function boot(parent, material) {
  const foot = new T.Group();
  foot.rotation.order = 'YXZ';
  parent.add(foot);
  const footprint = shapeFrom([
    [-.23, -.086],
    [-.235, -.277, -.168, -.415, 0, -.426],
    [.168, -.415, .235, -.277, .23, -.086],
    [.228, .04, .20, .151, .138, .176],
    [.079, .198, -.079, .198, -.138, .176],
    [-.20, .151, -.228, .04, -.23, -.086],
  ]);
  volume(foot, footprint, [[0, .91], [.017, .989], [.062, 1], [.086, .978]], material.gasket).rotation.x = -Math.PI / 2;
  volume(foot, footprint, [
    [.082, .92], [.108, .97], [.174, .92, .93, .015],
    [.226, .78, .76, .046], [.257, .54, .54, .073], [.265, .33, .47, .089],
  ], material.ochre).rotation.x = -Math.PI / 2;
  return foot;
}

function bodyRig(root, material) {
  const body = new T.Group();
  body.rotation.order = 'YXZ';
  root.add(body);
  const trunk = shapeFrom([
    [-.347, .143],
    [-.322, .198, -.172, .203, 0, .204],
    [.172, .203, .322, .198, .347, .143],
    [.386, .060, .297, -.185, .220, -.221],
    [.147, -.245, -.147, -.245, -.220, -.221],
    [-.297, -.185, -.386, .060, -.347, .143],
  ]);
  volume(body, trunk, [[-.235, .64], [-.195, .91], [-.072, 1], [.15, .97], [.248, .85], [.273, .67]], material.ochre);
  const triangle = [[-.113, .04], [.113, .04], [.012, -.112], [-.012, -.112]];
  panel(body, triangle.map(([x, y]) => [x * 1.08, y * 1.08]), .028, .014, material.seam, 0, .058, .266);
  panel(body, triangle.map(([x, y]) => [x * .92, y * .92]), .019, .008, material.cream, 0, .058, .287);
  ring(body, material.gasket, 0, .259, 0, .166, .15, .155);
  ring(body, material.bearing, 0, .290, 0, .172, .035, .162);

  const hips = new T.Group();
  root.add(hips);
  ring(hips, material.gasket, 0, .155, 0, .177, .129, .15);
  const basin = shapeFrom([
    [-.278, .058],
    [-.243, .125, -.091, .123, 0, .124],
    [.091, .123, .243, .125, .278, .058],
    [.316, -.031, .186, -.113, .111, -.138],
    [.064, -.152, -.064, -.152, -.111, -.138],
    [-.186, -.113, -.316, -.031, -.278, .058],
  ]);
  volume(hips, basin, [[-.19, .65], [-.156, .94], [-.074, 1], [.113, .98], [.184, .83], [.195, .67]], material.ochre);
  const head = helmet(body, material);
  return { body, hips, head };
}

function armRig(root, material, side) {
  const shoulder = joint(root, material.ochre, .132, .125);
  const elbow = joint(root, material.gasket, .089);
  const upper = segment(root, material.bearing, [[0,.015],[.078,.015],[.086,.19],[.082,.70],[.068,.98],[0,.98]]);
  const forearm = segment(root, material.gasket, [[0,.01],[.078,.01],[.098,.165],[.099,.55],[.082,.91],[.065,.99],[0,.99]]);
  const hand = new T.Group();
  root.add(hand);
  ellipsoid(hand, material.ochre, 0, .081, .016, .112, .183, .121);
  ellipsoid(hand, material.ochre, -side * .077, .047, .060, .072, .112, .085);
  return { shoulder, elbow, upper, forearm, hand };
}

function legRig(root, material) {
  const knee = joint(root, material.gasket, .100, .108);
  const thigh = segment(root, material.ochre, [[0, .045],[.089,.045],[.125,.18],[.127,.70],[.115,.87],[.089,.985],[0,.985]], .88);
  const shin = segment(root, material.ochre, [[0,.019],[.109,.019],[.140,.18],[.140,.66],[.124,.89],[.091,.982],[0,.982]], .91);
  const ankle = joint(root, material.bearing, .093, .097);
  return { knee, thigh, shin, ankle, foot: boot(root, material) };
}

function connect(mesh, a, b) {
  const direction = new T.Vector3().subVectors(b, a);
  mesh.position.copy(a);
  mesh.scale.y = direction.length();
  mesh.quaternion.setFromUnitVectors(up, direction.normalize());
}

function bendPoint(a, b, first, second, bias) {
  const direction = new T.Vector3().subVectors(b, a);
  const length = Math.max(.001, direction.length());
  direction.divideScalar(length);
  // The boot stays on its contact if the pose reaches the mechanical limit.
  const extension = Math.max(1, length / (first + second - .001));
  first *= extension;
  second *= extension;
  const along = (first ** 2 - second ** 2 + length ** 2) / (2 * length);
  const perpendicular = bias.clone().addScaledVector(direction, -bias.dot(direction)).normalize();
  return a.clone().addScaledVector(direction, along).addScaledVector(perpendicular, Math.sqrt(Math.max(0, first ** 2 - along ** 2)));
}

function reflectedModel(root, scene) {
  const reflection = root.clone(true);
  const below = new T.Group();
  below.scale.y = -1;
  below.add(reflection);
  scene.add(below);
  const originals = [];
  const mirrors = [];
  const materials = new Map();
  root.traverse(node => originals.push(node));
  reflection.traverse(node => {
    mirrors.push(node);
    if (!node.isMesh) return;
    const source = node.material;
    if (!materials.has(source)) {
      const dim = source.clone();
      dim.transparent = true;
      dim.depthWrite = false;
      dim.opacity = .105;
      dim.onBeforeCompile = shader => {
        shader.vertexShader = 'varying float belowFloor;\n' + shader.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nbelowFloor = -(modelMatrix * vec4(transformed, 1.0)).y;');
        shader.fragmentShader = 'varying float belowFloor;\n' + shader.fragmentShader.replace('#include <alphatest_fragment>', 'diffuseColor.a *= 1.0 - smoothstep(0.01, 0.48, belowFloor);\n#include <alphatest_fragment>');
      };
      materials.set(source, dim);
    }
    node.material = materials.get(source);
  });
  return () => {
    for (const [index, source] of originals.entries()) {
      mirrors[index].position.copy(source.position);
      mirrors[index].quaternion.copy(source.quaternion);
      mirrors[index].scale.copy(source.scale);
    }
  };
}

export function createBitBuddiesVolume(scene) {
  const material = {
    ochre: ceramic(0xac6118, .43, .025),
    gasket: ceramic(0x2f2c2c, .46, .13),
    bearing: ceramic(0x444043, .39, .17),
    seam: ceramic(0x805022, .45, .10),
    cream: ceramic(0xf5dbab, .33, .025),
    pupil: ceramic(0x242328, .37, .06),
  };
  material.ochre.clearcoat = .20;
  material.ochre.clearcoatRoughness = .35;
  const root = new T.Group();
  root.name = 'BitBuddies';
  scene.add(root);
  const { body, hips, head } = bodyRig(root, material);
  const arms = [-1, 1].map(side => armRig(root, material, side));
  const legs = [legRig(root, material), legRig(root, material)];
  const reflect = reflectedModel(root, scene);
  const inverseYaw = new T.Quaternion();

  return {
    move(pose, time) {
      const { x, z, turn, feet } = pose;
      root.position.set(x, 0, z);
      root.rotation.y = turn;
      inverseYaw.setFromAxisAngle(up, -turn);
      hips.position.set(0, .913 + pose.bob, 0);
      hips.rotation.set(0, -.43 * pose.sway, pose.sway * .52);
      body.position.set(0, 1.294 + pose.bob, 0);
      body.rotation.set(pose.torsoPitch, -.54 * (feet[0].forward - feet[1].forward) * .30, pose.sway);
      head.pivot.rotation.set(pose.pitch, pose.look, pose.tilt);
      const blink = Math.max(0, 1 - Math.abs(time - 4.02) / .075);
      for (const eye of head.eyes) eye.scale.y = 1 - .80 * blink;

      const supports = feet.map((step, index) => {
        const side = index === 0 ? -1 : 1;
        const leg = legs[index];
        const contact = new T.Vector3(step.world[0] - x, step.lift, step.world[1] - z).applyQuaternion(inverseYaw);
        leg.foot.position.copy(contact);
        leg.foot.rotation.set(step.rock, step.yaw - turn, 0);
        leg.ankle.position.set(0, .187, 0).applyQuaternion(leg.foot.quaternion).add(contact);
        const hip = new T.Vector3(side * .208, -.035, -.025).applyQuaternion(hips.quaternion).add(hips.position);
        leg.knee.position.copy(bendPoint(hip, leg.ankle.position, .368, .373, axis));
        connect(leg.thigh, hip, leg.knee.position);
        connect(leg.shin, leg.knee.position, leg.ankle.position);
        return { step };
      });

      for (const [index, arm] of arms.entries()) {
        const side = index === 0 ? -1 : 1;
        const shoulder = new T.Vector3(side * .347, .138, 0).applyQuaternion(body.quaternion).add(body.position);
        const swing = -feet[index].forward * .78;
        const grasp = pose.hands?.[index];
        const wrist = grasp
          ? new T.Vector3(...grasp)
          : new T.Vector3(side * (.505 + Math.abs(swing) * .027), .917 + pose.bob + Math.abs(swing) * .089, .020 + swing);
        const elbowBias = new T.Vector3(side * (grasp ? .78 : .47), grasp ? -.48 : 0, -.48);
        arm.shoulder.position.copy(shoulder);
        arm.elbow.position.copy(bendPoint(shoulder, wrist, .258, .277, elbowBias));
        connect(arm.upper, shoulder, arm.elbow.position);
        connect(arm.forearm, arm.elbow.position, wrist);
        arm.hand.position.copy(wrist);
        const direction = wrist.clone().sub(arm.elbow.position).normalize();
        arm.hand.quaternion.setFromUnitVectors(up, direction);
        arm.hand.rotateZ(pose.wrists?.[index] ?? 0);
      }
      reflect();
      return supports;
    },
  };
}
