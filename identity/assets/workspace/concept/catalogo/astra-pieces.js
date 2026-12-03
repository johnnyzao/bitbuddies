// Original BitBuddies art, drawn on the inside grid. A character is a pixel.
// The letters common to the matrices represent materials under the same light.
const pigments = {
  i: "#383639", d: "#54423d", b: "#75513e", n: "#986646", m: "#b88155",
  t: "#c99765", l: "#dfb483", h: "#efd09b", u: "#815d4c", v: "#ad805e",
  a: "#504e43", o: "#897347", g: "#b29254", j: "#e7ca81",
  q: "#34494c", k: "#486664", e: "#628782", s: "#91ada2", f: "#c4d2bb",
  p: "#e9dbc2", w: "#fbedd0", c: "#cbbfa6", z: "#a59c88",
  r: "#a55543", R: "#d48362", B: "#597181", L: "#92b5bb",
  D: "#756d62", M: "#b8a995", A: "#d3c6ae", H: "#f2e4c8",
};
const shadow = "#30292e40";
const runs = new Map();

function brush(ctx, x, y, theme) {
  function rect(color, dx, dy, w = 1, h = 1) {
    ctx.fillStyle = color === "p" ? theme.paper : pigments[color] || color;
    ctx.fillRect(x + dx, y + dy, w, h);
  }
  function stamp(dx, dy, pattern) {
    let spans = runs.get(pattern);
    if (!spans) {
      spans = [];
      pattern.split("/").forEach((row, rowY) => {
        for (const match of row.matchAll(/([^.])\1*/g)) {
          spans.push([match[1], match.index, rowY, match[0].length]);
        }
      });
      runs.set(pattern, spans);
    }
    for (const [color, rowX, rowY, width] of spans) rect(color, dx + rowX, dy + rowY, width);
  }
  return { rect, stamp };
}

// Neighbouring fibers bypass a knot or deviate along the shaft.
const grain = "....vvvvvv......./..vv......vvv..../vv...vvvv....vvvv/.......ttt";
const knot = "..nnn..../nvtttnn../..nnn..nn";
const handle = ".oggo./ojggoa/aiiiia/.dddd.";
const cup = ".wwp.../wdbnpg/wdbnpcg/.cfsp.g/.sespga/..keka";

function monitor({rect, stamp}, x, y) {
  rect(shadow,x+2,y+10,19,3);
  rect("q",x+7,y+9,5,4);
  rect("s",x+8,y+10,2,2);
  rect("q",x+4,y+12,12);
  rect("B",x+5,y+11,9);
  stamp(x,y,
    ".sssssssssssssssss../sqqqqqqqqqqqqqqqqqi/skLLLLLLLLLLLLssski/skfffffffLLLLsssski/" +
    "skLLsssLLLLkkLLsski/skLLssLLLkkLLLLsski/skLLssLLkLLLLLLsski/skLLLLLLLLLLLLLsski/" +
    "sksssssssssssssssqi/sBBBBBBBBBBBBBBBfqi/.qqqqqqqqqqqqqqqqi.");
  stamp(x+3,y+2,"kkkB.../sLsL.../sLsL.../sLLL");
  stamp(x+10,y+4,"ffsss./Lssss./LLLLs.");
}

function counter(ctx,x,y,w,h,theme) {
  const {rect,stamp} = brush(ctx,x,y,theme);
  for (const dx of [4,w-20]) {
    rect(shadow,dx+2,15,17,h-13);
    rect("d",dx,12,16,h-12);
    rect("n",dx+1,14,14,6);
    rect("u",dx+2,18,12);
    rect("m",dx+2,19,9);
    rect("b",dx+13,15,2,6);
    rect("d",dx,21,3,2);
    rect("d",dx+12,21,3,2);
    stamp(dx+5,15,".ggg./gooog/.aaa.");
  }
  rect("i",0,1,w,14);
  rect("b",0,0,w-1,14);
  rect("t",1,1,w-3,11);
  rect("l",2,0,w-5);
  rect("n",2,11,w-4);
  for (const [dx,span] of [[3,24],[31,21]]) {
    rect("m",dx,2,span,9);
    rect("b",dx+1,3,span-2,6);
    rect("n",dx+2,4,span-4,5);
    rect("v",dx+3,5,span-6,3);
    rect("t",dx+3,8,span-6);
    rect("h",dx+1,9,span-2);
    rect("l",dx+span-2,4,1,5);
    rect("m",dx+5,6,6);
  }
  rect("n",28,1,1,11);
  rect("l",29,1,1,10);
  rect("h",3,12,46);
  rect("t",49,12,12);
  rect("n",1,13,w-4);
  rect("d",1,14,w-2);
  stamp(54,2,"..oogo./.ogjgga/.gjsgoa/.osogoa/.gjioga/.ogioga/..ogoa./...aa..");
  stamp(0,3,".oo/jgo/.ao");
  stamp(0,9,".oo/jgo/.ao");
  // Reception terminal based on the console, with built-in ivory keyboard.
  stamp(7,-2,
    ".eeeeeeeeeeeeee../effffffffffffsek./eskqqqqqqqqksek./eskssseesssksek./" +
    "eskseesseeeksek./eskqqqqqqqqksek./esfffffffffssek./.seessssseekkek./" +
    ".sffcfcfcfcfsek./sffccfcccfcffek./sseeeeeeeeeeeek./.kkkkkkkkkkkkkq.");
  stamp(34,8,"..ccccccccc../.wwwwpwwwwwz./.psssppsssppz/.pzzpppzzpppz/.pzzzppzzsppz/.cccczccccczz/..uuuuuuuuuuu");
}

