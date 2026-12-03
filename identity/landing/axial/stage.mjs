import * as T from './vendor/three.module.js';
import { addMesh, box, ceramic, createLatinaVolume } from './models.mjs?v=2';
import { createSprite, loadRenders } from './actors.mjs?v=2';
import { createBitBuddiesVolume } from './bitbuddies-volume.mjs';
import { makeSessionWindows } from './windows.mjs?v=11';
import { makeWorkSession, workDuration, workEditAt, workSummaryAt } from './session.mjs?v=1';
import { makeStudioRoom } from './studio.mjs?v=3';
import { prepareToolsChapter } from './tools.mjs?v=2';
import { preparePlanChapter, planWindowLayout } from './sequence.mjs?v=4';

const story = document.querySelector('.story');
const workMarker = document.getElementById('trabalho');
const toolsMarker = document.getElementById('ferramentas');
const planMarker = document.getElementById('plano');
const chapterMarkers = [workMarker, toolsMarker, planMarker];
const hero = story.querySelector('.hero');
const stage = document.querySelector('.stage');
const canvas = stage.querySelector('canvas');
const arrivalCopy = document.querySelector('.copy');
const work = document.querySelector('.work');
const workTitle = work.querySelector('h2');
const toolsChapter = story.querySelector('.tools-chapter');
const showTools = prepareToolsChapter(toolsChapter);
const planChapter = story.querySelector('.plan-chapter');
const planReplay = planChapter.querySelector('.plan-replay');
const showPlan = preparePlanChapter(planChapter);
const chapters = new Map([
  ['', { marker: null, title: arrivalCopy.querySelector('h1') }],
  ['#trabalho', { marker: workMarker, title: workTitle }],
  ['#ferramentas', { marker: toolsMarker, title: toolsChapter.querySelector('h2') }],
  ['#plano', { marker: planMarker, title: planChapter.querySelector('h2') }],
]);
const terminal = work.querySelector('.session-terminal');
const showSession = makeWorkSession(work, terminal);
const result = document.querySelector('.result');
const crestImage = document.querySelector('.bar img');
const replay = document.querySelector('.replay');
const chapterReplays = [...hero.querySelectorAll('[data-replay-chapter]')];
const pause = document.querySelector('.pause');
const query = new URLSearchParams(location.search);
const still = query.has('frame') ? Math.min(20, Math.max(0, Number(query.get('frame')) || 0)) : null;
const captureStage = still !== null && query.has('palco');
const narrow = matchMedia('(max-width: 700px)');
const portraitPlan = matchMedia('(max-width: 900px) and (orientation: portrait)');
const settledArrivalTime = 5.38;
const workZ = -.88;
const travelRate = .90;
const travelResponse = .055;
const travelEpsilon = .0007;

const lerp = T.MathUtils.lerp;
const fade = (time, start, end) => T.MathUtils.smoothstep(time, start, end);
const cue = (time, start, middle, end) => fade(time, start, middle) * (1 - fade(time, middle, end));
const overlook = travel => cue(travel, .025, .38, .84);
const swingHeights = [0, .68, 1, .64, 0];
// The turn passes to the left of the desk with space for the swing of the arms.
const wideRoute = { startX: 1.12, startZ: -2.20, endX: .24, curve: -.08 };
const narrowRoute = { startX: .43, startZ: -1.63, endX: .04, curve: -.11 };
const arrivalZ = 1.18;

function makeEnvironment() {
  const sketch = document.createElement('canvas');
  sketch.width = 256;
  sketch.height = 128;
  const context = sketch.getContext('2d');
  const ambient = context.createLinearGradient(0, 0, 0, 128);
  ambient.addColorStop(0, '#d5e2e7');
  ambient.addColorStop(.38, '#839295');
  ambient.addColorStop(.60, '#afbabb');
  ambient.addColorStop(1, '#e0e0db');
  context.fillStyle = ambient;
  context.fillRect(0, 0, 256, 128);
  context.fillStyle = '#fff8e6';
  context.fillRect(124, 10, 35, 49);
  context.fillStyle = '#f2ffff';
  context.fillRect(18, 15, 29, 55);
  context.fillStyle = '#f8ffff';
  context.fillRect(181, 29, 47, 13);
  const texture = new T.CanvasTexture(sketch);
  texture.colorSpace = T.SRGBColorSpace;
  texture.mapping = T.EquirectangularReflectionMapping;
  return texture;
}

function makeContactTexture() {
  const stamp = document.createElement('canvas');
  stamp.width = stamp.height = 64;
  const context = stamp.getContext('2d');
  const circle = context.createRadialGradient(32, 32, 1, 32, 32, 31);
  circle.addColorStop(0, '#ffffff');
  circle.addColorStop(.27, '#ffffffca');
  circle.addColorStop(1, '#ffffff00');
  context.fillStyle = circle;
  context.fillRect(0, 0, 64, 64);
  return new T.CanvasTexture(stamp);
}

