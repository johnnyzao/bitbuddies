import type { CharacterFrameRequest, HeldItem } from '../api';
import { shade } from '../core/color';
import type { Palette, PixelBuf } from '../core/pixbuf';
import type { Action } from './office-human-motion';

type HandProp = Exclude<HeldItem, 'none' | 'rock' | 'paper' | 'scissors' | 'popcorn'>;
interface Cutout {
  rows: readonly string[];
  grip: readonly [number, number];
  colors: Palette;
}

const paper = '#f2ead1';
const ink = '#344555';
const objects: Record<HandProp, Cutout> = {
  coffee: { rows: ['.ddddd.', '.cwccd.', '.ccccdd', '.cccc.d', '..ccdd.'], grip: [3, 3], colors: { c: '#b76f50', w: '#e5c798', d: '#724a43' } },
  water: { rows: ['.dd.', '.hh.', 'whbd', 'whbd', 'hbdd', '.dd.'], grip: [2, 4], colors: { h: '#a8dadd', b: '#5e9fb7', d: '#37637a', w: '#e3f3ec' } },
  papers: { rows: ['.wwwwww.', 'wwwwwwwd','wlllwwwd','wwwwwwwd','wllwwwdd','wwwwwdd.','dddddd..'], grip: [6, 4], colors: { w: paper, l: '#92aeb3', d: '#728d98' } },
  book: { rows: ['wwww.wwww','wllwswllw','wwwwswwww','wllwswlww','ccccscccc','.cccsccc.'], grip: [7, 4], colors: { w: paper, l: '#aab4a3', c: '#984d4b', s: '#765653' } },
  laptop: { rows: ['.ddddddd.','.dhhhhhd.','.dhllhhd.','.ddddddd.','hhhhhdddh','.ddddddd.'], grip: [7, 4], colors: { d: ink, h: '#90b5bc', l: '#def1e7' } },
  box: { rows: ['.hhhhahh.','hhhhhahhh','mmmmabbbd','mmmmabbbd','mmmmbbbbd','mmmmbbbbd','.ddddddd.'], grip: [7, 4], colors: { h: '#dec793', m: '#bd945d', a: '#efd39a', b: '#a37b52', d: '#745745' } },
  paddle: { rows: ['.rrr..','rrrrr.','rrcrr.','.rcc..','..hh..','...hh.'], grip: [4, 5], colors: { r: '#c95b58', c: '#a9474a', h: '#ae8558' } },
  controller: { rows: ['.ii..ii.','iniiiiri','nnniibri','ininnnii','ii....ii'], grip: [6, 4], colors: { i: ink, n: '#75909c', r: '#e8545a', b: '#afddd3' } },
  phone: { rows: ['.ddd','dbbd','dbld','dbbd','dddd'], grip: [3, 4], colors: { d: ink, l: '#d8efe0', b: '#6fbdf0' } },
  comb: { rows: ['hhhhddd','d.d.d..','d.d.d..'], grip: [6, 0], colors: { h: '#a3a99e', d: '#3d4252' } },
  lipstick: { rows: ['.r', 'rr', 'hh', 'dd'], grip: [1, 3], colors: { r: '#d8365a', h: '#d9c5a6', d: ink } },
};

export function paintOfficeItem(b: PixelBuf, req: CharacterFrameRequest, action: Action) {
  const item = req.held ?? 'none';
  const [handX, handY] = action.hands[1];
  const { view, frame } = action;
  if (item === 'none') return;
  if (item === 'popcorn') {
    // At a workstation the bucket sits outboard of the chair back and above the desktop.
    const waiting = req.pose === 'wait';
    const x = waiting ? (view === 'up' ? 16 : view === 'side' ? 2 : 3)
      : view === 'side' ? Math.max(1, handX - 4) : Math.min(16, handX - 2);
    const y = waiting ? 20 : handY - 5;
    b.stamp(['..k.k..', '.kpkpk.', 'rwwrwwr', 'rrwrwrr', '.rwrwr.', '.rwrwr.', '..rrr..'], x, y,
      { k: '#fff9e6', p: '#e5c276', r: '#d8413f', w: '#f3e8cd' });
    if (waiting && frame === 1) b.set(handX, handY - 1, '#fff9e6');
    return;
  }
  if (item === 'rock' || item === 'paper' || item === 'scissors') {
    const signs = {
      rock: ['.ss.', 'sssd', '.dd.'],
      paper: ['.s.s.', 'sssss', 'ssssd', '.sdd.'],
      scissors: ['s..s', '.ss.', '.ssd', '.dd.'],
    };
    b.stamp(signs[item], Math.min(19, handX - 1), handY - 2, { s: req.appearance.skin, d: shade(req.appearance.skin, -.11) });
    return;
  }
  if (item === 'controller' && view === 'up' && req.pose === 'game') return;
  const prop = objects[item];
  const left = Math.max(1, Math.min(23 - prop.rows[0].length, handX - prop.grip[0]));
  b.stamp(prop.rows, left, handY - prop.grip[1], prop.colors);
  // One fingertip curls around the rim. Preserve teeth, screen and game buttons.
  b.set(left + prop.grip[0], handY, req.appearance.skin);
}
