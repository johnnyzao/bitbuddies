// Original design BitBuddies on the native grid of the old building. The matrices are seen from above and from front.
const pigment = {
  i: "#37383b", d: "#55443d", b: "#775640", n: "#9a6c4c", m: "#b8855d",
  t: "#cc9b6a", l: "#dfb688", h: "#eed2a3", v: "#ad815e",
  q: "#334a4b", k: "#496968", e: "#6b8b82", s: "#a1b7a6", f: "#d4d9bf",
  D: "#465863", B: "#5b7180", F: "#6e8892", L: "#87a0a5", H: "#a5b8b6",
  a: "#615a48", o: "#8c7954", g: "#b99a62", j: "#e2c988",
  z: "#9f9984", c: "#c6baa1", p: "#e9dbc2", w: "#f8ecd4",
  r: "#854f43", R: "#b87154", T: "#d79069",
  G: "#395b4d", A: "#50775b", V: "#789569", Y: "#a3ad78",
  S: "#30292e40",
};

const matrices = new Map();
function drawing(ctx, x, y, theme) {
  function box(color, dx, dy, w = 1, h = 1) {
    ctx.fillStyle = color === "p" ? theme.paper : pigment[color];
    ctx.fillRect(x + dx, y + dy, w, h);
  }
  function sprite(dx, dy, rows) {
    let pixels = matrices.get(rows);
    if (!pixels) {
      pixels = [];
      rows.split("/").forEach((row, yy) => {
        for (const run of row.matchAll(/([^.])\1*/g)) pixels.push([run[1], run.index, yy, run[0].length]);
      });
      matrices.set(rows, pixels);
    }
    for (const [color, xx, yy, width] of pixels) box(color, dx + xx, dy + yy, width);
  }
  return { box, sprite };
}

// The wing lets you see the bottom and the ellipse of the coffee is below the glassy edge.
const whiteCup = ".wwpp.../pbnrcp../wnbnpcp/pwwpc.c/.ffscpc/.seek.../..kk";
const greenCup = ".fssf.../sbrnes../fnbrsks/sffsek.s/.seekkse/.ekkq.../..qq";

function coffee(ctx, x, y, w, h, theme) {
  const { box, sprite } = drawing(ctx, x, y, theme);
  // Two pedestals cut together by a platter with wooden wedges.
  box("b", 10, h-8, w-20, 3);
  box("m", 13, h-8, w-26);
  box("d", 14, h-6, w-28);
  for (const foot of [8, w-21]) {
    box("S", foot+2, h-2, 14, 3);
    sprite(foot, h-12, ".bbbnnnnbb.../..bmnmnbb..../...lmnbb...../...tmndb...../....mnbb...../....tnbb...../....mnnb...../...mtnnbb..../..mllmnbnb.../.mlttmnnnnb../.tmnnnbbbnbb/.bdddd..dddb");
    box("g", foot+6, h-7, 2);
  }
  // Elongated oval profile: the top of the boards accompanies the curve of each end.
  const ends = [8, 5, 3, 2, 1, 0, 0, 0, 0, 0, 1, 1, 2, 3, 5, 8];
  for (const [yy, inset] of ends.entries()) {
    box("d", inset+1, yy+2, w-inset*2-1);
    box("n", inset, yy+1, w-inset*2-1);
    box(["l","t","t","t","v","t","t","t","t","m","l","l","l","t","t","h"][yy], inset, yy, w-inset*2-1);
  }
  sprite(34, 2, "...mmmmmm..../mmmtlllttmmmm/....ttt");
  sprite(7, 12, "ttttt..mmmmmm../....tmmtlttttmm");
  sprite(39, 9, "....vvvvv.../..vvtttttvv/vv.tttttt..v");
  box("l", 42, 14, 12);
  // Oval leafboard board, with leaky footprints on top.
  sprite(8, 4, "...eeesssssssssssssssssssee.../.eksfffffffffffffffffffffsek../sk.esessssssssssssssssssee.ks/sk.essssssssssssssssssseee.ks/.kkesssssssssssssssssssseekk../..kessssssssssssssssssseeek.../...kesssssssssssssssseeekk..../....kfssffffffffffssssekk...../.....kekkkkkkkkkkkkkkkkq....../......qqqqqqqqqqqqqqqqq");
  sprite(14, 1, whiteCup);
  sprite(26, 3, greenCup);
  sprite(13, 9, "...ss....../..fsessss../...kk....ss");
  // The bead folded with a red edge and a raised corner.
  sprite(51, 4, "..ccccccccc./.pwwwwwwwpc./.pRRRRRRpwc./.pppppppppc./.pzzppzzppc./.ppzzppzppc./.pzzzzpppcc./.pppppppcwz./.ccccccczn../..nnnnnnn...");
}

