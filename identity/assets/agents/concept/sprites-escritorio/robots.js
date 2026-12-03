// Original Pixel art drawn on the BitBuddies grid from the six approved illustrations.
// The maps are pieces at rest. The point is transparent, including the inside of the platters.
// m/l/h: ceramic plans, s: thickness, o/j/t: contour, joint and metal,
// e/i/p: ivory, ocular surface and pupil, a/r: identity color and bass.
export const sprite = { width: 26, height: 28, footX: 13, footY: 25 };
export const directions = ["sul", "este", "norte", "oeste"];
export const stepMs = 96;
export const idleMs = 540;
export const walkFrames = 8;

// Photogram cadence. Original choreography for cast joints.
// Support and shoulder extension references: Universal LPC, body/body/male/sit
// and spellcast. The objects and all poses below were drawn on the BitBuddies grid.
export const gestureTiming = {
  wait: { frames: 4, duration: 380 },
  sleep: { frames: 3, duration: 760 },
  raise_hand: { frames: 4, duration: 220 },
  talk: { frames: 4, duration: 260 },
  read: { frames: 3, duration: 670 },
  stretch: { frames: 4, duration: 430 },
  game: { frames: 4, duration: 155 },
  play: { frames: 4, duration: 170 },
  rps: { frames: 3, duration: 180 },
  groom: { frames: 4, duration: 310 },
  cheer: { frames: 4, duration: 185 },
  laugh: { frames: 4, duration: 175 },
  sulk: { frames: 3, duration: 720 },
};

function rows(...lines) { return lines; }

