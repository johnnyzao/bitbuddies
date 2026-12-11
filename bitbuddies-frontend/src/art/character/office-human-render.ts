import type { CharacterFrameRequest } from '../api';
import { luminance, mix, shade } from '../core/color';
import { PixelBuf } from '../core/pixbuf';
import type { BufSprite } from '../core/sprite';
import { FRONT, BACK, SIDE } from './human-workwear';
import { paintOfficePass } from './office-pass';
import { paintContactShadow } from './contact-shadow';
import { paintOfficeHead } from './office-human-face';
import { paintOfficeItem } from './office-human-items';
import { paintSalazarArm, paintSalazarHead, paintSalazarLeg, paintSalazarTrunk } from './office-salazar';
import { paintDotAvatar } from './dot-avatar';
import { actionFor, CHAR_AX, CHAR_AY, CHAR_H, CHAR_W, type Action } from './office-human-motion';

export { CHAR_AX, CHAR_AY, CHAR_H, CHAR_W, POSE_DURATION, POSE_FRAMES, SEAT_DROP, isSeated } from './office-human-motion';

function leg(b: PixelBuf, req: CharacterFrameRequest, action: Action, far: boolean) {
  const { appearance: a } = req;
  const { view, stride, swing, torsoY, seated, jump } = action;
  const side = view === 'side';
  const step = far ? stride : -stride;
  const travel = req.pose === 'run' ? 1.5 : 1;
  const hipX = side ? (far ? 10 : 12) : far ? 8 : 13;
  let kneeX = hipX, footX = hipX;
  let footY = 30 - jump, kneeY = 26 - jump;
  if (seated) {
    kneeX += side ? -4 : far ? -1 : 1;
    footX = kneeX + Number(side);
    kneeY = 26;
    footY = view === 'up' ? 28 : 30;
  } else if (stride || swing) {
    const lift = far ? Math.max(0, swing) : Math.max(0, -swing);
    footY -= lift + Number(!side && step < -1);
    kneeY -= lift;
    if (side) {
      kneeX -= Math.round(step * travel / 2 + lift);
      footX -= Math.round(step * travel);
    } else {
      footX += Math.sign(step);
    }
  }
  const short = a.bottomStyle === 'shorts' || a.bottomStyle === 'skirt';
  const cloth = far ? shade(a.bottom, -.055) : a.bottom;
  const shin = short ? (far ? shade(a.skin, -.08) : a.skin) : cloth;
  b.line(hipX, 22 + torsoY, kneeX, kneeY - 1, cloth, 3);
  b.line(kneeX, kneeY, footX, footY - 2, shin, 2);
  b.line(hipX, 23 + torsoY, kneeX, kneeY, shade(a.bottom, .06));
  const shoe = far ? shade(a.shoes, -.045) : a.shoes;
  const toe = footX - Number(side || far);
  b.stamp(['.hhd', 'sssd'], toe, footY - 1, { h: mix(shoe, '#e3d8b8', .23), s: shoe, d: shade(shoe, -.07) });
  if (req.variant === 'salazar') paintSalazarLeg(b, { kneeX, kneeY, toe, footY, far });
}