function shadow(scene, texture, width, depth, strength) {
  const material = new T.MeshBasicMaterial({ map: texture, color: 0x45372d, transparent: true, opacity: strength, depthWrite: false });
  const mesh = addMesh(scene, new T.PlaneGeometry(width, depth), material, 0, .012, 0);
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 3;
  return mesh;
}

function addReflection(source, scene) {
  const mirror = source.clone(true);
  const below = new T.Group();
  below.scale.y = -1;
  below.add(mirror);
  scene.add(below);
  mirror.traverse(node => {
    if (!node.isMesh) return;
    node.material = node.material.clone();
    node.material.transparent = true;
    node.material.opacity = .14;
    node.material.depthWrite = false;
  });
  return below;
}

function addAgent(scene, texture, agent, sceneTime) {
  const pooled = shadow(scene, texture, 2.15, 1.52, .24);
  const soles = [shadow(scene, texture, .70, .65, .55), shadow(scene, texture, .70, .65, .55)];
  return {
    invalidate: agent.invalidate,
    move(pose) {
      const feet = agent.move(pose, sceneTime());
      pooled.position.x = pose.x + .13;
      pooled.position.z = pose.z - .13;
      for (const [index, sole] of soles.entries()) {
        const foot = feet[index];
        sole.position.x = foot.step.world?.[0] ?? pose.x + foot.footX;
        sole.position.z = (foot.step.world?.[1] ?? pose.z + foot.step.forward * .38) + .07;
        const loose = fade(foot.step.lift, .01, .19);
        sole.scale.set(1 + .19 * loose, 1 + .23 * loose, 1);
        sole.material.opacity = .54 * (1 - .83 * loose);
      }
    },
  };
}

function deskWood() {
  const grain = document.createElement('canvas');
  grain.width = 256;
  grain.height = 128;
  const context = grain.getContext('2d');
  context.fillStyle = '#f3ddc2';
  context.fillRect(0, 0, grain.width, grain.height);
  for (let y = 0; y < grain.height; y += 2) {
    const tone = Math.sin(y * 1.29) * .65 + Math.cos(y * .33) * .35;
    context.strokeStyle = tone < 0 ? '#fff7ea57' : '#97664121';
    context.beginPath();
    context.moveTo(0, y);
    context.bezierCurveTo(75, y + tone * 2.8, 189, y - tone * 2.5, grain.width, y);
    context.stroke();
  }
  const texture = new T.CanvasTexture(grain);
  texture.colorSpace = T.SRGBColorSpace;
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.repeat.set(.62, 1.28);
  texture.anisotropy = 4;
  return texture;
}

function makeTable(parent) {
  const z = workZ + .66;
  const width = 1.58;
  const height = 1.02;
  const depth = .76;
  const frame = ceramic(0x514033, .51, .09);
  const cap = new T.MeshPhysicalMaterial({ color: 0xc29265, map: deskWood(), roughness: .47, clearcoat: .14 });
  const base = new T.MeshStandardMaterial({ color: 0x8d6442, roughness: .57 });
  const edge = new T.MeshStandardMaterial({ color: 0x9e7048, roughness: .54 });
  for (const side of [-1, 1]) {
    const upright = side * (width / 2 - .17);
    box(parent, upright, (height - .115) / 2, z, .17, height - .115, depth * .53, .026, base);
    box(parent, upright, .029, z, .219, .054, depth * .68, .015, frame);
  }
  box(parent, 0, height - .102, z, width * .98, .047, depth * .98, .015, frame);
  box(parent, 0, height - .076, z, width, .030, depth, .012, edge);
  box(parent, 0, height - .033, z, width, .066, depth, .025, cap);

  const keyboardX = -.17;
  const keyboardZ = workZ + .46;
  box(parent, keyboardX, height + .02, keyboardZ, .91, .04, .32, .017, frame);
  const keys = document.createElement('canvas');
  keys.width = 352;
  keys.height = 128;
  const context = keys.getContext('2d');
  context.fillStyle = '#4a463d';
  context.fillRect(0, 0, keys.width, keys.height);
  context.fillStyle = '#e7ded1';
  for (let row = 0; row < 4; row++) {
    for (let column = 0; column < 12; column++) {
      if (row === 3 && column > 3 && column < 8) continue;
      context.fillRect(9 + column * 28, 10 + row * 28, row === 3 && column === 3 ? 136 : 24, 23);
    }
  }
  const map = new T.CanvasTexture(keys);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  const surface = addMesh(parent, new T.PlaneGeometry(.865, .29),
    new T.MeshBasicMaterial({ map, toneMapped: false }), keyboardX, height + .041, keyboardZ);
  surface.rotation.x = -Math.PI / 2;
  box(parent, .54, height + .08, z - .04, .21, .15, .20, .031, ceramic(0x35594e, .46, .03));
}