export const robots = [
  {
    id: "bitbuddies", name: "BitBuddies", colors: ["#93552d", "#cf8538", "#efaf53", "#48404a", "#fff2c6", "#ffe1a0"],
    tones: ["#322b36", "#ffcc79", "#7c7880", "#ac7138", "#352b38"],
    hipY: 18, hips: 3, shoulder: 5, boot: 5, arm: 1, leg: 1, stride: 4,
    head: {
      sul: rows("...........oo.", "........oollo.", ".....oollllmo.", "..oolllmmmmmso", ".olmmmmmmiimso", "olmiimmmipimmo", "omipimmmiimmso", ".omiimmjmmmso.", "..osmmmmmsoo..", "....ooooo....."),
      este: rows(".......oo..", ".....oolmo.", "...oollmmo.", ".oollmmmso.", "olmmmmiimso", "omssmipimso", "osjsmmiimso", ".osssmmmso.", "..ooooooo.."),
      oeste: rows("......ooo..", "....oollmo.", "..oolllmmo.", ".olllmmmmm.", "olmmmmiimso", "ommsmipimso", "osjsmmiimso", ".osssmmmso.", "..ooooooo.."),
      norte: rows("..oo.........", "..oloo.......", ".olllloo.....", ".olmmllloo...", "osmmmmmmlloo.", "osmmmsmmmmmmo", ".osmmssssmmmo", "..osmmmmmmso.", "...ooooooo..."),
    },
    torso: {
      sul: rows(".ojjjjjo.", "ollllllmo", "ommaaaamo", ".omaaamo.", ".osmamso.", "..ommoo.."),
      este: rows(".ojjjo.", "olllmmo", "ommmmao", "osmmmao", ".osmmso", "..oooo."),
      oeste: rows(".ojjjo.", "omlllmo", "osmmmao", "osmmmao", ".osmllo", "..oooo."),
      norte: rows(".ojjjjjo.", "ollllllmo", "ommmmmmso", ".omjjmso.", ".osmmms..", "..ooooo.."),
    },
  },
  {
    id: "latina", name: "Latina", colors: ["#aa927b", "#ddc5a2", "#f4dfbf", "#384454", "#fff1d6", "#ce805a"],
    tones: ["#32303d", "#fff0cc", "#84929a", "#864b3b", "#2b2937"],
    hipY: 17, hips: 2, shoulder: 4, boot: 3, arm: 0, leg: 0, stride: 4,
    head: {
      sul: rows("...oooo...", "..olhllo..", ".ollllmmo.", "oamplmpmao", "ormmlmmmao", ".osmmmmso.", "...osso..."),
      este: rows("..ooo..", ".olllmo", "oarmmio", "orammpo", ".osmmmo", "..oooo."),
      oeste: rows("..oooo.", ".omllmo", "oammmlo", "orammpo", ".osmmmo", "..oooo."),
      norte: rows("..oooo..", ".olllmo.", "oammmmro", "orllmsro", ".osmmso.", "..oooo.."),
    },
    torso: {
      sul: rows(".oo......", "oljo.....", "olmjoo...", "ohlljmo..", ".olmljmo.", ".olmmljmo", "..osmmjjo", "...osmsao", "....oaroo"),
      este: rows(".ooo..", "oljo..", "olmjo.", "olmjo.", ".olmj.", ".olmjo", "..omjo", "..osao", "..oaro"),
      oeste: rows(".ooo..", "ojlo..", "ojlmo.", "ojmlo.", ".ojlmo", ".ojmmo", "..ojmo", "..oaso", "..oaro"),
      norte: rows("......oo.", ".....ojlo", "...oojmlo", "..omjllho", ".omjlmlo.", "omjlmmlo.", "ojjmmso..", "oasmso...", "ooroo...."),
    },
  },
  {
    id: "lume", name: "Lume", colors: ["#683651", "#a45572", "#c87b94", "#4b293e", "#ffebae", "#ffad43"],
    tones: ["#362438", "#e79baa", "#886077", "#c76335", "#271d2d"],
    hipY: 20, hips: 3, shoulder: 6, boot: 5, arm: 2, leg: 2, stride: 3,
    head: {
      sul: rows("..oooloo..", ".ollllmso.", "olssjjjjso", "omjijjijso", ".osjjjjso.", "..osssso.."),
      este: rows("..oooo..", ".ollmso.", "olmsjjso", "ommsjijo", ".osssjso", "..ooooo."),
      oeste: rows("..oooo..", ".omllmo.", "osmmsjmo", "osmsjijo", ".osssjso", "..ooooo."),
      norte: rows("..ooooo..", ".ollllso.", "olmmmmmso", "ommmmmmso", ".osmmmso.", "..ossso.."),
    },
    torso: {
      sul: rows("...oollloo...", ".oolllsmlmmo.", "olllmsjrsmmmo", "olmmmsraasmmo", "ommmmsaeasmso", "osmmmsraasmso", ".osmmmsarsso.", "..osmmrssso..", "...ossjsso..."),
      este: rows("..oolloo..", ".ollllmso.", "olmmmmmrmo", "olmmmmsrao", "ommmmmsaeo", "osmmmmsrao", ".osmmmsro.", "..ossmso..", "...oooo..."),
      oeste: rows("..oolloo..", ".omlllmso.", "ommmmllrmo", "ommmmlsrao", "osmmmmsaeo", "osmmmmsrao", ".osmmmsro.", "..ossmso..", "...oooo..."),
      norte: rows("...oollloo...", ".oolllllmmmo.", "ollllmmmmmmmo", "olmmmmmmsmmmo", "ommmmmmmsmmso", "osmmmmmmsmmso", ".osmmmmmsmso.", "..ossmmmsso..", "...ossssso..."),
    },
  },
  {
    id: "austral", name: "BitBuddies Austral", colors: ["#444e91", "#687ac2", "#a0b4ef", "#353c65", "#ffebbb", "#c8c8fa"],
    tones: ["#252c50", "#c0cdf9", "#788bc5", "#59629a", "#2c2a4e"],
    hipY: 17, hips: 2, shoulder: 5, boot: 3, arm: 0, leg: 0, stride: 4,
    head: {
      sul: rows("..oooooo..", ".ollmmmmo.", "olmsmmmsho", "omjijjisso", ".osmmmmso.", "..osssoo.."),
      este: rows("..oooo..", ".ollmmo.", "olmmmmso", "omsssjio", ".osmmso.", "..oooo.."),
      oeste: rows("..oooo..", ".omllmo.", "ommmllmo", "osjmsjio", ".osmmmo.", "..oooo.."),
      norte: rows("..oooooo..", ".ollmmmmo.", "olmmmmmmso", "ommsjsmsso", ".osmmmmso.", "..osssoo.."),
    },
    torso: {
      sul: rows("oooljjjjlooo", "oejs....sjeo", ".olm....mlo.", ".ols....smo.", "..olm..mmo..", "..oms..smo..", "...ol..mo...", "...oeooeo...", "....ojjo...."),
      este: rows("ooljjloo", "oej..jeo", ".om..mo.", ".ol..mo.", "..om.mo.", "..omso..", "...omo..", "...oeo..", "...ojo.."),
      oeste: rows("ooljjloo", "oej..jeo", ".os..mo.", ".om..lo.", "..om.lo.", "..ommo..", "...omo..", "...oeo..", "...ojo.."),
      norte: rows("ooolsssslooo", "oejs....sjeo", ".ols....smo.", ".olm....mmo.", "..ols..smo..", "..oms..smo..", "...om..mo...", "...oeooeo...", "....ojjo...."),
    },
  },
  {
    id: "dobra-solar", name: "Dobra Solar", colors: ["#815063", "#c47c7e", "#eda48f", "#573b51", "#ffdec0", "#eeb0a7"],
    tones: ["#402f43", "#ffbda3", "#a3818b", "#b97659", "#653455"],
    hipY: 19, hips: 3, shoulder: 6, boot: 6, arm: 2, leg: 2, stride: 3,
    head: {
      sul: rows("..ooooooo.", ".olllllamo", "olaaaaaamo", "omspmmpmao", "omrammamso", ".ossmmmso."),
      este: rows("..ooooo.", ".olllamo", "olmmaaao", "omssmpmo", "osmsmpmo", ".ossmso."),
      oeste: rows("..ooooo.", ".omllamo", "osmlaaao", "osmmmpmo", "osmmramo", ".osmmso."),
      norte: rows(".ooooooo..", "ollllllmo.", "ommmmlmmso", "ommmmsmmso", "osmmmsmsso", ".osssssoo."),
    },
    torso: {
      sul: rows("oollllllalloo", "olsmlllallmao", "ommslllaalmao", ".ommslammlmo.", "..ossoaooso..", "..oamrjsmmo..", ".oaamossmlmo.", "olaamosssmlmo", "oossoo.oossoo"),
      este: rows("oollllaao", "olmmmmamo", ".osmmalmo", "..osmmmo.", "..ojrjoo.", ".omamsoo.", ".olamsmmo", "oaaasmmso", "ossoooso."),
      oeste: rows("oommlllao", "osmmmlamo", ".osmmalmo", "..osmmmo.", "..ojrjoo.", ".omamsmo.", ".omamlmmo", "omaasmlmo", "ossoooso."),
      norte: rows("oallllllllloo", "omasmmmommmlo", ".osmmmsmmlmo.", "..osmmommso..", "..oosojosoo..", "..osmmomlmo..", ".ossmmommlmo.", "osmmmsosmmllo", "oossoo.oossoo"),
    },
  },
  {
    id: "arco", name: "Arco", colors: ["#32756f", "#64ad94", "#a2dfb7", "#354a50", "#fff0c1", "#e88e45"],
    tones: ["#263d46", "#c4efd0", "#8aa4a5", "#b96132", "#263b45"],
    hipY: 17, hips: 2, shoulder: 8, boot: 4, arm: 0, leg: 0, stride: 4,
    head: {
      sul: rows("......ooooooo......", "....oolhhlllmoo....", "...ollollllmolllo..", "..ollllommmolllmmo.", ".ollmmlsoooslmmmmo.", "olmmmsjiieijsmmmmso", "ommmssjpiipjssmmmso", "osmsso.oeeo.ossmso.", ".osso..ommo..osso..", "..oo....oo....oo..."),
      este: rows("....oooooo....", "..oollllmmoo..", ".ollllommmmmo.", "ollllmmolmmmo.", "olmmmmmsolmmso", "ommmmmssjiiiso", "osmmmssojpijso", ".osmsso.oiimo.", "..osso...oso..", "...oo........."),
      oeste: rows("....oooooo....", "..oommmmlloo..", ".ommmmollllmo.", "osmmmmmolllmo.", "osmmmmmsohllmo", "osmmmmmsjiiimo", "osmmmssojpijmo", ".osmsso.oiimo.", "..osso...oso..", "...oo........."),
      norte: rows("......ooooooo......", "....oolhhlllmoo....", "..oollollllmolllo..", ".olllllommmolllmmo.", ".olmmmmsommslmmmmo.", "olmmmmmsoossmmmmmso", "ommmmsssooossmmmmso", ".osmsso.ojo.ossmso.", "..osso..oso..osso..", "...oo....o....oo..."),
    },
    torso: {
      sul: rows(".olmo.", "olllmo", ".ommo.", ".osso.", ".ojjo."),
      este: rows(".omo.", "olmmo", ".osmo", ".osso", ".ojjo"),
      oeste: rows(".omo.", "omlmo", ".omlo", ".osmo", ".ojjo"),
      norte: rows(".osmo.", "ommmso", ".osso.", ".ojjo.", ".ojjo."),
    },
  },
];

