import type { Appearance, CharacterFrameRequest } from '../api';
import { mix, shade } from '../core/color';
import type { PixelBuf } from '../core/pixbuf';
import { drawCrown, FACES } from './human-heads';
import type { Action, View } from './office-human-motion';

function hairTie(b: PixelBuf, a: Appearance, view: View, x: number, y: number) {
  const tones = { h: shade(a.hair, .07), o: a.hair, d: shade(a.hair, -.06), a: a.topAccent };
  const tail = ['.oo.', 'aaad', 'ohod', 'ohod', '.ood', '..d.'];
  if (a.hairStyle === 'ponytail') {
    b.stamp(tail, x + (view === 'side' ? 12 : 10), y + 6, tones);
  } else if (a.hairStyle === 'pigtails') {
    b.stamp(tail, x - 2, y + 7, tones, true);
    b.stamp(tail, x + 12, y + 7, tones);
  } else if (a.hairStyle === 'bun') {
    b.stamp(['.hho.', 'hhood', '.oodd', '..aa.'], x + (view === 'side' ? 10 : 8), y, tones);
  }
}

function accessory(b: PixelBuf, a: Appearance, view: View, x: number, y: number) {
  const colors = {
    h: shade(a.accessoryColor, .13), c: a.accessoryColor, d: shade(a.accessoryColor, -.12),
    g: '#263640', l: '#b7d1cf', e: '#eae2cf',
  };
  const side = view === 'side';
  const back = view === 'up';
  switch (a.accessory) {
    case 'glasses':
    case 'sunglasses': {
      if (back) break;
      const lens = a.accessory === 'glasses' ? ['hccc', 'c..d', '.dd.'] : ['hccc', 'clgd', '.gd.'];
      const left = x + (side ? 0 : 1);
      const right = x + 8;
      b.stamp(lens, left, y + 9, colors);
      if (!side) b.stamp(lens, right, y + 9, colors);
      b.hline(left + 4, side ? x + 9 : right - 1, y + 10, colors.c);
      break;
    }
    case 'headphones':
      b.stamp(['...hhhhhcc..', '.hhd....dcc.', 'hc........dc', 'c..........d'], x + 1, y + 2, colors);
      if (!side) b.stamp(['hc', 'cd', 'dd'], x, y + 8, colors);
      b.stamp(['.hc', 'hcd', 'cdd', '.dd'], x + (side ? 9 : 12), y + 8, colors);
      break;
    case 'beanie':
      b.stamp(['....hhccc....', '..hhhhhccdd..', '.hhcccccccdd.', 'hhccccccddddc', 'chccchccchccd', 'ddddccccccddd'], x, y + 2, colors);
      break;
    case 'cap':
      b.stamp(['...hhhhhcc...', '.hhhccccccd..', 'hhccccccccdd.', 'hcccccccccddd', 'ccccccddddddd'], x, y + 2, colors);
      if (!back) b.stamp(['hhcccccc', '.dddddd.'], x + (side ? -2 : 1), y + 6, colors);
      else b.stamp(['.ee.','cddc'], x + 5, y + 6, colors);
      break;
    case 'bow':
      b.stamp(['hc..cc', 'hhcccd', '.dccd.'], x + (side ? 9 : 0), y + 4, colors);
      break;
    case 'earrings':
      b.stamp(['h', 'c'], x + (side ? 9 : 13), y + 12, colors);
      if (!side) b.set(x, y + 12, colors.h);
      break;
  }
}

function seasonalHead(b: PixelBuf, costume: CharacterFrameRequest['costume'], x: number, y: number, view: View) {
  if (costume === 'santa') {
    b.stamp(['.........rr..', '.....rrrrrrr.', '...rrrrrrr.ww', '..Rrrrrrrr..w', '.RRrrrrrrrr..', '.wwwwwwwwww..', 'wwWwwwwWWWww.'], x, y, { r: '#ae3645', R: '#db5b55', w: '#f2e8d2', W: '#d8d0bb' });
  } else if (costume === 'witch') {
    b.stamp(['.......aa....','......add....','.....aadd....','....aaadd....','...aaadddd...','...bbbbbdd...', '.aaaaaaddddd.', 'ddddddddddddd'], x, y - 1, { a: '#585171', d: '#372f47', b: '#c88d48' });
  } else if (costume === 'pumpkin') {
    b.stamp(['......gg......','...oooggooo...', '.oolooOoooOd..', 'oollooOoooOdd.', 'oollooOoooOddd', '.ooooddddooOd.', '..do....do.d..'], x, y, { g: '#546642', o: '#d68737', l: '#e5a84c', O: '#c77432', d: '#a65b30' });
  } else if (costume === 'vampire' && view !== 'up') {
    b.set(x + (view === 'side' ? 2 : 6), y + 14, '#f4e9cf');
  }
}

