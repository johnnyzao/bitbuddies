import * as T from './vendor/three.module.js';
import { ceramic, panel } from './models.mjs';

const paneOutline = [];
const corners = [[.445, .42], [-.445, .42], [-.445, -.42], [.445, -.42]];
for (const [corner, [x, y]] of corners.entries()) {
  for (let step = 0; step <= 5; step++) {
    const angle = (corner + step / 5) * Math.PI / 2;
    paneOutline.push([x + .04 * Math.cos(angle), y + .066 * Math.sin(angle)]);
  }
}

const workWindowLayout = {
  label: {
    desktop: { position: [3.42, 2.97, -1.18], size: [1.13, .16, .060], face: [205, 29], yaw: .05, entry: [.18, -.37, -.44] },
    range: [.12, .37], color: 0xb7c1af, opacity: .85, edge: .20, portraitOffset: [-.72, .26], narrowOffset: [.08, .48],
  },
  plan: {
    desktop: { position: [3.51, 2.35, -1.12], size: [.99, .55, .087], face: [184, 103], yaw: -.12, entry: [.08, -.28, -.57] },
    range: [.29, .63], color: 0xa0aaa1, opacity: .89, edge: .65, portraitOffset: [-.32, .60], narrowOffset: [.34, .90],
  },
  history: {
    desktop: { position: [4.35, 2.37, -1.52], size: [.88, .47, .074], face: [176, 96], yaw: -.14, entry: [-.62, -.23, -.52] },
    mobile: { position: [1.84, 2.32, -.52], size: [.70, .34, .062], face: [151, 77], yaw: -.13, entry: [-.18, -.23, -.12] },
    range: [.37, .74], color: 0xb0b8a8, opacity: .86, edge: 1.44, portraitOffset: [-.40, .45], narrowOffset: [.42, 1.04],
  },
  terminal: {
    desktop: { position: [3.70, 1.91, -.03], size: [1.25, .60, .122], face: [225, 112], entry: [-.14, -.13, -.78] },
    mobile: { position: [1.88, 1.90, -.21], size: [.89, .49, .083], face: [182, 119], yaw: .12, entry: [-.08, -.12, -.24] },
    range: [.22, .53], color: 0x687e74, opacity: .98, edge: .27, portraitOffset: [-.55, .13], narrowOffset: [.72, .23],
  },
  file: {
    desktop: { position: [4.03, 1.48, -.22], size: [.68, .17, .056], face: [165, 38], yaw: .12, entry: [-.26, .23, -.40] },
    range: [.64, .87], color: 0xa1b3a6, opacity: .92, edge: .7, portraitOffset: [-.46, .18], narrowOffset: [.30, 0],
  },
};

function screenMatrix(clip, width, height, viewportHeight) {
  const right = width / 2;
  const middle = height - viewportHeight / 2;
  const halfHeight = viewportHeight / 2;
  const m = clip.elements;
  const origin = m[15];
  // The division by W gives the four HTML corners the same perspective of the WebGL face.
  const column = (i) => [
    right * (m[i] + m[i + 3]) / origin,
    (middle * m[i + 3] - halfHeight * m[i + 1]) / origin,
    0,
    m[i + 3] / origin,
  ];
  const values = [...column(0), ...column(4), 0, 0, 1, 0, ...column(12)];
  return `matrix3d(${values.map(value => Number(value.toFixed(9))).join(',')})`;
}