function bench(ctx, x, y, w, h, theme) {
  const { box, sprite } = drawing(ctx, x, y, theme);
  for (const xx of [3, w-8]) {
    box("S", xx+1, h-2, 6, 3);
    sprite(xx, h-5, ".bbb./.lmb./.mnb./.tbd./.bbd.");
  }
  box("d", 2, h-7, w-4, 5);
  box("n", 2, h-6, w-5, 3);
  box("t", 3, h-5, w-7);
  box("m", 4, h-4, w-9);
  for (const xx of [4, w-6]) box("o", xx, h-5, 2);
  // Independent cushions share the same living; the small bass only appears in union.
  const count = w > 50 ? 3 : 2;
  for (let seat = 0; seat < count; seat++) {
    const left = 1 + Math.floor(seat*(w-2)/count);
    const width = Math.floor((seat+1)*(w-2)/count) - (left-1);
    box("D", left+1, 0, width-3, 10);
    box("D", left, 2, width-1, 7);
    box("B", left+1, 1, width-3, 8);
    box("F", left+2, 1, width-5, 6);
    box("L", left+3, 0, width-7);
    box("L", left+1, 2, 1, 4);
    box("L", left+2, 7, width-6);
    box("F", left+3, 8, width-7);
    sprite(left+2, 1, ".LL../LF.../F");
    sprite(left+width-6, 4, "...B/..FB/.FBB");
    box("F", left+4, 7, 2);
    box("B", left+width-8, 8, 2);
  }
  // The fiber accompanies the curve of the two pine shoots.
  sprite(0, 2, ".lm./ltn./tmb./tmb./lmb./tmb./.nb./.bb.");
  sprite(w-4, 2, ".lm./mtnb/lnnb/tnnb/tnnb/mnnb/.nbb/.bb.");
}

function stool(ctx, x, y, w, h, theme) {
  const { sprite } = drawing(ctx, x, y, theme);
  sprite(0, 0, "..LLLLLLLL.../.LFFFFFFFLB../LFLFFFFFFFBB/LFFFFFFFFFBD/LFFFFFFFFFBD/.LFFFFFFFBBD/.BLLLLLLLLBD/..DnnnnnnbD../..tbd...tbd../..mb....mbd../.nnb....nbd../.bdSS...ddSS");
}