function fromTo(from, to, progress) {
  return from.map((value, i) => lerp(value, to[i], progress));
}

function arrivalPath(compact, progress) {
  const { startX, startZ, endX, curve } = compact ? narrowRoute : wideRoute;
  return [
    lerp(startX, endX, progress) + curve * Math.sin(Math.PI * progress),
    lerp(startZ, arrivalZ, progress),
  ];
}

function arrivalHeading(compact, progress) {
  const { startX, startZ, endX, curve } = compact ? narrowRoute : wideRoute;
  const horizontal = endX - startX + curve * Math.PI * Math.cos(Math.PI * progress);
  return Math.atan2(horizontal, arrivalZ - startZ);
}

function stancePoint(compact, progress, index) {
  const [x, z] = arrivalPath(compact, progress);
  const side = index === 0 ? -1 : 1;
  const yaw = arrivalHeading(compact, progress) * (1 - fade(progress, .78, 1));
  return { world: [x + side * Math.cos(yaw) * .259, z - side * Math.sin(yaw) * .259], yaw: yaw + side * .08 };
}

function routeFoot(progress, index, count, station, heading, maxLift, initial = 0) {
  let { world, yaw } = station(initial, index);
  let lift = 0;
  let rock = 0;
  // Each sole holds the position on the ground until the next swing of the same foot.
  for (let step = 1 - index; step < count; step += 2) {
    const depart = Math.max(0, (step - .13) / count);
    if (progress < depart) break;
    const land = (step + .76) / count;
    const landingProgress = step === count - 1 ? 1 : Math.min(.954, (step + 1.31) / count);
    const next = station(landingProgress, index);
    if (progress >= land) {
      world = next.world;
      yaw = next.yaw;
      continue;
    }
    const swing = (progress - depart) / (land - depart);
    const heightIndex = swing * (swingHeights.length - 1);
    const sample = Math.min(swingHeights.length - 2, Math.floor(heightIndex));
    lift = lerp(swingHeights[sample], swingHeights[sample + 1], heightIndex - sample) * maxLift;
    const travel = T.MathUtils.smootherstep(swing, 0, 1);
    world = fromTo(world, next.world, travel);
    yaw = lerp(yaw, next.yaw, travel);
    rock = lift * .74 * (1 - 2 * swing);
    break;
  }
  const { world: rest } = station(progress, index);
  const forward = (world[0] - rest[0]) * Math.sin(heading) + (world[1] - rest[1]) * Math.cos(heading);
  return { world, yaw, lift, rock, forward: T.MathUtils.clamp(forward, -.42, .42) };
}

function planStation(compact) {
  return compact ? [2.88, -2.52] : [4.18, -1.63];
}

function makeDeparture(compact) {
  const [deskX, deskZ] = planStation(compact);
  const points = compact
    ? [[.04, 1.18], [.96, 1.49], [2.60, 1.48], [2.93, .32]]
    : [[.24, 1.18], [1.43, 1.55], [3.83, 1.50], [4.38, .32]];
  points.push([deskX, deskZ + .88]);
  const path = new T.CatmullRomCurve3(points.map(([x, z]) => new T.Vector3(x, 0, z)));
  const heading = (progress) => {
    const { x, z } = path.getTangentAt(progress);
    const yaw = Math.atan2(x, z);
    return yaw < 0 ? yaw + 2 * Math.PI : yaw;
  };
  const station = (progress, index) => {
    if (progress === 0) return stancePoint(compact, index === 0 ? .954 : 1, index);
    const { x, z } = path.getPointAt(progress);
    const side = index === 0 ? -1 : 1;
    const yaw = heading(progress);
    return { world: [x + side * Math.cos(yaw) * .259, z - side * Math.sin(yaw) * .259], yaw: yaw + side * .08 };
  };
  return {
    pose(progress, time) {
      const { x, z } = path.getPointAt(progress);
      const yaw = heading(progress);
      const feet = [0, 1].map(index => routeFoot(progress, index, compact ? 10 : 12, station, yaw, .142));
      const moving = fade(progress, 0, .07) * (1 - fade(progress, .90, .99));
      return {
        x, z, feet,
        turn: lerp(.035, yaw, fade(progress, 0, .07)),
        pitch: -.034 + moving * .05,
        look: -.22 * fade(progress, .88, 1),
        tilt: 0,
        torsoPitch: .055 * moving,
        sway: (feet[0].forward - feet[1].forward) * .044,
        bob: Math.sin(time * 1.8) * .006 + Math.max(...feet.map(foot => foot.lift)) * .23,
      };
    },
  };
}

const departures = [makeDeparture(false), makeDeparture(true)];