// The eight phases start from the first atlas: contact, absorption,
// The back foot doesn't go up until after the weight change.
const advance = [4, 2, 0, -2, -4, -2, 0, 2];
const lift = [0, 0, 0, 0, 0, 2, 3, 2];
const settle = [0, 1, 0, 0, 0, 1, 0, 0];
const characters = robots.map(robot => {
  const [s, m, l, j, e, a] = robot.colors;
  const [o, h, t, r, p] = robot.tones;
  return { ...robot, ink: { o, s, m, l, j, e, a, h, t, r, p, i: e } };
});

function stamp(ctx, colors, design, x, y, blink = false) {
  for (let dy = 0; dy < design.length; dy++) {
    const row = design[dy];
    for (let dx = 0; dx < row.length; dx++) {
      const mark = row[dx];
      if (mark === ".") continue;
      const lid = blink && (mark === "p" || mark === "i");
      ctx.fillStyle = colors[lid ? (mark === "p" ? "j" : "s") : mark];
      ctx.fillRect(x + dx, y + dy, 1, 1);
    }
  }
}

export function drawRobotPortrait(canvas, robotIndex, maxScale = Infinity) {
  const robot = characters[robotIndex];
  const head = robot.head.sul;
  const context = canvas.getContext('2d');
  const width = Math.max(...head.map(row => row.length));
  const scale = Math.max(1, Math.min(maxScale, Math.floor(Math.min(
    (canvas.width - 2) / width, (canvas.height - 2) / head.length,
  ))));
  const left = Math.floor((canvas.width - width * scale) / 2);
  const top = Math.floor((canvas.height - head.length * scale) / 2);
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.save();
  context.translate(left, top);
  context.scale(scale, scale);
  stamp(context, robot.ink, head, 0, 0);
  context.restore();
}

function line(ctx, color, a, b, width = 1) {
  const steps = Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), 1);
  ctx.fillStyle = color;
  for (let i = 0; i <= steps; i++) {
    const x = Math.round(a[0] + (b[0] - a[0]) * i / steps);
    const y = Math.round(a[1] + (b[1] - a[1]) * i / steps);
    ctx.fillRect(x - Math.floor(width / 2), y, width, 1);
  }
}

function lerpPoint(a, b, t) {
  return [Math.round(a[0] + (b[0] - a[0]) * t), Math.round(a[1] + (b[1] - a[1]) * t)];
}

function bar(ctx, ink, a, b, gauge, far) {
  line(ctx, ink.o, a, b, gauge + 2);
  line(ctx, far ? ink.s : ink.m, a, b, gauge);
  if (!far && gauge > 1) {
    const start = [a[0] - 1, a[1]];
    const end = lerpPoint(start, [b[0] - 1, b[1]], 0.6);
    line(ctx, ink.l, start, end);
  }
}

const boots = {
  bitbuddies: { front: rows(".lmo.", "lmmmo", "ossoo"), side: rows(".lmo..", "olmmmo", ".ossso") },
  latina: { front: rows(".a.", "lmo", "oso"), side: rows(".a...", ".lmso", ".osso") },
  lume: { front: rows(".lmmo", "lmmms", "ossoo"), side: rows(".lmmo.", "lmmmms", "osssso") },
  austral: { front: rows(".mo", "lmo", "oso"), side: rows(".mo..", ".lmmo", ".osso") },
  "dobra-solar": { front: rows(".mmms.", "olmmms", "osjjso"), side: rows(".mmms..", "olmmmms", "osjjsso") },
  arco: { front: rows(".mo.", "aaao", "orro"), side: rows(".mo..", ".aaao", "orrro") },
};

