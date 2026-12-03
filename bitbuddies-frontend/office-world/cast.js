import { officeArt as art } from '../src/art/office-art.ts';
import { bitbuddiesProfile } from '../src/art/character/cast.ts';
import { parseAppearanceParts } from '../../shared/appearance.ts';
import { hash32 } from '../../shared/hash.ts';
import { chooseDemoName } from '../../shared/demo/cast.ts';

const directions = { sul: 'down', norte: 'up', oeste: 'left', este: 'right' };
const peopleKey = 'bitbuddies-bitbuddies-names-v1';

function loadPeople() {
  try {
    const entries = JSON.parse(localStorage.getItem(peopleKey) ?? '[]');
    return new Map(entries.filter(([id, person]) => typeof id === 'string' && typeof person?.name === 'string'
      && person.name.length <= 40 && ['f', 'm'].includes(person.look)));
  } catch { return new Map(); }
}

export function createCast() {
  const names = loadPeople();
  const people = new Map();
  const avatars = new Map();
  let directory = null;

  function sync(sessions) {
    const used = new Set();
    let changed = false;
    const sorted = [...sessions].sort((a, b) => Number(!names.has(a.id)) - Number(!names.has(b.id)) || a.id.localeCompare(b.id));
    for (const session of sorted) {
      const previous = names.get(session.id);
      const seed = hash32(session.id);
      const assigned = session.persona ?? directory?.[session.id];
      const supplied = assigned?.name && ['f', 'm'].includes(assigned.look) ? assigned : null;
      const humanSeed = Number.isInteger(supplied?.seed) ? supplied.seed >>> 0 : seed;
      const fallback = previous ?? chooseDemoName(session.id, used);
      const look = supplied?.look ?? fallback.look;
      const name = supplied?.name ?? bitbuddiesProfile(humanSeed, look).name;
      used.add(fallback.name);
      if (previous?.name !== fallback.name || previous?.look !== look) changed = true;
      names.set(session.id, { name: fallback.name, look });
      const previousPerson = people.get(session.id);
      const parts = parseAppearanceParts(supplied?.parts ?? {}) ?? undefined;
      const signature = JSON.stringify([name, look, humanSeed, parts, Boolean(session.parent)]);
      if (previousPerson?.signature === signature) continue;
      people.set(session.id, {
        id: 'humano-bitbuddies', name, look, seed: humanSeed, signature,
        parts, sub: Boolean(session.parent),
        appearance: art.appearanceFromSeed(humanSeed, { look, sub: Boolean(session.parent), parts }),
      });
    }
    if (changed) {
      const entries = [...names];
      localStorage.setItem(peopleKey, JSON.stringify(entries.slice(-2000)));
    }
  }

  function person(session) {
    if (!people.has(session.id)) sync([session]);
    return people.get(session.id);
  }

  function portrait(session) {
    const actor = person(session);
    const key = [actor.seed, actor.look, actor.sub, JSON.stringify(actor.parts)].join('|');
    let face = avatars.get(key);
    if (!face) {
      face = art.avatarCanvas(actor.seed, { look: actor.look, sub: actor.sub, scale: 2, parts: actor.parts });
      if (avatars.size >= 256) avatars.clear();
      avatars.set(key, face);
    }
    const canvas = document.createElement('canvas');
    canvas.width = face.width;
    canvas.height = face.height;
    canvas.getContext('2d').drawImage(face, 0, 0);
    return canvas;
  }
  return { sync, person, portrait, get directoryReady() { return directory !== null; }, useDirectory(value) { directory = value ?? {}; } };
}

export function drawPerson(ctx, person, direction, pose, frame, x, y, { seated, held }) {
  const image = art.characterSprite({ appearance: person.appearance, dir: directions[direction], pose, frame, seated, held });
  ctx.drawImage(image.canvas, x - image.ax, y - image.ay);
  return image;
}