function shelf(ctx, x, y, w, h, theme) {
  const { box, sprite } = drawing(ctx, x, y, theme);
  const ledge = h-6;
  for (const bracket of [4, w-8]) {
    sprite(bracket, ledge+2, "ogga./.goa./.go../.oa../.a...");
  }
  box("n", 1, ledge-1, w-2, 4);
  box("t", 0, ledge-1, w-1, 2);
  box("h", 0, ledge+1, w-2);
  box("m", 1, ledge+2, w-2);
  box("d", 2, ledge+3, w-3);
  const shelves = {
    75: [[4,4,11,"k","e"],[8,3,12,"b","m"],[11,5,10,"r","R"],[17,4,13,"D","F"],[22,3,13,"D","L"]],
    46: [[3,4,11,"D","F"],[7,3,12,"k","e"],[10,5,9,"b","m"],[16,4,11,"r","R"]],
    61: [[4,3,8,"k","e"],[7,4,8,"k","e"],[12,3,7,"b","m"],[15,4,7,"D","F"]],
    43: [[3,4,9,"r","R"],[7,3,8,"r","T"],[11,5,10,"D","F"]],
    47: [[25,4,9,"k","e"],[29,4,10,"k","s"],[34,4,7,"b","m"],[39,3,9,"r","R"]],
  };
  function book(left, width, height, cloth, light) {
    const top = ledge-height;
    box(cloth, left, top, width, height);
    box(light, left, top+1, width-1, height-2);
    box("c", left+1, top, width-2);
    box(cloth, left, top+2, width-1);
    box("p", left+1, top+3, width-2, 2);
    box(cloth, left+1, ledge-2, width-2);
  }
  for (const volume of shelves[w]) book(...volume);
  // Low collections of notebooks leave empty on the shelf and expose the paper cuts.
  function folios(left, width, dy) {
    box("D", left, dy-3, width, 3);
    box("c", left+1, dy-2, width-2);
    box("r", left+2, dy-6, width-2, 3);
    box("p", left+3, dy-5, width-4);
    box("R", left+2, dy-6, width-3);
    box("e", left+width-5, dy-3, 2, 3);
    box("z", left+3, dy-2, 2);
    box("c", left+width-5, dy-5, 1);
  }
  const leaning = "pc.../ttc../mmn../.mnb/.tmb/.mnb/..tmb/..mnb/..bnb";
  if (w === 75) {
    folios(31, 17, ledge);
    // Marbled card file box, with brass tag holder.
    sprite(54, ledge-11, ".ssssssssss../sffseeeseesk/sseeseeeseek/seesseeeseek/sseeeoogggek/seesejpppoek/seseeoooaoek/sseeeseesekq/seeeseeeseek/seeeseeesekk/.kkkkkkkkkkq");
    sprite(67, ledge-8, ".gc.../.jc.../.gop../..gtc/..goc/..aoc/..a.g/..aoog");
  } else if (w === 61) {
    folios(24, 12, ledge);
    // Magazine facing the room: fabric cover and facade of two waters in clear ink.
    sprite(42, ledge-9, ".lllllllltt./.mttttttttn./.rpppppRRrb./.RrrllrrRrb./.RrllllrRrb./.RllrrllRrb./.RrlrrlrRrb./.RrllllrRrb./.rrRRRRRrrb.");
  } else if (w === 47) {
    folios(4, 13, ledge);
    sprite(18, ledge-9, leaning);
  } else if (w === 43) {
    // Small cookbook opened on a wooden stand.
    sprite(22, ledge-9, ".cccc..cccc../wpwwpcppwwpc./pzzppcpzzppc./pppzpccppzpc./pzzppcpzzppc./pppppcpppppc./ccccczzccccz./.tmmmmmmmnb../..bd.....bd..");
  } else {
    sprite(22, ledge-9, leaning);
    folios(w-16, 13, ledge);
  }
}