// Deslocamentos do tronco e do capacete, medidos a partir da anca fixa.
// The hand describes the great arch; these small accents preserve the proportions.
function upperBody(action, f, side) {
  let lean = 0, torsoDrop = 0, nod = 0, look = 0;
  switch (action) {
    case "wait": lean = -1; look = Number(f === 2); break;
    case "sleep": lean = 1; torsoDrop = 1; nod = [1, 2, 1][f]; look = [1, 1, 0][f]; break;
    case "raise_hand": look = Number(f === 2); break;
    case "talk": lean = Number(f === 1); look = [0, 1, 0, -1][f]; break;
    case "read": lean = 1; nod = 1; look = [-1, 0, 1][f]; break;
    case "stretch": torsoDrop = [0, -1, -1, 0][f]; look = [0, -1, -1, 0][f]; break;
    case "game": lean = 1; nod = Number(f === 1); look = Number(f === 3); break;
    case "play": lean = [-1, -1, 1, 1][f]; look = [0, -1, 1, 0][f]; break;
    case "rps": nod = Number(f === 1); break;
    case "groom": look = [0, 1, 1, 0][f]; break;
    case "cheer": torsoDrop = [1, 0, -1, 0][f]; break;
    case "laugh": lean = [1, 0, 1, -1][f]; nod = [1, 0, 2, 0][f]; break;
    case "sulk": torsoDrop = 1; nod = [1, 2, 2][f]; look = [-1, -1, 0][f]; break;
  }
  return { lean: side ? lean : 0, torsoDrop, nod, look };
}

function pose(robot, direction, action, frame, seated, held = null) {
  const side = direction === "este" || direction === "oeste";
  const back = direction === "norte";
  const walk = !seated && action === "walk";
  const work = action === "work";
  const social = Object.hasOwn(gestureTiming, action);
  const gesture = social || action === "use" || action === "drink" ? action : null;
  const phases = social ? gestureTiming[action].frames : walk ? 8 : work || gesture ? 4 : 3;
  const phase = frame % phases;
  const body = social ? upperBody(action, phase, side) : null;
  const depth = seated ? 19 : robot.hipY + (walk ? settle[phase] : 0);
  const torsoMap = robot.torso[direction] ?? robot.torso.este;
  const headMap = robot.head[direction] ?? robot.head.este;
  const torsoY = depth - torsoMap.length + 1 + (body?.torsoDrop ?? 0);
  const center = 13;
  const lean = side && work ? 1 : body?.lean ?? 0;
  const torsoX = center + lean - Math.floor(torsoMap[0].length / 2);
  const neck = robot.id === "bitbuddies" || robot.id === "latina" ? -1 : robot.id === "arco" || robot.id === "lume" ? 2 : 0;
  const headRest = torsoY - headMap.length + neck;
  const headY = social ? Math.max(0, headRest + body.nod) : headRest + Number(work && phase === 2) + Number(!walk && !work && !gesture && phase === 1);
  const headX = center + (body?.look ?? 0) + (side ? lean + 1 : 0) - Math.floor(headMap[0].length / 2);
  const legs = [-1, 1].map((sign, i) => {
    const legPhase = (phase + 4 * i) % 8;
    const stride = walk ? Math.round(advance[legPhase] * robot.stride / 4) : 0;
    const raise = walk ? lift[legPhase] : 0;
    const far = side && i === 0;
    const hipX = center + sign * (side ? 1 : robot.hips);
    const hip = [hipX, depth - 1];
    const planted = !seated && (!walk || legPhase <= 4);
    const height = side || !walk ? 0 : Math.round((4 - (back ? -1 : 1) * advance[legPhase]) / 2);
    const footY = seated ? (back ? 20 : 25 - Number(far)) : 25 - height - raise;
    const footX = side ? (seated ? center + (far ? 2 : 5) : hipX + stride) : hipX + sign * (seated ? 2 : 1);
    const ankle = [footX, footY - 2];
    let knee = lerpPoint(hip, ankle, 0.48);
    if (seated) {
      knee = [side ? footX + 1 : hipX + sign * 3, depth + (back ? -1 : 0)];
    } else if (side) {
      knee[0] += 1 + Math.ceil(raise / 2);
      knee[1] -= Number(raise > 0);
    } else {
      knee[0] += (walk && raise > 0 ? 1 : 0) * sign;
    }
    const bootMap = boots[robot.id][side ? "side" : "front"];
    const bootLeft = footX - (side ? 1 : Math.floor(bootMap[0].length / 2));
    return { hip, knee, ankle, far, sign, planted, visible: !(back && seated),
      bootMap, bootLeft, footX: bootLeft + Math.floor(bootMap[0].length / 2), footY };
  });
  return { side, back, walk, work, gesture, social, held, phase, seated, center, depth, torsoMap, headMap,
    torsoX, torsoY, headX, headY, legs, lean, west: direction === "oeste" };
}

export function poseContacts(robotIndex, direction, action, frame, seated = false) {
  const p = pose(characters[robotIndex], direction, action, frame, seated);
  return {
    feet: p.legs.map(leg => ({
      x: p.west ? sprite.width - 1 - leg.footX : leg.footX, y: leg.footY,
      planted: leg.planted, visible: leg.visible,
    })),
    seat: seated ? { x: p.west ? sprite.width - 1 - p.center : p.center, y: p.depth } : null,
  };
}

