// One plan drives walking, map rendering and the overview. Coordinates are native pixels.
(() => {
  const rect = (x, y, w, h) => ({ x, y, w, h });
  const door = (id, title, pin, label, x, y, kind, section, signY) => ({
    id, title, pin, label, x, y, kind, section,
    walk: rect(x - 21, y - 10, 42, 16),
    front: rect(x - 22, y - 57, 44, 58),
    roof: { x, y: section === 'south' ? 347 : 116 },
    nameplate: { x, y: signY },
    building: rect(x - 49, section === 'south' ? 347 : 116, 98, section === 'south' ? y - 347 : y - 116),
  });
  const west = {
    id: 'west', title: 'Rua-oficina', art: rect(0, 0, 640, 320),
    floor: rect(0, 208, 640, 80),
    // Walkable extensions of the stone forecourt: right up to the north façades/bench/tree
    // (y = 192, x = 0..633) and into the open southern stone gaps between planters and bench.
    apron: [
      rect(0, 192, 633, 16),
      rect(0, 288, 471, 6),
      rect(471, 288, 57, 3),
      rect(528, 288, 101, 6),
      rect(88, 294, 259, 26),
      rect(412, 294, 59, 26),
      rect(528, 294, 52, 26),
    ],
    // The stone forecourt extends beyond the walking grid to the façades and planters.
    forecourt: [
      rect(0,181,623,9), rect(0,190,633,17), rect(0,207,640,81), rect(0,288,629,6),
      rect(0,294,622,7), rect(0,301,613,10), rect(0,311,603,9),
    ],
    caption: { x: 319, y: 112 },
    doors: [
      door('home', 'O teu escritório', 'O teu escritório', 'Entrada própria', 115, 202, 'home', 'west', 146),
      door('lia', 'Oficina da Lia', 'Lia · Aberto', 'Aceita visitas', 264, 202, 'open', 'west', 146),
      door('noa', 'Oficina do Noa', 'Noa · Fechado', 'Fechado a visitas', 538, 202, 'closed', 'west', 143),
    ],
  };
  const south = {
    id: 'south', title: 'Novo troço', art: rect(384, 320, 512, 240),
    floor: rect(384, 456, 496, 64),
    caption: { x: 636, y: 367 },
    doors: [
      door('rui', 'Oficina do Rui', 'Rui · Aberto', 'Visita no novo troço', 520, 454, 'open', 'south', 382),
    ],
  };
  const sections = [west, south];
  const doors = sections.flatMap(section => section.doors);
  const passage = {
    title: 'Passagem pedonal', x: 712, y: 344,
    legs: [rect(624, 208, 128, 80), rect(672, 208, 80, 312)],
    spine: [{ x: 624, y: 248 }, { x: 712, y: 248 }, { x: 712, y: 488 }, { x: 520, y: 488 }],
  };
  const meet = { id: 'meet', title: 'Ponto de encontro', pin: 'Encontro', label: 'Espaço comum', x: 397, y: 242, kind: 'meeting', section: 'west' };
  const surfaces = [...sections.map(section => section.floor), ...west.apron, ...passage.legs, ...doors.map(d => d.walk)];
  const contains = (r, x, y) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
  const canStep = (x, y) => surfaces.some(r => contains(r, x, y));
  const zone = ({ x, y }) => {
    if (y >= south.floor.y || (x < 672 && y >= 432)) return south;
    if (x >= 640 || y >= 320) return passage;
    return west;
  };
  window.CircuitLayout = {
    width: 896, height: 576, west, south, sections, doors, passage, places: [...west.doors, meet, ...south.doors],
    start: { x: 44, y: 244 }, surfaces, contains, canStep, zone,
  };
})();