function materials(ctx, x, y, w, h, theme) {
  const { box, sprite } = drawing(ctx, x, y, theme);
  // Box of shallow samples, with linen bottom and embedded fittings.
  for (const xx of [3, w-7]) sprite(xx, h-4, ".bbb./.mnb./.nbd./.bdSS");
  box("d", 1, 1, w-1, h-4);
  box("n", 0, 1, w-1, h-5);
  box("l", 1, 0, w-3);
  box("t", 1, 1, w-4);
  box("b", 2, 2, w-6, h-9);
  box("z", 3, 3, w-8, h-10);
  box("c", 4, 4, w-10, h-12);
  box("l", 1, h-6, w-3);
  box("m", 2, h-5, w-4, 2);
  box("b", 3, h-3, w-6);
  for (const xx of [5, w-8]) sprite(xx, h-6, "jjg/gog/.aa");
  // Pine cutting with rings, sapwood and irregular bark.
  sprite(6, 2, "..llhhhlllltt../.httmmmmttttmn./ltmmnntttmttmb./ltmnltlmttmtnb./ltnllmlmltttnb./.tntmtlmntttnb./.ttnlllnttmmnb./..mtnnnttmnnbb./..nbmmmnnbbbd../...ddddddddd...");
  // Four petals hand-painted in tile; the raw cookie appears in the fracture.
  sprite(25, 2, ".wfffffffffs./wwfsffffssssk/wfsksffseksfk/ffekkeseksffk/fffskeeekfffk/ffffskekffffk/fffsekskssffk/ffsekffeksfck/ffskfffsekcn./.ssffffsscn../.ttttttttnb..");
  // Thick glass supported by a dark cut: the light diagonal is interrupted in the transparent area.
  const glassX = Math.floor(w/2)+1;
  sprite(glassX, 2, "..sssssssss../.fssseeeessk./.ssseeeesesk./.sfeeessessk./.sfeesseezek./.seeeseezzek./.seeeseezzek./.seeseezzzek./.fseeeezzzek./.seeeeeeeesk./..kkkkkkkkkq.");
  // Folded corset of burel: shade under the fold and loose fringes on the board.
  sprite(w-23, 2, "...LLLLLLLLL...../..LFFFFFFFFFB..../..FFFFFFFFFFBD.../.LFFLFFFFLFFBD.../.FFFFFFFFFFFBBD../.LFFFFFFFFFFBBD../.LFFFFFFFBBBBBD../..BLLLLLLFFBBBD../..DLLLFFFFFBBBD../...DDDBBDBDBDBD../......B..B.B..B");
  for (const xx of [13, 30, glassX+3, w-18]) {
    box("z", xx+1, h-8, 6, 2);
    box("p", xx, h-8, 6);
  }
}

function pinboard(ctx, x, y, w, h, theme) {
  const { box, sprite } = drawing(ctx, x, y, theme);
  box("S", 2, 3, w, h-1);
  box("b", 0, 0, w, h);
  box("l", 0, 0, w-1);
  box("t", 0, 1, 1, h-2);
  box("q", 2, 1, w-4, h-3);
  box("k", 3, 2, w-6, h-5);
  box("e", 4, h-3, w-8);
  box("m", 1, h-2, w-3);
  box("d", 1, h-1, w-1);
  // Three workshop documents: listed handle, combination of fabrics and detail of a bow.
  sprite(5, 2, ".ppppjjpppppppc./.wpwpogpppppppc./.wppppppppppppc./.pzzzzzppppzppc./.pzpppzppzpzppc./.pzeppezpzpzppc./.pzzzzzzpzzzppc./.pppppppppppppc./.pzzzzpppzzpppc./.ccccccccccccc./..kkkkkkkkkkkkk");
  sprite(25, 1, "..ppppjjppp../.wppppogpppc./.pRRRRpssspc./.pRrrRpsespc./.pRRRRpssspc./.ppppppppppc./.pzzpzppzzpc./.pzzpppppppc./.ccccccccccc./..kkkkkkkkkk.");
  sprite(40, 3, ".pppppjjpppp./.wppppogpppzc/.wpppzzpppppc/.wppzppzppppc/.wpzppppzpppc/.wpzppppzpppc/.wpzzzzzzpppc/.ppppppppppcc/.pzzpppzzpcc./.cccccccccc..");
}