function desk(ctx,x,y,w,h,theme) {
  const {rect,stamp} = brush(ctx,x,y,theme);
  // The shadow ends next to each foot and leaves the ground visible between the easels.
  for (const dx of [5,w-17]) {
    rect(shadow,dx,21,5,2);
    rect(shadow,dx+10,21,5,2);
    stamp(dx,12,
      "....ddbd..../....bmmb..../...blbdnb.../...lmbdnb.../..bm..dbnb/" +
      "..lm..ddnb../.bmtttmmmb../.lmnbbbbnbb./bln......nbb/lmb......bnb/bb........db");
  }
  rect("i",1,2,w-1,12);
  rect("n",0,1,w-1,12);
  rect("t",1,0,w-3,12);
  rect("l",1,0,w-4);
  rect("m",1,4,w-3);
  rect("l",2,5,w-6,3);
  rect("v",1,8,w-3);
  rect("h",1,11,w-5);
  rect("m",2,12,w-4);
  rect("d",3,13,w-5);
  stamp(43,0,grain);
  stamp(2,8,knot);
  rect("l",17,2,13);
  rect("t",4,6,9);
  stamp(6,2,".uuuuuuuuuu./.opggggpppcu/.pgjjgppppcu/.pckkppzzpcu/.pcpppzzzpcu/.pczzzppppcu/.pppppzzppcu/.ccccccccccu/..nnnnnnnnnn");
  monitor({rect,stamp},24,-3);
  stamp(23,10,".ssssssssssssssi/sfcfcfcfcfcfcfsi/sccccccccccccccq/.qqqqqqqqqqqqqqi");
  stamp(43,9,".ss./sfsk/sskk/.qq.");
  stamp(52,5,cup);
}

function plan({rect,stamp}, x, y) {
  // Quotas, spans, partitions and caption of the building lift.
  rect("u",x+2,y+2,48,17);
  rect("c",x,y,47,17);
  rect("p",x+1,y,46,16);
  rect("w",x+1,y,21);
  rect("w",x+24,y,22);
  rect("c",x+23,y+1,1,14);
  rect("w",x+24,y+2,1,14);
  rect("c",x+1,y+9,44);
  rect("w",x+10,y+10,12);
  const lines = [
    [5,4,28,1],[36,4,4,1],[5,4,1,9],[39,4,1,8],[5,12,7,1],[15,12,14,1],
    [32,12,8,1],[15,5,1,3],[15,10,1,2],[16,8,6,1],[26,5,1,3],[26,8,7,1],
    [30,9,1,3],[7,2,14,1],[26,2,13,1],[3,5,1,7],
  ];
  for (const [dx,dy,width,height] of lines) rect(dy===2||dx===3?"z":"k",x+dx,y+dy,width,height);
  stamp(x+6,y+5,"L....../....sss/....s.s");
  stamp(x+34,y+13,"zzzzzzzzz/zppzpspsz/zzzzzzzzz");
  stamp(x+11,y+11,".s./s../s..");
  rect("B",x+6,y+14,6);
  rect("z",x+13,y+14,3);
}