function paintLeg(ctx, robot, leg) {
  const { ink } = robot;
  const { hip, knee, ankle, far, bootMap, bootLeft, footY } = leg;
  bar(ctx, ink, hip, knee, robot.leg === 2 ? 3 : 1, far);
  if (!leg.visible) {
    // On the back, the seat hides the shins and leaves ? seen the sides of the knees.
    const folded = [knee[0] - leg.sign, knee[1] + 1];
    bar(ctx, ink, knee, folded, robot.leg === 2 ? 2 : 1, false);
    line(ctx, ink.t, knee, knee);
    return;
  }
  bar(ctx, ink, knee, ankle, robot.leg === 0 ? 1 : 2, far);
  const collar = robot.id === "latina" ? ink.a : ink.j;
  line(ctx, ink.o, knee, knee, robot.leg === 2 ? 4 : 3);
  line(ctx, far ? ink.s : collar, knee, knee, robot.leg === 2 ? 2 : 1);
  if (!far && robot.leg === 1) line(ctx, ink.t, [knee[0] - 1, knee[1]], [knee[0] - 1, knee[1]]);
  const bootInk = far ? { ...ink, l: ink.m, m: ink.s, a: ink.r } : ink;
  stamp(ctx, bootInk, bootMap, bootLeft, footY - bootMap.length + 1);
}

const gauntlets = {
  bitbuddies: rows(".lm", "lmm", "osj"),
  latina: rows("mo", "sj"),
  lume: rows("llms", "mmms", "sjjo", ".oo."),
  austral: rows("lm.", "mms", ".jo"),
  "dobra-solar": rows(".lls", "lmms", "jjso", ".oo."),
  arco: rows(".ao", "aaa", "ror"),
};

const press = [0, 2, 3, 1];
const sip = [0, 1, 3, 1];

function gestureHand(p, shoulder) {
  if (p.gesture === "use") {
    const reach = press[p.phase];
    if (p.side) return [p.center + 7 + reach, shoulder[1] + 4 - Number(reach > 1)];
    if (p.back) return [shoulder[0] + 2 + Number(reach > 1), shoulder[1] - reach];
    return [shoulder[0] - 1 + Number(reach > 1), shoulder[1] + 4 + reach];
  }
  const lift = sip[p.phase] / 3;
  const rest = [p.side ? p.center + 6 : shoulder[0], p.depth - 3];
  const mouth = [p.side ? p.headX + p.headMap[0].length - 1 : p.back ? Math.min(21, shoulder[0] + 3) : p.center + 2,
    p.headY + p.headMap.length + 1];
  return lerpPoint(rest, mouth, lift);
}

const signs = new Set(["rock", "paper", "scissors"]);
const wideItems = new Set(["book", "papers", "box", "laptop", "controller"]);

function socialArm(robot, p, sign, shoulder) {
  const { side, back, center: c, depth: hip, phase: f, held } = p;
  const far = side && sign < 0;
  const active = sign === 1;
  const [sx, sy] = shoulder;
  const reach = (amount) => c + sign * amount;
  const chest = p.torsoY + Math.ceil(p.torsoMap.length / 2);
  const crown = p.headY;
  const chin = crown + p.headMap.length - 1;
  const cheek = p.headX + p.headMap[0].length - 1;
  const outside = Math.min(10, robot.shoulder + 3);
  const bend = (ex, ey, hx, hy) => ({
    shoulder, elbow: [ex, ey], hand: [hx, Math.max(2, hy)], far,
  });
  switch (p.gesture) {
    case "wait": {
      if (held === "popcorn") {
        // One tweezers holds the bucket and the other picks up a grain and takes it to the mouth.
        if (active) return bend(side ? sx : reach(outside), hip - 1, side ? 17 : back ? 19 : 15, chest + 2);
        const hx = side ? [17, 19, cheek, 19][f] : back ? [18, 20, 20, 19][f] : [13, 14, c, 14][f];
        return bend(side ? c + 3 : reach(outside), chest + 2, hx, [chest, chest - 1, chin, chest - 1][f]);
      }
      const tap = Number(f === 1 && active);
      return bend(side ? sx : reach(outside), chest + 2 - tap,
        side ? c + (far ? 3 : 5) : back ? reach(robot.shoulder) : c - sign * 2,
        chest + Number(!active) - tap);
    }
    case "sleep":
      return bend(side ? sx - 1 : reach(robot.shoulder + 1), hip,
        side ? c + (far ? 4 : 3) : reach(back ? robot.shoulder : 2), hip + Number(f === 1) - Number(far));
    case "raise_hand":
      if (active) return bend(side ? c + 4 : reach(outside), sy - 2,
        side ? [20, 21, 19, 18][f] : [21, 23, 21, 20][f], crown + [3, 2, 1, 2][f]);
      break;
    case "talk": {
      const beat = (f + (active ? 0 : 2)) % 4;
      const ext = [4, 8, 6, 3][beat];
      return bend(side ? sx + 1 : reach(robot.shoulder + 1), chest + 2,
        side ? c + ext : reach(back ? Math.min(10, ext + 2) : ext), chest + [2, -2, -1, 2][beat]);
    }
    case "read":
      return bend(side ? sx : reach(robot.shoulder + 1), hip,
        side ? c + (far ? 7 : 5) : back ? reach(robot.shoulder + 1) : reach(3),
        chest + 2 - Number(f === 2 && active));
    case "stretch":
      return bend(side ? c + sign * 5 : reach(outside), sy - [2, 4, 5, 3][f],
        c + sign * [4, 2, 1, 3][f] + Number(side), Math.max(2, crown + [3, 0, -1, 1][f]));
    case "game":
      return bend(side ? sx + Number(far) : reach(robot.shoulder + 1), chest + 3,
        side ? c + (far ? 7 : 4) : back ? reach(robot.shoulder + 1) : reach(3),
        chest + 2 - Number(f === (active ? 1 : 3)));
    case "play":
      if (active) return bend(side ? [10, 9, 17, 15][f] : [21, 22, 18, 19][f], chest + [0, -2, 1, 2][f],
        side ? [11, 9, 21, 19][f] : back ? [20, 21, 17, 19][f] : [20, 21, 12, 15][f],
        chest + [1, -2, 2, 3][f]);
      return bend(side ? sx - 1 : reach(outside - 2), chest + 2, side ? [16, 18, 9, 12][f] : reach([5, 4, 9, 7][f]), hip - 2);
    case "rps":
      if (active) {
        if (signs.has(held)) return bend(side ? 17 : 20, chest + 2, side ? 20 : back ? 21 : 18, chest + [1, 0, 1][f]);
        return bend(side ? 17 : 21, chest + 1, side ? 19 : 20, chest + [-4, 1, -1][f]);
      }
      break;
    case "groom":
      if (active) {
        const brushing = held !== "lipstick";
        const edge = Math.min(21, cheek);
        const stroke = back ? [0, 0, 1, 1][f] : [0, 1, 3, 1][f];
        const hx = brushing ? edge - stroke : back ? edge : side ? cheek : c + 2;
        const hy = brushing ? crown + [5, 4, 3, 4][f] : chin + [1, 0, -1, 0][f];
        return bend(side ? Math.min(23, cheek + 1) : 22, chest - 1, hx, hy);
      }
      break;
    case "cheer":
      return bend(c + sign * (side ? 5 : outside), sy - [0, 2, 4, 2][f],
        c + sign * [7, 9, 10, 8][f], crown + [6, 3, 1, 3][f] + Number(far));
    case "laugh":
      if (active) return bend(side ? sx : reach(outside), hip - 1, side ? 17 : back ? sx : c - 1, chest + [1, 2, 0, 2][f]);
      return bend(side ? sx - 2 : reach(outside), hip - 1,
        side ? c + 2 : reach(robot.shoulder - 1), hip + [1, 2, -1, 2][f]);
    case "sulk":
      return bend(side ? sx - 1 : reach(robot.shoulder + 1), chest + 3,
        side ? sx + Number(f === 2) : reach(robot.shoulder), hip + 3 - Number(f === 0 && active));
  }
  return null;
}