function placeActors(time, actors, compact, atWork, departure, plan = 0, sessionTime = -1) {
  const approach = fade(time, .14, 3.16);
  const [x, z] = arrivalPath(compact, approach);
  const transfer = fade(time, 2.62, 3.31);
  const brake = cue(time, 2.83, 3.17, 3.42);
  const greeting = fade(time, 3.52, 4.05) * (1 - fade(time, 4.82, 5.38));
  const pulse = fade(time, 3.98, 4.12) * (1 - fade(time, 4.65, 4.85));
  const wrist = Math.sin((time - 4.05) * 15.7) * pulse;
  const idle = Math.sin(time * 1.8) * .006;
  const station = (progress, index) => stancePoint(compact, progress, index);
  const feet = [0, 1].map(index => routeFoot(approach, index, compact ? 6 : 8,
    station, arrivalHeading(compact, approach), compact ? .145 : .160, index === 0 ? .034 : 0));
  const align = fade(time, 2.99, 3.44);
  const backFoot = feet[1];
  if (align > 0) {
    const planted = stancePoint(compact, 1, 1);
    backFoot.world = fromTo(backFoot.world, planted.world, align);
    backFoot.yaw = lerp(backFoot.yaw, planted.yaw, align);
    backFoot.lift = align < 1 ? Math.sin(Math.PI * align) * .075 : 0;
    backFoot.rock = backFoot.lift * .64 * (1 - 2 * align);
    backFoot.forward *= 1 - align;
  }
  const height = Math.max(...feet.map(foot => foot.lift));
  const stepLean = T.MathUtils.clamp((feet[0].forward - feet[1].forward) * .055, -.04, .04);
  const restHand = [-.516, .862, 0];
  const greetingHand = fromTo(restHand, [-.68 + wrist * .025, 1.86 + wrist * .031, .31], greeting);
  const arrival = {
    x, z, feet, turn: lerp(arrivalHeading(compact, approach), .035, transfer),
    look: .23 * fade(time, 2.11, 2.71) * (1 - transfer),
    sway: stepLean + .052 * greeting - .025 * brake,
    pitch: -.034 + .086 * brake - .066 * greeting,
    torsoPitch: .085 * fade(time, .2, .55) * (1 - transfer) + .09 * brake,
    bob: idle + height * .24 - brake * .044,
    tilt: -.089 * greeting + .039 * brake,
    hands: greeting > 0 ? [greetingHand] : undefined,
    wrists: [wrist * .43],
  };
  const bitbuddies = departure > 0 ? departures[Number(compact)].pose(departure, time) : arrival;
  if (plan > 0) {
    const settle = fade(plan, .14, .45);
    const liftHands = fade(plan, .17, .32);
    const reach = fade(plan, .32, .52);
    const waiting = fade(plan, .62, .84);
    const keystroke = Math.sin(time * 15.7) * .017 * (1 - waiting) * reach;
    bitbuddies.turn = lerp(bitbuddies.turn, Math.PI, settle);
    bitbuddies.look = lerp(bitbuddies.look, .34 + .54 * waiting, settle);
    bitbuddies.pitch = lerp(bitbuddies.pitch, .17 * (1 - waiting), settle);
    bitbuddies.torsoPitch = .075 * settle * (1 - waiting);
    bitbuddies.hands = [
      [lerp(-.50, -.367, reach), lerp(.92, 1.251, liftHands) + keystroke, lerp(.02, .62, reach)],
      [lerp(.50, .157, reach), lerp(.92, 1.261, liftHands) - keystroke, lerp(.02, .64, reach)],
    ];
  }
  actors.bitbuddies.move(bitbuddies);
  const notice = fade(time, 1.31, 2.18) * (1 - fade(time, 4.89, 5.58));
  const answer = cue(time, 4.26, 4.55, 4.88);
  actors.lume.move({
    x: compact ? -.99 : -2.32, z: -.58, turn: .18,
    look: .48 * notice, pitch: .11 - .18 * notice, tilt: -.07 * notice, bob: idle * .8,
  });
  const typing = .021 * Math.sin(time * 10.2) * (1 - .9 * notice);
  const acting = sessionTime >= 0 && plan === 0;
  const keying = acting ? fade(sessionTime, .58, 1.13) * (1 - fade(sessionTime, 3.0, 3.55)) : 1;
  const glance = acting ? fade(sessionTime, 3.29, 4.12) * (1 - fade(sessionTime, 6.65, 7.38)) : 0;
  const nod = acting ? cue(sessionTime, 5.63, 5.94, 6.31) : 0;
  const keyTime = acting ? sessionTime : time;
  const leftKey = .013 * Math.sin(keyTime * 19) * keying;
  const rightKey = .013 * Math.sin(keyTime * 17 + 1.4) * keying;
  const atKeyboard = Math.max(fade(time, .42, 1.15), atWork);
  const firstHand = fromTo([-.55, 1.18 + typing, .70], [compact ? -.17 : -.42, 1.10 + leftKey + .032 * glance, .81], atKeyboard);
  const secondHand = fromTo([.53, 1.194 - typing, .68], [compact ? .53 : .39, 1.10 + rightKey + .036 * glance, .84], atKeyboard);
  actors.latina.move({
    x: compact ? 1.19 : 2.47, z: workZ - .30, turn: lerp(-.25, -.04, atWork),
    look: -.18 * notice * (1 - atWork) + .32 * glance, pitch: -.04 - .10 * answer + .24 * atWork - .20 * glance + .14 * nod,
    tilt: .055 * answer + .018 * atWork, bob: -idle * .7,
    hands: [firstHand, secondHand],
  });
}

