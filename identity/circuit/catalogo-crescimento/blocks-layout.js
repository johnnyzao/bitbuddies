// Modular catalog of 3-lot and 4-lot Circuit blocks growing from 11 to 100 addresses.
(() => {
  'use strict';
  const W = 384, H = 320, X = 896, Y = 8, TILE = 16;
  const rect = (x, y, w, h) => ({ x, y, w, h });
  const shapes = {
    n: rect(160, 0, 64, 160),
    s: rect(160, 160, 64, 160),
    w: rect(0, 128, 192, 64),
    e: rect(192, 128, 192, 64),
  };
  const join = rect(160, 128, 64, 64);
  const rear = [rect(160, 184, 64, 108), rect(40, 256, 304, 48)];
  const four = [[72, 128], [304, 128], [76, 256], [304, 256]];
  const line = [[72, 128], [192, 128], [312, 128]];

  // Reusable 3-lot and 4-lot templates (4-lot and staggered 3-lot templates support n/w/e/s).
  const templates = {
    'cruzamento-4': {
      type: 'Cruzamento',
      lots: four,
      extra: rear,
    },
    'entroncamento-4': {
      type: 'Entroncamento',
      lots: four,
      extra: rear,
    },
    'ramais-4': {
      type: 'Cruzamento',
      lots: [[70, 128], [309, 128], [70, 240], [309, 240]],
      extra: [rect(34, 240, 320, 48)],
    },
    'rua-3': {
      type: 'Rua',
      lots: line,
      extra: [],
    },
    'curva-3-esq': {
      type: 'Curva',
      lots: [[72, 128], [306, 128], [72, 248]],
      extra: [rect(192, 128, 160, 64), rect(160, 188, 64, 108), rect(38, 248, 172, 48)],
    },
    'curva-3-dir': {
      type: 'Rua',
      lots: [[70, 128], [304, 128], [232, 248]],
      extra: [rect(160, 128, 189, 64), rect(116, 187, 52, 101), rect(164, 248, 112, 40)],
    },
  };

  function fromTemplate(spec) {
    const tpl = templates[spec.template];
    return {
      ...spec,
      type: spec.type ?? tpl.type,
      lots: tpl.lots,
      extra: tpl.extra,
    };
  }

  // 27 blocks total (2 initial + 25 expansion steps) => 4 nucleus + 96 block lots = 100 exact addresses.
  const specs = [
    // Initial 2 blocks (+ nucleus 4 = 11 addresses)
    { id: 'a', title: 'Via dos Arcos', type: 'Rua', style: 'arches', gx: 0, gy: 1, p: 'we', lots: line, owners: ['Nina', 'Teo', 'Eva'] },
    { id: 'b', title: 'Cruzamento da Central', type: 'Cruzamento', style: 'central', gx: 1, gy: 1, p: 'nwes', lots: four, extra: rear, owners: ['Leonor', 'Alex', 'Milo', 'Iva'] },

    // Expansion 1..8: remaining 8 blocks of the initial R09 neighborhood (11 -> 38 addresses)
    { id: 'd', title: 'Entroncamento do Depósito', type: 'Entroncamento', style: 'depot', gx: 1, gy: 0, p: 'wes', dir: 'north', lots: four, extra: rear, owners: ['Isa', 'Mateus', 'Lina', 'Tó'] },
    { id: 'c', title: 'Pátio das Oficinas', type: 'Pátio', style: 'workshops', gx: 0, gy: 0, p: 'e', dir: 'west', lots: line, extra: [rect(34, 128, 160, 64), rect(34, 176, 112, 40)], owners: ['Rita', 'Luan', 'Bia'] },
    { id: 'e', title: 'Curva do Estaleiro', type: 'Curva', style: 'dock', gx: 2, gy: 0, p: 'wes', dir: 'east', lots: [[68, 128], [177, 128], [301, 256]], extra: [rect(192, 256, 152, 48)], owners: ['Olívia', 'Eli', 'Nuno'] },
    { id: 'f', title: 'Cruzamento dos Ramais', type: 'Cruzamento', style: 'rails', gx: 2, gy: 1, p: 'nwes', dir: 'east', lots: [[70, 128], [309, 128], [70, 240], [309, 240]], extra: [rect(34, 240, 320, 48)], owners: ['Lara', 'Íris', 'Caio', 'Vic'] },
    { id: 'g', title: 'Pátio das Bobinas', type: 'Pátio', style: 'coils', gx: 3, gy: 1, p: 'we', dir: 'east', lots: line, extra: [rect(192, 128, 162, 64), rect(249, 183, 105, 43)], owners: ['Mara', 'Zé', 'Ada'] },
    { id: 'h', title: 'Curva da Estufa', type: 'Curva', style: 'greenhouse', gx: 2, gy: 2, p: 'nwe', dir: 'south', lots: [[72, 128], [306, 128], [72, 248]], extra: [rect(192, 128, 160, 64), rect(160, 188, 64, 108), rect(38, 248, 172, 48)], owners: ['Dinis', 'Yara', 'Leo'] },
    { id: 'i', title: 'Entroncamento do Cais', type: 'Entroncamento', style: 'platform', gx: 1, gy: 2, p: 'nwe', dir: 'west', lots: four, extra: rear, owners: ['Ana', 'Raul', 'Mar', 'Nico'] },
    { id: 'j', title: 'Pátio do Sinal', type: 'Pátio', style: 'signal', gx: 0, gy: 2, p: 'e', dir: 'west', lots: [[72, 128], [298, 128], [83, 248]], extra: [rect(35, 128, 182, 64), rect(160, 188, 57, 108), rect(40, 248, 168, 48)], owners: ['Vera', 'Zoe', 'Lino'] },

    // Expansion 9..10: complete column gx=3 (38 -> 45 addresses)
    fromTemplate({ id: 'm', title: 'Rua da Fundição', template: 'rua-3', style: 'workshops', gx: 3, gy: 0, p: 'we', dir: 'east', owners: ['Bela', 'Hugo', 'Sara'] }),
    fromTemplate({ id: 'n', title: 'Entroncamento da Ponte', template: 'entroncamento-4', style: 'platform', gx: 3, gy: 2, p: 'we', dir: 'east', owners: ['Duarte', 'Inês', 'Kiko', 'Marta'] }),

    // Expansion 11..13: column gx=4 (45 -> 56 addresses)
    fromTemplate({ id: 'k', title: 'Rua das Forjas', template: 'curva-3-dir', style: 'workshops', gx: 4, gy: 1, p: 'nwes', dir: 'east', owners: ['Cora', 'Tomé', 'Mina'] }),
    fromTemplate({ id: 'l', title: 'Entroncamento do Dínamo', template: 'entroncamento-4', style: 'platform', gx: 4, gy: 0, p: 'wes', dir: 'north', owners: ['Simão', 'Flora', 'Gil', 'Nara'] }),
    fromTemplate({ id: 'o', title: 'Cruzamento da Caldeira', template: 'cruzamento-4', style: 'central', gx: 4, gy: 2, p: 'nwe', dir: 'south', owners: ['Tiago', 'Clara', 'Vasco', 'Luna'] }),

    // Expansion 14..16: column gx=5 (56 -> 67 addresses)
    fromTemplate({ id: 'p', title: 'Cruzamento das Agulhas', template: 'ramais-4', style: 'rails', gx: 5, gy: 1, p: 'nwes', dir: 'east', owners: ['Bruno', 'Sofia', 'Rui M.', 'Céu'] }),
    fromTemplate({ id: 'q', title: 'Curva da Doca', template: 'curva-3-esq', style: 'dock', gx: 5, gy: 0, p: 'wes', dir: 'north', owners: ['Pedro', 'Filipa', 'Guga'] }),
    fromTemplate({ id: 'r', title: 'Entroncamento do Vapor', template: 'entroncamento-4', style: 'depot', gx: 5, gy: 2, p: 'nwe', dir: 'south', owners: ['Mário', 'Joana', 'André', 'Rita S.'] }),

    // Expansion 17..19: column gx=6 (67 -> 77 addresses)
    fromTemplate({ id: 's', title: 'Via da Cantaria', template: 'curva-3-dir', style: 'arches', gx: 6, gy: 1, p: 'nwes', dir: 'east', owners: ['Fábio', 'Beatriz', 'Nelo'] }),
    fromTemplate({ id: 't', title: 'Cruzamento do Relógio', template: 'cruzamento-4', style: 'central', gx: 6, gy: 0, p: 'wes', dir: 'north', owners: ['Diogo', 'Alice', 'Ivo', 'Cátia'] }),
    fromTemplate({ id: 'u', title: 'Curva das Estufas', template: 'curva-3-esq', style: 'greenhouse', gx: 6, gy: 2, p: 'nwe', dir: 'south', owners: ['Sérgio', 'Helena', 'Beto'] }),

    // Expansion 20..22: column gx=7 (77 -> 89 addresses)
    fromTemplate({ id: 'v', title: 'Cruzamento dos Cais', template: 'ramais-4', style: 'rails', gx: 7, gy: 1, p: 'nwes', dir: 'east', owners: ['Paulo', 'Tânia', 'Artur', 'Mafalda'] }),
    fromTemplate({ id: 'w', title: 'Entroncamento do Armazém', template: 'entroncamento-4', style: 'depot', gx: 7, gy: 0, p: 'wes', dir: 'north', owners: ['César', 'Lúcia', 'Jorge', 'Sónia'] }),
    fromTemplate({ id: 'x', title: 'Entroncamento da Ribeira', template: 'entroncamento-4', style: 'platform', gx: 7, gy: 2, p: 'nwe', dir: 'south', owners: ['Edgar', 'Nádia', 'Lourenço', 'Eva M.'] }),

    // Expansion 23..25: column gx=8 (89 -> 100 exact addresses)
    { ...fromTemplate({ id: 'y', title: 'Cruzamento do Mirante', template: 'cruzamento-4', style: 'central', gx: 8, gy: 1, p: 'nws', dir: 'east', owners: ['Henrique', 'Diana', 'Mateus F.', 'Yuki'] }), extra: [...rear, rect(192, 128, 162, 64)] },
    { ...fromTemplate({ id: 'z', title: 'Pátio das Turbinas', template: 'curva-3-esq', style: 'coils', gx: 8, gy: 0, p: 'ws', dir: 'north', owners: ['Otávio', 'Raquel', 'Zeca'] }), extra: [rect(192, 128, 162, 64), rect(160, 188, 64, 108), rect(38, 248, 172, 48)] },
    { ...fromTemplate({ id: 'aa', title: 'Cais do Horizonte', template: 'entroncamento-4', style: 'depot', gx: 8, gy: 2, p: 'nw', dir: 'south', owners: ['Xavier', 'Noémia', 'Lucas', 'Íris B.'] }), extra: [...rear, rect(192, 128, 162, 64)] },
  ];

  const rel = (a, x, y) => rect(a.x + x, a.y + y, a.w, a.h);
  const base = window.CircuitLayout;
  const landscape = window.CircuitLandscape;
  const initialBlocks = 2;

  const blocks = specs.map((spec, index) => {
    const ox = X + spec.gx * W, oy = Y + spec.gy * H;
    const ports = [...spec.p];
    const paths = [join, ...ports.map(p => shapes[p]), ...(spec.extra ?? [])];
    const buildings = spec.lots.map(([x, foot], i) => {
      const owner = spec.owners[i];
      const open = i === 0 || (index * 3 + i) % 5 !== 0;
      return {
        id: spec.id + (i + 1),
        lot: spec.id.toUpperCase() + '-' + (i + 1),
        owner,
        open,
        x,
        y: foot + 8,
        foot,
        w: 84 + ((index + i * 2) % 4) * 5,
        h: Math.min(60 + ((index * 3 + i) % 4) * 8, foot > 192 ? foot - 194 : Infinity),
        look: (index + i * 3) % 10,
      };
    });
    const doors = buildings.map(b => ({
      id: b.id,
      title: 'Oficina de ' + b.owner,
      pin: b.owner + ' · ' + (b.open ? 'Aberto' : 'Fechado'),
      label: b.lot,
      x: ox + b.x,
      y: oy + b.y,
      kind: b.open ? 'open' : 'closed',
      section: spec.id,
      owner: b.owner,
      front: rect(ox + b.x - 21, oy + b.foot - 43, 42, 45),
      foot: oy + b.foot,
      roof: { x: ox + b.x, y: oy + b.foot - b.h },
      building: rect(ox + b.x - b.w / 2, oy + b.foot - b.h, b.w, b.h),
    }));
    return {
      ...spec,
      index,
      width: W,
      height: H,
      ox,
      oy,
      art: rect(ox, oy, W, H),
      paths,
      ports,
      buildings,
      doors,
    };
  });

  const bridge = landscape.junction;
  const growth = blocks.slice(initialBlocks).map((block) => {
    const direction = block.dir ?? 'east';
    const { ox, oy } = block;
    const east = direction === 'east', west = direction === 'west', north = direction === 'north';
    const horizontal = east || west;
    const port = horizontal
      ? { x: east ? ox : ox + W, y: oy + 160 }
      : { x: ox + 192, y: north ? oy + H : oy };
    const patch = horizontal
      ? rect(port.x - 6, port.y - 38, 12, 76)
      : rect(port.x - 38, port.y - 6, 76, 12);
    const progress = (x, y) => {
      if (east) return (x - port.x) / W;
      if (west) return (port.x - x) / W;
      if (north) return (port.y - y) / H;
      return (y - port.y) / H;
    };
    const fronts = block.buildings.map(b => 510 + Math.round(535 * progress(ox + b.x, oy + b.y)));
    return { block, direction, port, patch, fronts };
  });

  const contains = base.contains;
  const attached = (x, y) => contains(bridge, x, y);

  const modelCache = new Map();
  function at(level) {
    const clamped = Math.max(0, Math.min(growth.length, level));
    if (modelCache.has(clamped)) return modelCache.get(clamped);
    const active = blocks.slice(0, initialBlocks + clamped);
    const segments = active.flatMap(b => b.paths.map(path => rel(path, b.ox, b.oy)));
    const doors = [...base.doors, ...active.flatMap(b => b.doors)];
    const surfaces = [...base.surfaces, bridge, ...segments, ...landscape.walks];
    const blockAt = (x, y) => active.find(b => contains(b.art, x, y));
    const zone = ({ x, y }) => blockAt(x, y) ?? (
      landscape.walks.some(span => contains(span, x, y)) && y >= 576 ? landscape.bank :
        attached(x, y) ? base.passage : base.zone({ x, y })
    );
    const layout = {
      ...base,
      doors,
      sections: [...base.sections, ...active],
      places: [...base.places, landscape.overlook, ...active.flatMap(b => b.doors)],
      width: Math.max(base.width, ...active.map(b => b.ox + b.width)) + 32,
      height: 1168,
      surfaces,
      zone,
      canStep: (x, y) => surfaces.some(span => contains(span, x, y)),
    };
    const model = {
      layout,
      base,
      blocks: active,
      bridge,
      blockAt,
      level: clamped,
      fixtures: [...landscape.fixtures, ...landscape.blockFixtures(active)],
      tile: TILE,
    };
    modelCache.set(clamped, model);
    return model;
  }

  const levels = new Map(growth.flatMap(({ block }, index) => block.doors.map(({ id }) => [id, index + 1])));
  // Every frame carries the persistent address ledger, not just currently connected players.
  const levelFor = addresses => Math.max(0, ...Array.from(addresses, id => levels.get(id) ?? 0));
  window.CircuitNetwork = {
    ...at(0),
    all: at(growth.length),
    growth,
    levelFor,
    at,
    maxLevel: growth.length,
    initialBlocks,
    totalBlocks: blocks.length,
  };
})();