function carryingArm(robot, p, sign, shoulder) {
  const { held, side, back, center: c, phase: f, depth: hip } = p;
  const wide = wideItems.has(held);
  if (!wide && sign < 0) return null;
  const far = side && sign < 0;
  const stride = p.walk ? Math.round(advance[f] / 3) : 0;
  const bob = Number(p.walk && (f === 1 || f === 5));
  const wrist = side ? c + (far ? 7 : 4) + (wide ? 0 : stride)
    : c + sign * (back ? Math.min(9, robot.shoulder + 2) : wide ? 3 : 6);
  const y = hip - (wide ? 2 : 0) - Number(far) - bob;
  return { shoulder, elbow: [side ? shoulder[0] : shoulder[0] + sign, y + 1], hand: [wrist, y], far };
}

function armPoints(robot, p, sign) {
  const { center, side, back, torsoY, depth, phase, walk, work, seated } = p;
  const far = side && sign < 0;
  const legPhase = (phase + (sign < 0 ? 0 : 4)) % 8;
  const swing = walk ? advance[legPhase] : 0;
  const tap = work && phase === (sign < 0 ? 1 : 3);
  const asym = robot.id === "latina" ? sign * (back ? -1 : 1) : 0;
  const arc = robot.id === "arco";
  const shoulderY = (arc ? p.headY + 7 : torsoY + 1) + (side ? 0 : asym);
  const shoulderX = center + (side ? p.lean + (far ? 2 : -2) : sign * robot.shoulder);
  const shoulder = [shoulderX, shoulderY];
  const span = robot.arm === 0 ? 1 : 2;
  if (p.social) {
    const arm = socialArm(robot, p, sign, shoulder);
    if (arm) return arm;
  } else if (p.gesture && sign === 1) {
    const hand = gestureHand(p, shoulder);
    const elbow = lerpPoint(shoulder, hand, 0.46);
    elbow[0] += side ? 0 : span;
    elbow[1] += 2;
    return { shoulder, elbow, hand, far };
  } else if (p.held && p.held !== "coffee" && p.held !== "water") {
    const arm = carryingArm(robot, p, sign, shoulder);
    if (arm) return arm;
  }
  let elbow, hand;
  if (side) {
    const dx = -Math.round(swing * (robot.arm === 2 ? 0.65 : 0.9));
    const restX = arc ? shoulderX + 1 : shoulderX;
    const handY = work ? depth - 3 - Number(!tap) - Number(far)
      : seated ? depth + 1 - Number(far) : depth + 1 - Number(far) - Math.round(Math.abs(dx) / 3);
    hand = [work ? center + (far ? 4 : 7) + Number(tap) : seated ? center + (far ? 2 : 4) : restX + dx + 1, handY];
    elbow = [work || seated ? shoulderX : shoulderX - 1 + Math.round(dx / 3),
      Math.round((shoulderY + handY) / 2) + (work || seated ? 2 : 1)];
  } else {
    const inside = work || seated;
    const handX = center + sign * (inside ? (back ? robot.shoulder + 1 : Math.max(2, robot.shoulder - 2)) : robot.shoulder + span);
    const handY = work ? torsoY + (back ? -1 : 3) + Number(tap)
      : seated ? depth + (back ? -3 : 1) : depth + Math.round((back ? -swing : swing) / 2);
    elbow = [shoulderX + sign * span, Math.round((shoulderY + handY) / 2) + Number(inside)];
    hand = [handX, handY];
  }
  if (!walk && !work && phase === 2 && sign === 1) hand[1] -= 1;
  return { shoulder, elbow, hand, far };
}