function createScene(renders) {
  const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: still !== null, powerPreference: 'high-performance' });
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  const scene = new T.Scene();
  scene.background = new T.Color(0xc9ac90);
  scene.environment = makeEnvironment();
  scene.environmentIntensity = .62;
  const ambient = new T.HemisphereLight(0xfcfffe, 0xa7a59b, 1.94);
  const key = new T.DirectionalLight(0xffe3be, 2.45);
  key.position.set(-3.5, 6.6, 4.7);
  const rim = new T.DirectionalLight(0xd3ecff, 2.0);
  rim.position.set(4.5, 4.8, -3.7);
  const fill = new T.DirectionalLight(0xf7fdfc, .68);
  fill.position.set(1.8, 1.0, 6.8);
  scene.add(ambient, key, rim, fill);
  makeStudioRoom(scene, crestImage);
  const texture = makeContactTexture();
  const set = new T.Group();
  scene.add(set);
  makeTable(set);
  const tableReflection = addReflection(set, scene);
  const deskShadow = shadow(scene, texture, 2.04, 1.36, .31);
  const deskFeet = [-.62, .62].map(() => shadow(scene, texture, .48, .69, .38));
  const planDesk = set.clone(true);
  planDesk.rotation.y = Math.PI;
  const planDeskShadow = shadow(scene, texture, 1.98, 1.32, .33);
  const planDeskFeet = [-.62, .62].map(() => shadow(scene, texture, .47, .66, .38));
  scene.add(planDesk);

  const camera = new T.PerspectiveCamera(32, 1, .1, 150);
  const framing = new T.Matrix4();
  let paintedTime = 0;
  const sceneTime = () => paintedTime;
  const actors = {
    ...Object.fromEntries(Object.entries(renders).map(([type, image]) => [type, addAgent(scene, texture, createSprite(scene, camera, image, type), sceneTime)])),
    latina: addAgent(scene, texture, createLatinaVolume(scene), sceneTime),
    bitbuddies: addAgent(scene, texture, createBitBuddiesVolume(scene), sceneTime),
  };
  const renderWindows = makeSessionWindows(scene, work.querySelector('.session'));
  const renderPlanWindows = makeSessionWindows(scene, planChapter.querySelector('.plan-panels'), planWindowLayout, planDesk.rotation.y);
  let compact = narrow.matches;
  let stageWidth;
  let stageHeight;
  let introInset;
  let workFov;
  const openingEye = new T.Vector3();
  const openingTarget = new T.Vector3();
  const overlookTarget = new T.Vector3();
  const workEye = new T.Vector3();
  const workTarget = new T.Vector3();
  const approvalTarget = new T.Vector3();
  let approvalPath;
  const target = new T.Vector3();
  const openingOrbit = new T.Spherical();
  const workOrbit = new T.Spherical();
  const orbit = new T.Spherical();

  return {
    resize() {
      const { width, height } = stage.getBoundingClientRect();
      compact = narrow.matches;
      stageWidth = width;
      stageHeight = height;
      introInset = parseFloat(getComputedStyle(stage).paddingTop);
      // In the very narrow picture, reserve 23° horizontal to the face of the terminal.
      const workHeight = height - introInset * .68;
      const mobileFov = 2 * T.MathUtils.radToDeg(Math.atan(Math.tan(T.MathUtils.degToRad(11.5)) * workHeight / width));
      const workPortrait = 1 - T.MathUtils.smoothstep(width / height, 1.18, 1.52);
      workFov = compact ? Math.max(38, mobileFov) : 40 + 4 * workPortrait;
      renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.65));
      renderer.setSize(width, height, false);
      set.position.x = tableReflection.position.x = compact ? 1.50 : 2.58;
      set.scale.x = tableReflection.scale.x = compact ? .65 : 1;
      deskShadow.position.set(set.position.x + .14 * set.scale.x, .012, workZ + .57);
      deskFeet.forEach((foot, i) => foot.position.set(set.position.x + (i === 0 ? -.62 : .62) * set.scale.x, .013, workZ + .66));
      workEye.set(compact ? 1.94 : 4.92, compact ? 2.47 : 2.56, compact ? 4.07 : 4.12);
      workTarget.set(compact ? 1.53 : 1.76 + .50 * workPortrait, compact ? 1.96 : 1.47, -.42);
      workOrbit.setFromVector3(workEye.clone().sub(workTarget));
      approvalTarget.set(compact ? 2.83 : 3.82, compact ? 2.18 : 1.46, compact ? -1.79 : -1.35);
      approvalPath = new T.CatmullRomCurve3([
        workEye.clone(),
        new T.Vector3(compact ? .21 : .70, 4.30, 2.55),
        new T.Vector3(compact ? -.75 : -1.13, 4.42, -.86),
        new T.Vector3(compact ? -.31 : 1.68, compact ? 2.75 : 2.88, compact ? -3.68 : -4.12),
      ]);
      const [approvalX, approvalZ] = planStation(compact);
      planDesk.position.set(approvalX, 0, approvalZ - .22);
      planDeskShadow.position.set(approvalX, .012, approvalZ);
      planDeskFeet.forEach((foot, i) => foot.position.set(approvalX + (i === 0 ? -.62 : .62), .013, approvalZ));
      const portrait = 1 - T.MathUtils.smoothstep(width / height, .85, 1.4);
      overlookTarget.set(compact ? .98 : 1.14 + .55 * portrait, compact ? 1.36 : 1.29, -.08);
      for (const actor of Object.values(actors)) actor.invalidate?.();
    },
    draw(time, travel, plan, sessionTime) {
      paintedTime = time;
      const progression = fade(time, .15, 3.25);
      const high = overlook(travel);
      const approach = fade(travel, .13, .84);
      const desk = fade(travel, .63, .84);
      const approvalAngle = fade(plan, .015, .65);
      const dolly = compact ? .32 : .34;
      const pan = compact ? .08 : .19;
      const opening = lerp(approach * (compact ? .32 : .78), compact ? .52 : .83, high);
      const viewHeight = Math.round(lerp(stageHeight - introInset * (1 - opening), stageHeight, approvalAngle));
      camera.aspect = stageWidth / viewHeight;
      const introFov = compact ? 41 : Math.min(42, 32 + Math.max(0, 2.03 - stageWidth / (stageHeight - introInset)) * 8);
      const openLens = compact ? cue(travel, .025, .24, .84) : high;
      camera.fov = lerp(lerp(introFov, workFov, approach), compact ? 57 : 41, openLens);
      camera.fov = lerp(camera.fov, compact ? 49 : 46, approvalAngle);
      camera.updateProjectionMatrix();
      // Open the frame above the cast, keeping the lens and position on screen.
      const heightFactor = viewHeight / stageHeight;
      framing.set(
        1, 0, 0, 0,
        0, heightFactor, 0, heightFactor - 1,
        0, 0, 1, 0,
        0, 0, 0, 1,
      );
      camera.projectionMatrix.premultiply(framing);
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      openingEye.set(.12 - pan * progression, compact ? 3.12 : 3.34, (compact ? 6.7 : 8.15) - progression * dolly);
      openingTarget.set(compact ? .085 : .12, compact ? 1.28 : 1.27, compact ? .34 : .29);
      openingOrbit.setFromVector3(openingEye.sub(openingTarget));
      // The point of interest accompanies the action.
      // They vary independently for the camera to bypass the table before going down.
      target.copy(openingTarget).lerp(overlookTarget, fade(travel, .025, .27)).lerp(workTarget, fade(travel, .39, .84));
      if (compact) target.x -= .32 * high * high;
      orbit.radius = lerp(lerp(openingOrbit.radius, workOrbit.radius, approach), compact ? 7.4 : 8.55, high);
      orbit.theta = lerp(lerp(openingOrbit.theta, workOrbit.theta, approach), T.MathUtils.degToRad(compact ? 37 : 46), high);
      orbit.phi = lerp(lerp(openingOrbit.phi, workOrbit.phi, approach), T.MathUtils.degToRad(compact ? 57 : 55), high);
      camera.position.setFromSpherical(orbit).add(target);
      if (approvalAngle > 0) {
        approvalPath.getPointAt(approvalAngle, camera.position);
        target.lerp(approvalTarget, approvalAngle);
      }
      camera.lookAt(target);
      camera.updateMatrixWorld();
      planDesk.visible = planDeskShadow.visible = plan > .025;
      for (const foot of planDeskFeet) foot.visible = planDesk.visible;
      placeActors(time, actors, compact, desk, fade(travel, .33, .77), plan, sessionTime);
      const workWindows = travel * (1 - fade(plan, .02, .20));
      const fileReveal = fade(sessionTime, workEditAt, workEditAt + .53);
      const summary = fade(sessionTime, workSummaryAt, workSummaryAt + .62);
      renderWindows(camera, captureStage ? 0 : workWindows, stageWidth, stageHeight, stageHeight, compact, fileReveal, summary);
      renderPlanWindows(camera, captureStage ? 0 : plan, stageWidth, stageHeight, stageHeight, compact || portraitPlan.matches);
      renderer.setViewport(0, 0, stageWidth, stageHeight);
      renderer.render(scene, camera);
    },
  };
}