export function makeSessionWindows(scene, container, layoutByWindow = workWindowLayout, stationYaw = 0) {
  const orderByDepth = layoutByWindow === workWindowLayout;
  const windows = Array.from(container.querySelectorAll('[data-window]'), element => {
    const design = layoutByWindow[element.dataset.window];
    const frame = new T.Group();
    const material = ceramic(design.color, .29, .28);
    material.transparent = true;
    material.depthWrite = false;
    panel(frame, paneOutline, .124, .013, material);
    frame.visible = false;
    scene.add(frame);
    return { element, frame, material, design };
  });
  const cameraClip = new T.Matrix4();
  const front = new T.Matrix4();
  const combined = new T.Matrix4();
  const towardCamera = new T.Vector3();
  const normal = new T.Vector3();
  const viewPosition = new T.Vector3();
  const summaryColor = new T.Color(0xa1b3a6);
  let previous = '';
  let layoutPrevious = '';

  return (camera, travel, width, height, viewportHeight, compact, fileReveal = 1, summary = 0) => {
    const layout = `${width}/${height}/${compact}`;
    const state = `${travel}/${layout}/${viewportHeight}/${camera.position.x}/${camera.position.z}/${fileReveal}/${summary}`;
    if (state === previous) return;
    previous = state;
    container.style.setProperty('--window-view-top', `${height - viewportHeight}px`);
    cameraClip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const aspect = width / height;
    const desktopFit = T.MathUtils.smoothstep(aspect, .76, 1.48);
    const portrait = compact ? 0 : 1 - desktopFit;
    const depthInset = orderByDepth && !compact ? 1 - T.MathUtils.smoothstep(aspect, 1.35, 1.53) : 0;
    const mobileInset = .27 * (1 - T.MathUtils.smoothstep(aspect, .36, .46));
    const edgeAllowance = Math.max(0, 1.60 - aspect);
    for (const { element, frame, material, design } of windows) {
      const size = compact ? design.mobile : design.desktop;
      const name = element.dataset.window;
      const shown = size ? T.MathUtils.smoothstep(travel, ...design.range) * (name === 'file' ? fileReveal : 1) : 0;
      frame.visible = shown > 0;
      if (!frame.visible) element.style.setProperty('--window-opacity', 0);
      if (!size) continue;
      const [pixelsWide, pixelsHigh] = size.face;
      if (layout !== layoutPrevious) {
        element.style.setProperty('--window-width', `${pixelsWide}px`);
        element.style.setProperty('--window-height', `${pixelsHigh}px`);
      }
      if (!frame.visible) continue;

      const settling = 1 - shown;
      const [x, y, z] = size.position;
      const [w, h, d] = size.size;
      const fit = compact ? 1 : T.MathUtils.lerp(.76, 1, desktopFit);
      const scale = fit * T.MathUtils.lerp(.91, 1, shown);
      const left = compact ? mobileInset : edgeAllowance * (design.edge ?? 0);
      const [portraitX = 0, portraitY = 0] = design.portraitOffset ?? [];
      const [narrowX = 0, narrowZ = 0] = design.narrowOffset ?? [];
      const [enterX, enterY, enterZ] = size.entry ?? [0, -.09, -Math.cos(stationYaw) * .16];
      const depthTravel = enterZ * (1 - .68 * depthInset);
      frame.position.set(x - left + portraitX * portrait + narrowX * depthInset + enterX * settling,
        y + portraitY * portrait + enterY * settling, z + narrowZ * depthInset + depthTravel * settling);
      if (name === 'terminal') {
        frame.position.y += .05 * summary;
        frame.position.z += .07 * summary;
        material.color.setHex(design.color).lerp(summaryColor, summary);
      }
      frame.rotation.set(-.06, stationYaw + (size.yaw ?? 0), 0, 'YXZ');
      frame.scale.set(w * scale, h * scale, d / .15);
      frame.updateMatrixWorld(true);
      towardCamera.subVectors(camera.position, frame.position).normalize();
      normal.set(0, 0, 1).applyQuaternion(frame.quaternion);
      const readable = T.MathUtils.smoothstep(normal.dot(towardCamera), .06, .23);
      element.style.setProperty('--window-opacity', shown * readable);
      // The HTML face uses a projective 2D matrix and needs the stage order.
      if (orderByDepth) {
        const depth = viewPosition.copy(frame.position).applyMatrix4(camera.matrixWorldInverse).z;
        element.style.zIndex = 10000 + Math.round(100 * depth);
      }
      material.opacity = shown * design.opacity * T.MathUtils.lerp(.40, 1, readable);
      const faceWidth = .934;
      const faceHeight = .916;
      front.set(
        faceWidth / pixelsWide, 0, 0, -faceWidth / 2,
        0, -faceHeight / pixelsHigh, 0, faceHeight / 2,
        0, 0, 1, .077,
        0, 0, 0, 1,
      );
      combined.copy(cameraClip).multiply(frame.matrixWorld).multiply(front);
      element.style.setProperty('--window-matrix', screenMatrix(combined, width, height, viewportHeight));
    }
    layoutPrevious = layout;
  };
}