export function paintOfficeHead(b: PixelBuf, req: CharacterFrameRequest, action: Action) {
  const { appearance: a, pose } = req;
  const { view, frame } = action;
  const x = 5 + action.lean + action.headX;
  const y = 3 + action.torsoY + action.nod;
  const skinDark = mix(a.skin, '#523b40', .32);
  const closed = pose === 'laugh' || pose === 'sleep' || req.expression === 'blink';
  const iris = mix(a.eyes, '#142d42', .18);
  const face = {
    s: a.skin, S: skinDark, L: mix(a.skin, '#fff0d6', .25), D: mix(skinDark, '#493845', .20),
    r: mix(a.skin, '#b97467', .40), b: mix(a.skin, '#c07d6f', .31),
    n: mix(a.skin, '#ffe2b6', .38), N: skinDark, m: mix(a.skin, a.look === 'f' ? '#a5575b' : '#804a50', .55),
    W: closed ? a.skin : '#f7eedc', e: closed ? a.skin : iris, E: closed ? skinDark : iris,
  };
  const faceMap = FACES[view];
  const hair = {
    h: shade(a.hair, .065), H: shade(a.hair, .13), o: a.hair, d: shade(a.hair, -.055),
    D: shade(a.hair, -.12), z: mix(a.hair, a.skin, .27), k: mix(a.skin, '#fff2de', .30),
  };
  b.stamp(faceMap.rows, x + faceMap.x, y + faceMap.y, face);
  if (view === 'down' && req.expression === 'glance' && !closed) {
    // Shift both pupils 1 px left while keeping the sclera inside each eye socket.
    b.set(x + 3, y + 10, face.e);
    b.set(x + 4, y + 10, face.W);
    b.set(x + 8, y + 10, face.e);
    b.set(x + 9, y + 10, face.W);
    b.set(x + 3, y + 11, face.E);
    b.set(x + 4, y + 11, face.s);
    b.set(x + 8, y + 11, face.E);
    b.set(x + 9, y + 11, face.s);
  }
  if (view === 'up' && a.hairStyle !== 'bald') {
    // At the nape, the planes taper around each ear; long cuts continue past the collar.
    const short = a.hairStyle === 'buzz' || a.hairStyle === 'mohawk';
    b.stamp(['.hhhooooooodd.', '.hhoooooooodd.', '.hooooooooodd.', '.oooooooooddd.',
      '.oooooddooddd.', '..oodddooddd..', '...dddddddd...'], x, y + (short ? 5 : 6), hair);
    if (['bob', 'long', 'wavy', 'afro'].includes(a.hairStyle)) {
      b.stamp(['.hhooooodoodd.', '.hoooodoodddd.', '..ooddoodddd..', '...ddodddd.d..'], x, y + (a.hairStyle === 'long' ? 12 : 10), hair);
    }
  }
  hairTie(b, a, view, x, y);
  drawCrown(b, a.hairStyle, view, x, y, hair);
  if (view !== 'up') {
    const side = view === 'side';
    if (closed) {
      b.hline(x + (side ? 2 : 3), x + (side ? 4 : 5), y + 11, hair.d);
      if (!side) b.hline(x + 8, x + 10, y + 11, hair.d);
    }
    const mouthX = x + (side ? 1 : 6);
    if (pose === 'laugh' || pose === 'cheer' || (pose === 'talk' && frame === 1)) {
      b.rect(mouthX, y + 13, side ? 2 : 3, 2, '#663c47');
      b.set(mouthX, y + 13, '#efe2cd');
    }
    if (a.look === 'm') {
      const whiskers = { d: hair.d, o: hair.o, s: mix(a.hair, a.skin, .55) };
      switch (a.facialHair) {
        case 'mustache': b.stamp(side ? ['.oo','dd.'] : ['.o.oo.','dd..dd'], mouthX - (side ? 0 : 2), y + 12, whiskers); break;
        case 'goatee': b.stamp(['oo','dd'], mouthX + 1, y + 13, whiskers); break;
        case 'stubble': b.stamp(['s..s.s','..s.s.'], mouthX, y + 13, whiskers); break;
        case 'beard':
          b.stamp(side ? ['o...oo','oo.ood','ooddd.','.ddd..'] : ['o......oo','oo....ood','.ooooodd.','..dddd..'], x + (side ? 1 : 3), y + 12, whiskers);
          break;
      }
    }
    if (view === 'down' && req.expression === 'smile') {
      b.set(mouthX, y + 13, '#663c47');
      b.set(mouthX + 1, y + 13, '#efe2cd');
      b.set(mouthX + 2, y + 13, face.m);
    }
  }
  accessory(b, a, view, x, y);
  seasonalHead(b, req.costume, x, y, view);
}