let playback;
let animation;
let time = still ?? 0;
let running = still === null;
let previousFrame;
let needsDraw = false;
let travel = 0;
let travelTarget = 0;
let styledTravel;
let styledCompact;
let chapterAnimation;
let chapterTitle;
let workTime = 0;
let workVisited = false;

terminal.addEventListener('click', () => result.showModal());

function setTravel(value) {
  const activeMarker = chapterMarkers.findLast((marker, index) =>
    scrollY >= marker.offsetTop - 1 || (index > 0 && travel >= index + .6));
  if (!value) cancelChapterTravel();
  story.toggleAttribute('data-travel', value);
  for (const button of chapterReplays) {
    if (button !== planReplay) button.disabled = !value;
  }
  if (activeMarker) scrollTo({ top: activeMarker.offsetTop, behavior: 'instant' });
  readTravelTarget();
  travel = travelTarget;
  styledTravel = undefined;
  if (!value) {
    arrivalCopy.inert = work.inert = terminal.inert = toolsChapter.inert = planChapter.inert = false;
    workTime = 0;
    workVisited = false;
    showSession(workDuration);
    showTools(1);
    showPlan(1);
  }
}

function readTravelTarget() {
  travelTarget = 0;
  if (!story.hasAttribute('data-travel')) return;
  const distance = Math.max(0, -story.getBoundingClientRect().top);
  let start = 0;
  for (const [index, marker] of chapterMarkers.entries()) {
    const end = marker.offsetTop;
    if (distance <= end || index === chapterMarkers.length - 1) {
      travelTarget = index + T.MathUtils.clamp((distance - start) / Math.max(1, end - start), 0, 1);
      return;
    }
    start = end;
  }
}