function review(ctx,x,y,w,h,theme) {
  const {rect,stamp} = brush(ctx,x,y,theme);
  for (const dx of [7,w-15]) {
    rect(shadow,dx+2,h-4,9,5);
    stamp(dx,h-8,".bbbbb../.nmmnb../.lmnb.../.tmnb.../.tnnb.../tmnb..../nbbb..../ddd");
  }
  rect("b",6,h-8,w-13,3);
  rect("m",7,h-8,w-15);
  rect("d",8,h-6,w-17);
  rect("n",19,h-7,15);
  rect("n",72,h-7,19);
  rect("d",1,1,w-1,22);
  rect("n",0,1,w-1,21);
  rect("t",1,0,w-3,20);
  rect("l",2,0,w-5);
  rect("m",2,6,w-5);
  rect("l",1,7,w-3,6);
  rect("m",2,13,w-5);
  rect("t",1,14,w-3,6);
  rect("h",2,19,w-5);
  rect("m",2,20,w-4,2);
  rect("b",3,22,w-5);
  for (const [dx,dy] of [[2,2],[71,2],[89,9],[5,14],[65,15]]) stamp(dx,dy,grain);
  stamp(93,16,knot);
  // Top pillows, square pins and wear on the edge of work.
  for (const dx of [4,w-6]) {
    rect("v",dx,1,1,18);
    rect("l",dx+1,2,1,14);
    for (const dy of [3,15]) {
      rect("b",dx-2,dy,2);
      rect("l",dx-2,dy+1);
    }
  }
  rect("n",12,20,3);
  rect("n",57,20,6);
  rect("t",62,21,5);
  rect("n",94,20,2);
  plan({rect,stamp},19,1);
  // Buxo rule in a diagonal bed, with shade and engraved subdivisions.
  for (let i=0;i<30;i++) {
    const ry=10+Math.floor(i/5);
    rect("b",49+i,ry+2);
    rect("g",49+i,ry,1,2);
    rect(i%5===0?"a":i%2===0?"o":"j",49+i,ry);
  }
  stamp(6,6,cup);
  // Three partially overlapping design samples and carpenter pencils.
  rect("d",84,4,12,10);
  rect("c",83,3,12,10);
  rect("k",84,4,10,6);
  rect("s",85,5,7);
  rect("u",89,8,12,10);
  rect("w",88,7,12,10);
  rect("r",89,8,10,6);
  rect("R",90,9,5);
  rect("z",90,15,4);
  stamp(74,6,".....bd/...RRb./.RRrb../hnb....");
  rect("h",7,21,7);
  rect("v",81,21,16);
}

function drawer(ctx,x,y,w,h,theme) {
  const {rect,stamp} = brush(ctx,x,y,theme);
  const wide=w>20;
  const top=wide?4:7;
  rect(shadow,2,3,w,h-1);
  rect("d",1,1,w-1,h-1);
  rect("b",1,top,w-2,h-top-2);
  rect("m",1,top,1,h-top-3);
  rect("d",2,h-2,3,3);
  rect("d",w-5,h-2,3,3);
  rect("n",0,1,w,top);
  rect("t",1,0,w-2,top-2);
  rect("l",2,0,w-4);
  rect("h",1,top-2,w-3);
  rect("d",1,top,w-2);
  const middle=Math.floor(w/2);
  for (let row=0;row<3;row++) {
    const yy=top+1+Math.floor(row*(h-top-3)/3);
    const next=top+1+Math.floor((row+1)*(h-top-3)/3);
    rect("d",2,yy,w-4,next-yy);
    rect(row===1?"v":"m",3,yy,w-6,next-yy-1);
    rect("t",3,yy,w-7);
    rect("b",w-4,yy+1,1,next-yy-2);
    if (wide) {
      rect("g",4,yy+1,4);
      rect("o",w-8,yy+1,4);
      rect("a",5,yy+2,3);
      rect("a",w-8,yy+2,3);
      if (row===0) rect("p",middle-2,yy+1,4,2);
    } else {
      const handleY=yy+Math.floor((next-yy-3)/2);
      stamp(middle-3,handleY,handle);
      if (row===0) {
        rect("c",3,yy+1,3,2);
        rect("p",3,yy+1,2);
      }
    }
  }
  if (wide) {
    rect("v",6,1,8);
    rect("l",16,2,5);
  } else {
    stamp(3,1,".sssssse./skkssssek/sspfffsek/.eeeeekk.");
  }
}

function side(ctx,x,y,w,h,theme) {
  const {rect,stamp}=brush(ctx,x,y,theme);
  rect(shadow,4,h-1,4,2);
  rect(shadow,w-6,h-1,4,2);
  stamp(2,7,".bb.../.lmb../..nb../..lmb/..nb../..nmb/.lmnb/.bbbd");
  stamp(w-7,7,".dnb./.mnb./.bnb./.mn../.bn../.mnb./.bnb./.ddd.");
  rect("d",6,12,w-12,2);
  rect("m",6,12,w-13);
  stamp(0,0,"...lllllllllllllllt.../.llttttttttttttttttn../ltttttvvvvvtttttttttn/ttttvvttttttttttttttnb/ttttttttttttttttttttnb/ltttttttttttttttttttnb/.ltttttttttttttttttnb/.mhllllllllllllllltnb/..nmttttmmmmmmmmmmbb../...dbbbbbbbbbbbbbbd");
  stamp(7,0,".sssssss../skwwpffek./skeeeekek./skfekRkek./sksfRekek./swwppppck./.kkkkkkqq.");
}