const cup = rows(".oooo.", ".occio", ".oiioo", ".oiio.", "..oo..");
const glass = rows(".oooo", ".ohoo", ".ohia", ".ohio", "..oo.");
const drinkInk = { o: "#283a4a", c: "#995932", i: "#fff2d0", h: "#87c9d4", a: "#4c879f" };

// The wide objects have raised, profile and verse. The origin of each matrix is
// indicated by the pick-up point, measured in the matrix itself from the top corner.
const objectInk = {
  o: "#142d42", t: "#39586a", b: "#21506c", h: "#91b3c1", w: "#fff5e8",
  i: "#d1e0e7", c: "#a9defe", a: "#ffd16d", d: "#bd792b", r: "#c6595b", g: "#4d9465",
};
const grip = (x, y, ...pixels) => ({ x, y, pixels });
const props = {
  papers: {
    front: grip(7, 4, "..oooooo.", ".owwwwwio", "owhtthwio", "owwwwiwio", "owhthwio.", ".oiiiio..", "..oooo..."),
    side: grip(1, 4, "..ooo", ".owio", ".owio", "owio.", "owio.", ".oo.."),
    back: grip(4, 4, ".ooooo.", "owwtiio", "owwwiio", "owtiio.", "owwwio.", ".oooo.."),
  },
  laptop: {
    front: grip(7, 5, ".ooooooo.", ".ohhhhto.", ".otthtto.", ".ottttto.", ".obbbbbo.", "ohhhhhhto", ".ooooooo."),
    side: grip(1, 5, ".....oo", ".....co", "....oco", "....oo.", "....to.", "ohhhho.", ".oooo.."),
    back: grip(4, 5, ".ooooooo", ".obcccco", ".occccho", ".ochhhbo", ".obbbbbo", "ohhhhtto", ".oooooo."),
  },
  book: {
    front: grip(7, 4, "owwo.owwo", "ogwwowwgo", "ogggbgggo", "ogggbgggo", "ogggbgggo", ".ooobooo."),
    side: grip(1, 4, "...oo.", ".owwgo", "owiggo", "owiggo", "oggggo", ".oooo."),
    back: grip(4, 4, "owwo.owo", "owiwowwo", "owiwowto", "owiwowwo", "ogigoggo", ".oooboo."),
  },
  box: {
    front: grip(7, 4, "..oooooo.", ".odaaaddo", "odddaaddo", "oaaaaddto", "oddddddto", "oddddddto", ".ooooooo."),
    side: grip(1, 4, "..ooooo", ".odaado", "odaaado", "odddato", "oddddto", ".ooooto"),
    back: grip(4, 4, ".oooooo.", "odaaaddo", "oddaaddo", "odddadto", "oddddtoo", ".oooooo."),
  },
  controller: {
    front: grip(6, 2, ".oooooo.", "otthhtto", "ohihtrto", "ottootoo", ".oo..oo."),
    side: grip(1, 2, "..oooo.", ".ohhtro", "othttoo", ".oooo.."),
    back: grip(3, 2, ".ooooo.", "ottttto", "ohtthto", ".oo.oo."),
  },
  popcorn: { front: grip(4, 5, "..wa.a.", ".wwawwo", "owawawo", "orrwrro", ".rwwro.", ".rwrro.", "..ooo..") },
  paddle: {
    front: grip(2, 6, "..oo..", ".orro.", "orraro", "orrdro", ".orro.", "..od..", "..do.."),
    strike: grip(0, 3, "...ooo.", "..orrro", ".odrrro", "ddorrro", "...ooo."),
  },
  phone: { front: grip(2, 5, ".ooo", "obco", "occo", "occo", "ohho", "obto", ".oo.") },
  lipstick: { front: grip(1, 4, ".r.", ".ro", ".do", "oho", "oto", ".oo") },
  comb: {
    front: grip(4, 2, "oooooo", "ohhhho", "otot.o", ".t.t.."),
    back: grip(1, 2, "oooooo", "ohhhho", "o.toto", "..t.t."),
  },
  // The three choices are articulated fingers of the robot itself.
  rock: { front: grip(1, 2, ".ooo.", "olhmo", "ommso", ".ojo.") },
  paper: { front: grip(1, 3, "..ll..", ".llhlo", "omhllo", "ommmmo", ".osso.") },
  scissors: { front: grip(1, 4, "..l..l", "..mo.m", "..lolo", ".olmmo", ".omso.", "..oo..") },
};

function heldArt(robot, p) {
  if (!p.held) return null;
  if (p.held === "coffee" || p.held === "water") {
    return { x: 1, y: 4, pixels: p.held === "water" ? glass : cup, ink: drinkInk };
  }
  const views = props[p.held];
  if (!views) return null;
  const view = p.held === "paddle" && p.gesture === "play" && p.phase === 2 ? views.strike
    : (p.side ? views.side : p.back ? views.back : views.front) ?? views.front;
  return { ...view, ink: signs.has(p.held) ? robot.ink : objectInk };
}