function cancelChapterTravel() {
  if (chapterAnimation !== undefined) cancelAnimationFrame(chapterAnimation);
  chapterAnimation = undefined;
  chapterTitle = undefined;
}

function followChapterLink(event) {
  if (!story.hasAttribute('data-travel') || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const hash = event.currentTarget.hash;
  const chapter = chapters.get(hash);
  if (!chapter) return;
  event.preventDefault();
  const url = new URL(location.href);
  url.hash = hash;
  if (url.href !== location.href) history.pushState(null, '', url);
  animateChapter(chapter);
}

function replayChapter(event) {
  if (!story.hasAttribute('data-travel')) return;
  const chapter = chapters.get(event.currentTarget.dataset.replayChapter);
  if (chapter.marker === workMarker) {
    cancelChapterTravel();
    workTime = 0;
    workVisited = true;
    draw();
    setRunning(true);
    return;
  }
  const index = chapterMarkers.indexOf(chapter.marker);
  const start = chapterMarkers[index - 1]?.offsetTop ?? 0;
  scrollTo({ top: start, behavior: 'instant' });
  readTravelTarget();
  travel = travelTarget;
  animateChapter(chapter);
  requestFrame();
}

function animateChapter(chapter) {
  cancelChapterTravel();
  const destination = chapter.marker?.offsetTop ?? 0;
  const start = scrollY;
  const began = performance.now();
  const duration = Math.max(320, 1760 * Math.abs(destination - start) / Math.max(1, workMarker.offsetTop));
  const advance = (timestamp) => {
    chapterAnimation = undefined;
    const position = fade(timestamp, began, began + duration);
    scrollTo({ top: lerp(start, destination, position), behavior: 'instant' });
    if (position < 1 && destination !== start) chapterAnimation = requestAnimationFrame(advance);
    else {
      readTravelTarget();
      chapterTitle = chapter.title;
      requestFrame();
    }
  };
  chapterAnimation = requestAnimationFrame(advance);
}

function styleTravel(travel) {
  const compact = narrow.matches;
  if (travel === styledTravel && compact === styledCompact) return;
  styledTravel = travel;
  styledCompact = compact;
  const workProgress = Math.min(1, travel);
  const toolsProgress = T.MathUtils.clamp(travel - 1, 0, 1);
  const planProgress = Math.max(0, travel - 2);
  const arrived = fade(workProgress, .07, .27);
  const entered = fade(workProgress, .59, .79);
  const leftWork = fade(toolsProgress, .01, .30);
  const styles = {
    '--arrival-opacity': 1 - arrived,
    '--arrival-y': `${-64 * arrived}px`,
    '--work-wash': fade(workProgress, .45, .70) * (1 - leftWork),
    '--work-opacity': entered * (1 - leftWork),
    '--work-y': `${24 * (1 - entered) - 32 * leftWork}px`,
    '--work-session-opacity': (1 - .68 * leftWork) * (1 - fade(planProgress, .02, .20)),
    '--tools-chapter-opacity': 1 - fade(planProgress, .13, .50),
  };
  for (const [key, value] of Object.entries(styles)) hero.style.setProperty(key, value);
  arrivalCopy.inert = arrived > .72;
  work.inert = entered * (1 - leftWork) < .65;
  toolsChapter.inert = toolsProgress < .78 || planProgress > .21;
  planChapter.inert = planProgress < .77;
  showTools(toolsProgress);
  showPlan(planProgress);
  hero.dataset.travel = workProgress.toFixed(3);
  hero.dataset.tools = toolsProgress.toFixed(3);
  hero.dataset.plan = planProgress.toFixed(3);
}

function draw() {
  const animated = story.hasAttribute('data-travel');
  if (animated) styleTravel(travel);
  const workProgress = Math.min(1, travel);
  const poseTime = lerp(time, Math.max(time, settledArrivalTime), fade(workProgress, .035, .32));
  const sessionTime = !animated || still !== null || travel > 1.15 ? workDuration : workTime;
  showSession(sessionTime);
  playback.draw(poseTime, workProgress, Math.max(0, travel - 2), workProgress >= .71 ? sessionTime : -1);
  hero.dataset.time = time.toFixed(3);
}

function frame(timestamp) {
  animation = undefined;
  if (document.hidden) return;
  const elapsed = previousFrame === undefined ? 0 : (timestamp - previousFrame) / 1000;
  previousFrame = timestamp;
  if (running) time += Math.min(.12, elapsed);
  if (travel !== travelTarget) {
    // The wheel or bar can jump; the stage runs through the frames between them.
    const stepTime = Math.min(.04, elapsed || 1 / 120);
    const distance = travelTarget - travel;
    const speedLimit = travelRate * stepTime;
    const response = 1 - Math.exp(-stepTime / travelResponse);
    travel = Math.abs(distance) <= travelEpsilon
      ? travelTarget
      : travel + T.MathUtils.clamp(distance * response, -speedLimit, speedLimit);
  }
  if (travel < .68 || travel > 1.23) {
    workVisited = false;
    workTime = 0;
  }
  if ((workVisited ? travel >= .71 : travel >= .83) && travel <= 1.15) {
    workVisited = true;
    if (running && !result.open) workTime = Math.min(workDuration, workTime + Math.min(.12, elapsed));
  }
  needsDraw = false;
  draw();
  if (chapterTitle && travel === travelTarget) {
    chapterTitle.focus({ preventScroll: true });
    chapterTitle = undefined;
  }
  if (!running && travel === travelTarget) previousFrame = undefined;
  requestFrame();
}

function requestFrame() {
  if (animation === undefined && (running || needsDraw || travel !== travelTarget || chapterTitle) && !document.hidden) {
    animation = requestAnimationFrame(frame);
  }
}

function setRunning(value) {
  running = value;
  previousFrame = undefined;
  pause.dataset.paused = String(!running);
  const action = running ? 'Pausar movimento' : 'Resume Move';
  pause.setAttribute('aria-label', action);
  pause.title = action;
  if (animation !== undefined) cancelAnimationFrame(animation);
  animation = undefined;
  requestFrame();
}

function showPoster() {
  needsDraw = false;
  setRunning(false);
  setTravel(false);
  hero.dataset.render = 'poster';
  replay.disabled = pause.disabled = true;
}

try {
  const [renders] = await Promise.all([loadRenders(['lume']), crestImage.decode().catch(() => {})]);
  playback = createScene(renders);
  setTravel(true);
  const directChapter = chapters.get(location.hash);
  if (directChapter?.marker) {
    scrollTo({ top: directChapter.marker.offsetTop, behavior: 'instant' });
    readTravelTarget();
    travel = travelTarget;
  }
  playback.resize();
  draw();
  hero.dataset.render = 'live';
  replay.disabled = pause.disabled = false;
  setRunning(running);

  replay.addEventListener('click', () => {
    time = 0;
    draw();
    setRunning(true);
  });
  pause.addEventListener('click', () => setRunning(!running));
  window.addEventListener('scroll', () => {
    if (!story.hasAttribute('data-travel')) return;
    readTravelTarget();
    needsDraw = true;
    requestFrame();
  }, { passive: true });
  for (const link of hero.querySelectorAll('.chapter-link')) link.addEventListener('click', followChapterLink);
  for (const button of chapterReplays) button.addEventListener('click', replayChapter);
  window.addEventListener('wheel', cancelChapterTravel, { passive: true });
  window.addEventListener('touchstart', cancelChapterTravel, { passive: true });
  window.addEventListener('popstate', cancelChapterTravel);
  window.addEventListener('keydown', event => {
    if (['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End', 'Escape', ' '].includes(event.key)) cancelChapterTravel();
  });
  document.addEventListener('visibilitychange', () => {
    previousFrame = undefined;
    requestFrame();
  });
  new ResizeObserver(() => {
    if (hero.dataset.render !== 'live') return;
    playback.resize();
    readTravelTarget();
    draw();
    requestFrame();
  }).observe(stage);
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    showPoster();
  });
} catch (error) {
  showPoster();
  console.info('The opening is in static mode.', error.message);
}