function cupboard(ctx, x, y, w, h, theme) {
  const { box, sprite } = drawing(ctx, x, y, theme);
  box("S", 2, 3, w-1, h-2);
  box("d", 1, 1, w-1, h-1);
  box("b", 1, 1, w-2, h-3);
  box("m", 0, 0, w-1, 2);
  box("l", 1, 0, w-3);
  // Bipartite flower frieze behind the dishes.
  box("z", 2, 2, w-4, 6);
  const tile = "ffwwff/sfffsf/esfssf/fekeef/ffeekf";
  for (let xx = 3; xx+6 < w; xx += 7) sprite(xx, 2, tile);
  box("m", 2, 8, w-4, 4);
  box("l", 3, 8, w-6);
  box("b", 2, 11, w-3);
  for (const xx of [4, 22]) {
    const width = xx === 4 ? 17 : 18;
    box("n", xx, 12, width, 5);
    box("m", xx+1, 13, width-3, 3);
    box("t", xx+1, 16, width-2);
    box("g", xx+width-5, 13, 3);
    box("d", xx+width-4, 14, 2);
  }
  // A niche on the far right guardes the folded cloth of the cup.
  box("d", 42, 12, 18, 5);
  box("b", 43, 13, 16, 3);
  sprite(44, 13, ".ffsssffffs../sfsseefffsse./.sseesssssek.");
  box("m", 43, 16, 16);
  sprite(6, 4, whiteCup);
  sprite(16, 4, greenCup);
  sprite(26, 4, whiteCup);
  // Stacked saucers and glass bottle with cork cap and tea sheets.
  sprite(38, 6, ".wwwwwwwp./sffsssfssc/.seeeeeek./pwwppppppc/.sffffffs./..kkkkkk..");
  sprite(51, 1, "..mtttm../..bnbnb../.sffffse./.fseessk./.fseessk./.ssoogek./.fsoogek./.soaooek./.soooaek./.sseeekk./..kkkkq..");
  box("h", 2, 11, w-5);
  box("n", 2, h-1, w-4);
  box("d", 3, h, 3);
  box("d", w-6, h, 3);
}

function printer(ctx, x, y, w, h, theme) {
  const { box, sprite } = drawing(ctx, x, y, theme);
  box("S", 3, 12, w-2, 6);
  // The rear feeder and the output tray separate the two ends of the machine.
  sprite(6, -2, "..HHHHHHHHHHHH../.HppppppppppppD./.pwwwwwwwwwwpcD./.pppzppzzzzppcD./.ppppppppppppcD./.cccppppppppccD./.DDDDDDDDDDDDDD.");
  sprite(0, 3, "...HHHHHHHHHHHHHHHHHHHLLL.../..HLLLLLLLLLLLLLLLLLLLLLLD../.HLLDDDDDDDDDDDDDDDLLLLLFD../HLLDBBBBBBBBBBBBBBBDLFFLFD../HLLDHLLLLLLLLLLLLLBDLFFLFD../HLLDFFFFFFFFFFFFFFBDLFFLFD../HLLDBBBBBBBBBBBBBBBDDeeLFD../HLHLLLLLLLLLLLLLLLLLDqfLFD../HLFFFFFFFFFFFFFFFFFFFFFBBD../.FDDDDDDDDDDDDDDDDDDDDBBBD../.FBBDqqqqqqqqqqqqqDDBBBBBD../.BBBDqkkkkkkkkkkkkqDBBBDBD../..BBDDDDDDDDDDDDDDDDBBBDB.../..DDDBBBBBBBBBBBBBBBBBDDD");
  sprite(5, 13, "...kkkkkkkkkkkkkkk../..kwppppppppppppck./..kppzzzzppppppck../.kwpppppppzzpppck../.kpppzzzzzzzppck.../kwwppppppppppcck.../kcccccccccccccq..../.qqqqqqqqqqqqq");
  box("s", 22, 6, 2);
  box("j", 23, 8);
  box("F", 24, 13, 2);
  box("F", 24, 15, 2);
}

function plant(ctx, x, y, w, h, theme) {
  const { sprite } = drawing(ctx, x, y, theme);
  // An aspidist in clay: earlier leaves cover the earth, two petioles are exposed.
  sprite(1, 8, "..TTTTTT.../.TRrbbRRT../.TrrbbbrR../..RRTTRRr../..TTTRRrr../...TTRRr.../...TRRrr.../....rrrSS");
  sprite(-1, -2, ".......VY....../.......VAG...../..YV...VAG...../..YVAG..AG..VY/...VVAG.AG.YVAG/.YV..VAGAG.VAG/.YVVA.VAAGVAG../..VVAAG.GVAG.../...VVAG.GG...V/.....GAGG..VYV/...YV.GGG.VAG../..YVAAGAGVAG.../...VG..GAAG..../.......GG");
}

export const studioObjects = { coffee, bench, stool, shelf, materials, pinboard, cupboard, printer, plant };