function trunk(b: PixelBuf, req: CharacterFrameRequest, action: Action) {
  const { appearance: a } = req;
  const { view, torsoY, lean } = action;
  const side = view === 'side';
  if (a.bottomStyle === 'skirt') {
    b.stamp(side ? ['.bbdd.', '.bbddd', 'hbdddd', 'bbbbdd'] : ['..bbbbbdd.', '.hbbbbddd.', 'hhbbbbdddd', 'bbbbdddddd'],
      side ? 9 : 7, 23 + torsoY, { b: a.bottom, h: shade(a.bottom, .08), d: shade(a.bottom, -.08) });
  }
  if (req.costume === 'vampire') {
    const cloak = side
      ? ['....r..', '...rdd.', '..rrdd.', '..rddd.', '.rrdddd', '.rddddd', 'rrddddd', 'rdddddd', 'dd..ddd']
      : ['..dr.......rd..', '..ddr.....rdd..', '..drrr...rrrd..', '..drrrrrrrrrd..', '.ddrrrrrrrrrdd.',
        '.ddrrrddrrrrdd.', '.ddrrddddrrrdd.', 'dddrdd..ddrrrdd', 'ddrdd....ddrrdd', 'ddd........dddd'];
    b.stamp(cloak, (side ? 11 : 4) + lean, 16 + torsoY, { r: '#923747', d: '#473448' });
  }
  if (req.variant === 'salazar') return paintSalazarTrunk(b, req, action);
  const cut = (side ? SIDE : view === 'up' ? BACK : FRONT)[a.topStyle];
  b.stamp(cut, (side ? 9 : 7) + lean, 17 + torsoY, {
    l: shade(a.top, .08), h: shade(a.top, .15), t: a.top, d: shade(a.top, -.075),
    s: a.skin, S: shade(a.skin, -.12), a: a.topAccent, A: shade(a.topAccent, .08), c: shade(a.topAccent, -.10),
  });
  if (req.costume === 'vampire' && view === 'up') {
    b.stamp(['.rrrrrrr.', 'rddrrrddr', 'rdddrdddr', 'rdddrdddr', 'rdddddddr', '.ddd.ddd.'], 7, 18 + torsoY, { r: '#923747', d: '#473448' });
  }
  const cord = luminance(a.top) > .52 ? '#0c1b28' : '#ffd16d';
  paintOfficePass(b, view, { lean, lift: torsoY }, a.lanyard, cord);
}

function arm(b: PixelBuf, req: CharacterFrameRequest, action: Action, far: boolean) {
  const a = req.appearance;
  const { view, torsoY, lean } = action;
  const profile = view === 'side';
  const shoulderX = (profile ? (far ? 10 : 13) : far ? 7 : 15) + lean;
  const shoulderY = 18 + torsoY;
  const [handX, handY] = action.hands[far ? 0 : 1];
  const outside = profile ? 1 : far ? -1 : 1;
  const elbowX = Math.round((shoulderX + handX) / 2) + outside * (handY < shoulderY ? 2 : 1);
  const elbowY = Math.round((shoulderY + handY) / 2) + Number(handY < shoulderY + 2);
  const sleeve = far && profile ? shade(a.top, -.085) : a.top;
  const longSleeve = a.topStyle === 'hoodie' || a.topStyle === 'jacket' || a.topStyle === 'sweater' || a.topStyle === 'shirt_tie';
  b.line(elbowX, elbowY, handX, handY, longSleeve ? sleeve : a.skin, 2);
  b.line(shoulderX, shoulderY, elbowX, elbowY, sleeve, 3);
  b.line(shoulderX, shoulderY, elbowX, elbowY, shade(sleeve, .065));
  b.rect(handX, handY, 2, 2, a.skin);
  b.set(handX + 1, handY + 1, mix(a.skin, '#6d4b47', .28));
  if (req.variant === 'salazar') paintSalazarArm(b, { shoulderX, shoulderY, elbowX, elbowY, handX, handY, far });
}

/**
 * Local office figure, drawn on the BitBuddies human grid. The face planes, crowns,
 * garment cuts and staff pass originate in the project's human cast. The limbs,
 * action projections, napes, fittings and handheld silhouettes were drawn for this grid.
 */
export function renderOfficeHuman(req: CharacterFrameRequest): BufSprite {
  const action = actionFor(req);
  const b = new PixelBuf(CHAR_W, CHAR_H);
  const side = action.view === 'side';
  if (side) arm(b, req, action, true);
  leg(b, req, action, true);
  leg(b, req, action, false);
  trunk(b, req, action);

  // The head covers the far shoulder. A raised hand can cross the cheek naturally.
  if (!side) arm(b, req, action, true);
  arm(b, req, action, false);
  if (req.dotAvatar) paintDotAvatar(b, action, req.dotAvatar);
  else if (req.variant === 'salazar') paintSalazarHead(b, req, action);
  else paintOfficeHead(b, req, action);
  const nearHand = action.hands[1];
  if (nearHand[1] < 17 + action.torsoY && action.view !== 'up') arm(b, req, action, false);
  paintOfficeItem(b, req, action);
  b.outline();
  if (!action.seated) paintContactShadow(b, CHAR_AX, CHAR_AY, Boolean(action.jump));
  return { buf: req.dir === 'right' ? b.flipped() : b, ax: CHAR_AX, ay: CHAR_AY };
}