function paintArm(ctx, robot, p, sign, item = null, foreground = false) {
  const { ink } = robot;
  const { shoulder, elbow, hand, far } = armPoints(robot, p, sign);
  if (item && (p.social || !p.gesture || item.ink !== drinkInk)) {
    hand[0] = Math.max(item.x, Math.min(sprite.width - item.pixels[0].length + item.x, hand[0]));
    hand[1] = Math.max(item.y, Math.min(sprite.height - item.pixels.length + item.y, hand[1]));
  }
  const heavy = robot.arm === 2;
  const slim = robot.arm === 0;
  const armInk = far ? { ...ink, l: ink.m, m: ink.s, a: ink.r } : ink;
  if (!foreground) bar(ctx, armInk, shoulder, elbow, heavy ? 3 : 1, far);
  bar(ctx, armInk, elbow, hand, slim ? 1 : 2, far);
  const cap = heavy ? rows(".llo", "lmms", "osso") : rows("lm", "sj");
  if (!foreground) stamp(ctx, armInk, cap, shoulder[0] - (heavy ? 2 : 1), shoulder[1] - 1);
  line(ctx, ink.o, elbow, elbow, heavy ? 4 : 3);
  line(ctx, far ? ink.s : robot.id === "latina" ? ink.a : ink.t, elbow, elbow, heavy ? 2 : 1);
  const mitt = gauntlets[robot.id];
  stamp(ctx, armInk, mitt, hand[0] - Math.floor(mitt[0].length / 2), hand[1] - 1);
  if (item) {
    stamp(ctx, item.ink, item.pixels, hand[0] - item.x, hand[1] - item.y);
  }
  if (p.gesture === "wait" && p.held === "popcorn" && sign < 0 && p.phase === 2 && !p.back) {
    line(ctx, objectInk.a, [hand[0] + 1, hand[1] - 1], [hand[0] + 1, hand[1] - 1], 2);
  }
}

function renderPose(ctx, robot, direction, action, frame, seated = false, held = null) {
  const p = pose(robot, direction, action, frame, seated, held === "none" ? null : held);
  const item = heldArt(robot, p);
  const { ink } = robot;
  if (p.west) {
    ctx.translate(sprite.width, 0);
    ctx.scale(-1, 1);
  }
  if (robot.id === "latina" && !p.side) {
    const low = p.back ? -1 : 1;
    const axle = [p.center + 4 * low, p.torsoY + 2];
    bar(ctx, ink, axle, [p.center - low, p.torsoY + 2], 1, true);
  }
  if (p.side) paintArm(ctx, robot, p, -1);
  const legs = p.side ? p.legs : [...p.legs].sort((a, b) => a.footY - b.footY);
  for (const leg of legs) paintLeg(ctx, robot, leg);
  const frontHands = !p.back && (p.work || p.seated || p.gesture || item);
  if (!p.side && !frontHands) {
    paintArm(ctx, robot, p, -1);
    paintArm(ctx, robot, p, 1, item);
  }
  // The neck articulates the helmet and chest, even when the look rises.
  const neck = [p.center + p.lean, p.torsoY + (robot.id === "latina" ? 0 : -1)];
  line(ctx, ink.j, [neck[0], p.headY + p.headMap.length - 2], neck, 3);
  stamp(ctx, ink, p.torsoMap, p.torsoX, p.torsoY);
  if (frontHands && !p.side) paintArm(ctx, robot, p, -1);
  if (p.side || frontHands) paintArm(ctx, robot, p, 1, item);
  const blink = action === "sleep" || (action === "idle" || action === "laugh" || action === "sulk") && p.phase === 2;
  stamp(ctx, ink, p.headMap, p.headX, p.headY, blink);
  // Face and profile, the tweezers can go in front of the shell.
  // The back tweezers remain hidden in the lateral view.
  if (!p.back && (action === "stretch" || action === "cheer") && !p.side) paintArm(ctx, robot, p, -1, null, true);
  if (!p.back && (action === "groom" || action === "raise_hand" || action === "stretch" || action === "cheer" || action === "rps" || action === "play")) {
    paintArm(ctx, robot, p, 1, item, true);
  }
  if (action === "wait" && p.held === "popcorn" && p.phase === 2 && !p.back) paintArm(ctx, robot, p, -1, null, true);
}

export function drawRobotPose(ctx, robotIndex, direction, action, frame, seated, held = null) {
  ctx.save();
  renderPose(ctx, characters[robotIndex], direction, action, frame, seated, held);
  ctx.restore();
}

export function drawSeatedRobot(ctx, robotIndex, direction, action, frame) {
  drawRobotPose(ctx, robotIndex, direction, action, frame, true, null);
}

export function createSpriteAtlas({ work = false } = {}) {
  const columns = walkFrames + 3 + (work ? 4 : 0);
  const canvas = document.createElement("canvas");
  canvas.width = sprite.width * columns;
  canvas.height = sprite.height * directions.length * robots.length;
  const ctx = canvas.getContext("2d");
  characters.forEach((robot, index) => directions.forEach((direction, dir) => {
    for (let col = 0; col < columns; col++) {
      const action = col < walkFrames ? "walk" : col < walkFrames + 3 ? "idle" : "work";
      const phase = action === "walk" ? col : col - walkFrames - (action === "work" ? 3 : 0);
      ctx.save();
      ctx.translate(col * sprite.width, (index * directions.length + dir) * sprite.height);
      renderPose(ctx, robot, direction, action, phase);
      ctx.restore();
    }
  }));
  return canvas;
}

export function drawRobot(ctx, atlas, robotIndex, direction, action, phase, x, y) {
  const col = action === "walk" ? phase % walkFrames : action === "work" ? walkFrames + 3 + phase % 4 : walkFrames + phase % 3;
  const row = robotIndex * directions.length + directions.indexOf(direction);
  ctx.drawImage(atlas, col * sprite.width, row * sprite.height, sprite.width, sprite.height,
    Math.round(x) - sprite.footX, Math.round(y) - sprite.footY, sprite.width, sprite.height);
}