function kitchen(ctx,x,y,w,h,theme) {
  const {rect,stamp}=brush(ctx,x,y,theme);
  rect(shadow,2,3,w,h-1);
  rect("d",1,2,w-1,h-2);
  // Glassed modules of seven pixels, with two brush strokes in mirror.
  rect("z",0,0,w,11);
  for (let i=0;i<5;i++) {
    const xx=1+i*7;
    rect(i%2===0?"f":"p",xx,1,6,8);
    stamp(xx,1,i%2===0?"ww...s/.ss..e/..e.ek/s..ke./es.k../kee..s/.k..s./...ee.":
      "ww...s/e..ss./ke.e../.ek..s/..k.se/s..eek/.s..k./.ee...");
  }
  rect("D",0,10,w,2);
  rect("M",1,11,w-2,h-16);
  rect("A",1,12,w-4,h-17);
  rect("H",1,12,1,h-19);
  rect("H",2,12,w-6);
  rect("M",w-3,13,1,h-19);
  stamp(30,22,".MM./..M./..M./.M../M...");
  stamp(2,49,".M...../..MM.../....MMM");
  stamp(29,51,"...M./..M../MM...");
  // The profile of the narrow cut to the bottom of the cut vat.
  stamp(3,16,
    "...HHHHHHHHHHHHHHHHHHHHHHH.../.HHAAAAAAAAAAAAAAAAAAAAAAAMM/" +
    ".HADDDDDDDDDDDDDDDDDDDDDDDAM./HADaqqqqqqqqqqqqqqqqqqqqqDaAM/" +
    "HADqkkkkkkkkkkkkkkkkkkkkkqDAM/HADqkeeeeeeeeeeeeeeeeeekkqDAM/" +
    "HADqkesesssssssssssssssekqDAM/HADqkesAAssssssssssssseeekDAM/" +
    "HADqkesAsssssssssssssseeskDAM/HADqkessssssssssssssseesskDAM/" +
    "HADqkesssssssssssssssseeskDAM/HADqkessssssssssssssseesskDAM/" +
    "HADqkessssssssssssssseesskDAM/HADqkesssssssssssssseeesskDAM/" +
    "HADqkeessssssssssssseeesskDAM/HADqkeeeesssssssssseeessskDAM/" +
    "HADqkkeeeeeeeeeeeeeesssskDAM./.HADqkkeeesssssssssssssAkDAM./" +
    ".HAADkkkkkssssssssssAAAkDAM../..HAAAADDDDDDDDDDDDDDDAMMM.../" +
    "...HHHHHHHHHHHHHHHHHHHHMM....");
  stamp(19,27,".zz./zkak/aqkz/.zz.");
  // Elbow pecker, with lateral handles and short reflex on the curve.
  stamp(11,9,"...sssss..../..fqffsek.../.sek..sgok../.sek...jgq../.sek...jgq../.sek...goq../.ssk...ooa../sojjs..qfa../sjggoa....../.aaaq");
  stamp(6,14,".gj./joga/.oa.");
  stamp(22,14,".sg./soga/.aa.");
  // Scrabbles open to the vat. Each cut projects shade south.
  for (let i=0;i<6;i++) {
    const xx=4+i*5, rise=Math.abs(2-i);
    rect("M",xx,39+rise,2,9);
    rect("D",xx,39+rise,1,7);
    rect("H",xx+2,39+rise,1,8);
    rect("M",xx+1,47+rise,2);
  }
  stamp(27,42,cup);
  rect("H",3,54,29);
  rect("M",5,53,23);
  // Spell plate, iron discs and two selectors in front.
  rect("D",4,56,29,14);
  rect("k",4,55,28,13);
  rect("f",5,55,26);
  rect("s",5,56,26,11);
  const burner=".aaaaa./aDqqqDa/aqeeeqa/aqkqkqa/aqeeeqa/aDqqqDa/.aaaaa.";
  stamp(8,57,burner);
  stamp(21,57,burner);
  rect("e",6,65,24);
  stamp(10,65,"fak../.qq..");
  stamp(23,65,"fak../.qq..");
  rect("R",18,65);
  rect("H",2,71,w-6);
  rect("M",2,72,w-5);
  rect("D",3,73,w-4);
  rect("b",3,74,w-6);
  rect("n",4,74,12);
  rect("d",18,74,1,2);
  rect("g",12,75,4);
  rect("o",21,75,4);
}

export const studioDetails = { counter, desk, review, drawer, side, kitchen };
