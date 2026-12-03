import { interiors, paintStudioSurface } from "../interior-escritorio.js";
import { drawProp, props } from "./pieces.js";

export const families = [
  { id: "mesas", name: "Tables and counters" },
  { id: "assentos", name: "Seating" },
  { id: "arrumacao", name: "Storage and displays" },
  { id: "equipamento", name: "Equipment" },
  { id: "plantas", name: "Plants" },
  { id: "revestimentos", name: "Surface finishes" },
  { id: "arquitetura", name: "Architecture" },
];

const objectTypes = [
  ["counter","balcao-rececao","Reception counter","mesas","A repurposed door with two recessed panels, a brass lock, and two drawer units underneath."],
  ["desk","secretaria-cavaletes","Trestle desk","mesas","The pine top rests on open trestles. The monitor, keyboard, paper, and mug occupy distinct areas."],
  ["review","mesa-revisao","Review table","mesas","An unfolded floor plan shows walls and creases. A wooden ruler lies across the drawing."],
  ["side","mesa-apoio","Side table","mesas","Clipped corners, two visible feet, and a low stretcher. A green magazine gives the tabletop scale."],
  ["coffee","mesa-copa","Cup table","mesas","An oval pine top, wedged stretcher, and metal tray with two cups."],
  ["bench","banco-estofado","Upholstered seat","assentos","Blue-gray cushions with light stitching, curved pine arms, and visible feet."],
  ["stool","banco-baixo","Lower seat","assentos","Upholstered seat of rounded corners, seam and short wooden legs."],
  ["drawer","gaveteira","Workshop drawer unit","arrumacao","Three fronts with short handles and paper label in the top drawer."],
  ["shelf","estante","Wall shelf","arrumacao","Notebooks, leaning books, and folders rest on a pine shelf with exposed brackets."],
  ["materials","mostruario","Showcase of materials","arrumacao","Pine, glazed tile, glass, and wool fabric in a shallow lined box."],
  ["pinboard","quadro-amostras","Sample board","arrumacao","Three workshop documents showing an elevation, fabric samples, and an arch drawing."],
  ["cupboard","armario-copa","Kitchen cupboard","arrumacao","Cups, saucers, and a jar of tea on a pine shelf with a tiled back."],
  ["printer","impressora","Printer","equipamento","Raised paper feeder, gray housing, and a printed sheet in the output tray."],
  ["kitchen","bancada-copa","Kitchen counter","equipamento","A deep stone sink, angled faucet, and ribbed drainboard. Tile protects the backsplash."],
  ["plant","vaso","Terracotta pot","plantas","A cast-iron plant with broad leaves and visible stems in a terracotta pot."],
];

const surfaceSamples = [
  ["soalho","Pine flooring","revestimentos",80,36,164,114,"Long boards with occasional knots, staggered joints, and low-contrast grain."],
  ["calcario","Corridor limestone","revestimentos",72,33,232,182,"18 × 11 px slabs with staggered joints, small chips, and mineral strata."],
  ["calcario-rececao","Reception limestone","revestimentos",60,36,171,270,"12 × 9 px pink lioz limestone slabs with small shell marks."],
  ["ceramica","Kitchen tile","revestimentos",60,40,488,263,"Matte green 12 × 10 px tiles with highlighted edges and occasional wear."],
  ["azulejo","Strip of tile","revestimentos",50,12,52,249,"A repeating green motif on a light background, used at reception and on the kitchen backsplash."],
  ["tapete","Workshop rug","revestimentos",95,66,75,85,"Terracotta fabric with an embroidered border. The plain center keeps furniture and characters easy to see."],
  ["passeio","Paving slabs","revestimentos",75,32,162,352,"15 × 8 px slabs with worn edges at the building entrance."],
  ["parede-de-cal","Limewashed wall","arquitetura",72,25,142,16,"Warm limewash between a dark cornice and stone-colored skirting."],
  ["janela-com-portadas","Shuttered window","arquitetura",52,16,87,21,"Recessed framing, green shutters, and a light sill."],
  ["soleira","Threshold and doormat","arquitetura",48,17,176,330,"Two jambs and a limestone threshold frame the doorway. A green doormat marks the street side."],
];

export const entries = [
  ...objectTypes.map(([kind,id,title,family,design]) => {
    const variants = new Map();
    for (const [type,x,y,w,h] of props) {
      if (type !== kind) continue;
      const size = `${w}x${h}`;
      if (!variants.has(size)) variants.set(size, {size,w,h,placements:[]});
      variants.get(size).placements.push([x,y]);
    }
    return { id, kind, title, family, design, variants:[...variants.values()] };
  }),
  ...surfaceSamples.map(([id,title,family,w,h,x,y,design]) => ({
    id, kind:id, title, family, design, surface:true,
    variants:[{size:`${w}x${h}`,w,h,placements:[[x,y]]}],
  })),
].map(entry => ({ ...entry, revised:true, artist:"GPT-6.2 Astra" }));

export function spriteSpec(entry, variant) {
  const pad = entry.surface ? 0 : 4;
  return {
    filename: `${entry.id}-${variant.size}.png`,
    width: variant.w+pad*2,
    height: variant.h+pad*2,
    origin: [pad,pad],
    footprint: entry.surface ? null : [pad,pad,variant.w,variant.h],
  };
}

export function paintSample(ctx, entry, variant) {
  const { origin:[x,y] } = spriteSpec(entry,variant);
  if (entry.surface) paintStudioSurface(ctx,entry.kind,x,y,variant.w,variant.h);
  else drawProp(ctx,[entry.kind,x,y,variant.w,variant.h],interiors.estudio,false);
}
