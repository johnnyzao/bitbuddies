// Original BitBuddies art. The grill and pigments accompany the parts of the old building.
const pigments = {
  i: "#383639", d: "#54423d", b: "#75513e", n: "#986646", m: "#b88155",
  t: "#c99765", l: "#dfb483", h: "#efd09b", u: "#815d4c", v: "#ad805e",
  a: "#504e43", o: "#897347", g: "#b29254", j: "#e7ca81", J: "#f6dea1",
  q: "#34494c", k: "#486664", e: "#628782", s: "#91ada2", f: "#c4d2bb",
  p: "#e9dbc2", w: "#fbedd0", c: "#cbbfa6", z: "#a59c88", D: "#756d62",
  M: "#b8a995", H: "#f2e4c8", r: "#a55543", R: "#d48362", T: "#783e36",
  B: "#597181", L: "#92b5bb", N: "#40546a", U: "#75919b", I: "#283744",
  F: "#719058", G: "#435c49", P: "#acb577", O: "#bd8a40", S: "#30292e38",
};

function piece(width, height, draw) {
  return {width, height, paint(ctx, x, y, variant, state = 0, seed = 0) {
    function rect(ink, dx, dy, w = 1, h = 1) {
      ctx.fillStyle = pigments[ink];
      ctx.fillRect(x + dx, y + dy, w, h);
    }
    function stamp(dx, dy, rows) {
      rows.split("/").forEach((row, yy) => {
        for (const run of row.matchAll(/([^.])\1*/g))
          rect(run[1], dx + run.index, dy + yy, run[0].length);
      });
    }
    draw({rect, stamp}, variant, state, seed);
  }};
}

// Edges rounded into steps, without smoothing.
function bevel({rect}, ink, x, y, w, h, step = 1) {
  rect(ink, x + step, y, w - 2 * step, h);
  rect(ink, x, y + step, w, h - 2 * step);
}

function panel({rect}, x, y, w, h, edge, face, light, dark) {
  rect(edge,x,y,w,h);
  rect(face,x+1,y+1,w-2,h-2);
  rect(light,x+1,y+1,w-3);
  rect(light,x+1,y+2,1,h-4);
  rect(dark,x+2,y+h-2,w-3);
  rect(dark,x+w-2,y+2,1,h-3);
}

const cup = ".pppp../wdbbpc./wcrrpcp/wpppc.p/.cpccz./..zzz..";
const book = ".pppppppp../.wBBUUpppc./.pBBUUpppc./.pBBUUpppc./.ppppppppc./.ccczzzzzz.";
const leafPot = "...P..F../.FPF.FGG./..GFGG.../...FG.P../..F.GFG../..tttttt/..Rmmmnb/...rnnn../...rbbd";
const bottle = "..cc../..gg../..ee../.sfek./.sekk./.wpwk./.wwpk./.sekk./..qq..";
const spout = "....sssss../...sffsssk./...fkk..ek./...sk...kk./...sk...q../.sssk....../.fseess..../..kkkqq";

function elevator(p,variant,state) {
  const {rect,stamp} = p;
  // Brass flag with floor indicator and bow shot of lioz.
  rect("D",2,5,49,46); rect("M",3,4,47,45);
  rect("c",4,3,44,45); rect("p",5,3,42,2);
  bevel(p,"d",17,0,19,8,2); bevel(p,"g",18,1,17,6);
  rect("a",21,2,11,4);
  stamp(24,2, state===4 ? "j.j/j.j/.j." : ".j./jjj/j.j");
  rect("D",8,8,37,41); rect("q",9,9,35,39);
  rect("k",10,11,33,33); rect("e",12,12,29,19);
  panel(p,15,15,23,13,"k","e","s","k");
  rect("o",11,31,31,2); rect("j",12,31,29);
  rect("q",11,34,31,9); rect("b",10,43,33,4);
  rect("t",13,44,26); rect("v",11,46,30);
  const leafWidth = [17,13,9,5,0][state] ?? 17;
  if (leafWidth) {
    for (const dx of [10,44-leafWidth]) {
      rect("d",dx,9,leafWidth,38);
      rect("o",dx,10,leafWidth-1,35);
      rect("g",dx+1,11,leafWidth-3,32);
      rect("j",dx+1,12,1,29);
      for (let offset=4; offset < leafWidth-2; offset+=4) {
        rect("o",dx+offset,13,1,28); rect("g",dx+offset,41,2);
      }
    }
  }
  for (const dx of [2,45]) {
    rect("D",dx,9,5,40); rect("c",dx,10,4,36);
    rect("H",dx,10,1,36); rect("M",dx,21,4); rect("M",dx,35,4);
    rect("c",dx-1,46,7,3); rect("D",dx-1,49,7,2);
  }
  rect("p",3,6,45); rect("M",6,7,39);
  rect("z",7,48,38,3); rect("H",8,48,36); rect("D",9,50,36);
  panel(p,51,24,5,9,"a","g","j","o");
  rect(state===4?"P":"w",53,27,1,2); rect("d",53,30);
}

function doorway(p) {
  const {rect,stamp} = p;
  // The glass flag belongs to the frame, and the span is transparent.
  rect("d",0,2,48,10); rect("n",1,1,46,9); rect("l",2,0,44,2);
  rect("b",3,3,41,7); rect("s",5,4,37,5);
  for (const x of [8,17,26,35]) stamp(x,4,"sff../sf.n./..n../.n.../n");
  for (const x of [0,41]) {
    rect("d",x+1,10,6,35); rect("n",x+1,11,5,31);
    rect("t",x+1,13,2,27); rect("m",x+4,14,1,26);
    panel(p,x,10,7,5,"b","m","l","n");
    panel(p,x,40,7,6,"b","n","t","d");
  }
  rect("d",1,10,46,2); rect("t",3,10,42);
  rect("S",8,46,34); rect("D",7,44,34,2); rect("c",7,44,32);
  stamp(41,26,"jj/gd");
}

function sign(p) {
  const {rect,stamp} = p;
  bevel(p,"S",1,2,60,15,2); bevel(p,"d",0,0,60,15,2);
  bevel(p,"g",1,1,58,13,2); bevel(p,"p",2,2,56,11);
  rect("w",4,3,50); rect("c",5,12,49);
  // Enamel cartridge with caravel medallion; free center for the sign.
  bevel(p,"B",5,3,12,9); stamp(7,4,"...p..../..pw..p/.ppw.pp/pppw.pp/...b..b/.jjjjjj/..oooo");
  rect("M",20,9,28); rect("w",20,10,28);
  rect("o",2,7); rect("j",3,7); rect("o",56,7); rect("j",57,7);
}

function mirror(p) {
  const {rect,stamp} = p;
  const edges=[9,6,4,3,2,1,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,1,2,3,5];
  edges.forEach((cut,y)=>{
    rect("d",cut+1,y+1,26-2*cut); rect("g",cut,y,26-2*cut);
    if(y>1 && y<26) {
      rect("j",cut+1,y); rect("e",cut+2,y,22-2*cut);
      rect("L",cut+3,y,20-2*cut);
    }
  });
  for(let n=0;n<10;n++) {rect("s",14-n,5+n,4); rect("f",17-n,6+n,2);}
  for(let n=0;n<5;n++) rect("s",16-n,17+n,4);
  stamp(10,0,".oggo./.jjgo."); rect("o",7,27,12);
}

function wallShelf(p,variant,state,seed) {
  const {rect,stamp} = p;
  for(const x of [5,44]) stamp(x,15,"ogggg./ogoo../ogo.../og..../oa..../a");
  rect("d",1,14,53,4); rect("n",0,12,53,4); rect("l",1,12,51,2);
  rect("t",2,14,48); rect("b",2,16,49);
  if(seed===1) {
    stamp(3,4,leafPot); stamp(19,4,bottle); stamp(27,4,bottle);
    stamp(39,7,cup);
  } else if(seed===2) {
    stamp(4,7,cup); stamp(13,7,cup);
    panel(p,24,1,13,14,"b","p","l","D"); stamp(27,4,".UUU./U.L.U/..U../.U.U./U.L.U/.UUU.");
    stamp(41,4,leafPot);
  } else {
    for(const [x,y,ink] of [[4,5,"B"],[8,3,"r"],[12,6,"e"]]) {
      rect("d",x,y,4,14-y); rect(ink,x,y,3,13-y); rect("p",x,y+2,2);
    }
    stamp(21,4,leafPot); stamp(40,4,bottle);
  }
}

function kitchen(p,y,drawers=false) {
  const {rect,stamp} = p;
  rect("S",3,y+9,29,16); rect("d",2,y+8,29,16); rect("k",3,y+8,27,14);
  rect("s",4,y+9,1,12); rect("e",5,y+10,24,11);
  if(drawers) {
    for(const yy of [y+9,y+15]) {
      panel(p,5,yy,23,6,"k","e","s","k"); rect("o",13,yy+2,7,2); rect("j",13,yy+2,6);
    }
  } else {
    for(const x of [5,17]) {
      panel(p,x,y+9,12,13,"k","e","s","k");
      rect("g",x===5?x+8:x+3,y+12,2,2); rect("j",x===5?x+8:x+3,y+12);
    }
  }
  rect("q",4,y+22,25,2); rect("e",5,y+22,22);
  rect("D",0,y+1,32,9); rect("c",0,y,31,8); rect("p",1,y+1,29,6);
  rect("H",1,y,28); rect("w",1,y+7,29); rect("z",1,y+8,30);
  stamp(20,y+2,"...ccccc/ccc....."); rect("c",4,y+5,4);
}

function counter(p,variant) { kitchen(p,0,variant==="drawers"); }

function kitchenSink(p) {
  kitchen(p,7);
  const {rect,stamp}=p;
  bevel(p,"z",2,8,18,7); bevel(p,"f",3,8,16,6);
  bevel(p,"k",4,9,14,4); rect("e",6,10,10,2); rect("s",9,12,6);
  rect("q",12,11,2); stamp(3,1,spout);
  for(const x of [22,24,26,28]) rect("M",x,9,1,4);
}

function coffeeMachine(p,variant,state) {
  kitchen(p,18);
  const {rect,stamp}=p;
  bevel(p,"q",3,6,25,18); bevel(p,"e",3,5,24,17);
  rect("s",4,6,3,14); rect("k",23,7,3,14); rect("q",8,11,15,10);
  rect("d",9,13,13,6); rect("b",10,14,10,4);
  bevel(p,"a",4,4,23,8); bevel(p,"r",4,4,22,6); rect("R",6,4,16,2);
  for(const x of [8,12]) stamp(x,6,".ww./wjgw/.gg.");
  rect(state?"P":"j",21,7,2,2);
  rect("D",11,11,8,2); rect("g",13,12,3,2); rect("a",17,12,6);
  rect("z",5,21,20,2); for(const x of [7,10,13,16,19,22]) rect("a",x,21);
  stamp(11,16,cup);
  if(state) {
    rect("O",14,14,1,4); rect("b",15,17,1,2);
    stamp(16,0,".c.../c...c/.c.c/..c");
  } else stamp(6,1,".ppp./wpwpw/.cpc.");
}

function microwave(p) {
  kitchen(p,11);
  const {rect,stamp}=p;
  bevel(p,"q",1,1,30,15); bevel(p,"z",1,0,29,15);
  rect("c",2,1,26,3); rect("H",3,1,19);
  panel(p,3,4,19,10,"D","N","q","q"); rect("B",5,6,14,5);
  stamp(5,6,"...UUU..../..UUU...U/.UU....U");
  rect("p",21,5,2,7); rect("k",25,5,3,2); rect("P",25,5,2);
  stamp(24,9,".cc./cwpc/.zz."); 
}

function fridge(p) {
  const {rect,stamp}=p;
  bevel(p,"S",4,3,25,42,2); bevel(p,"D",1,0,26,44,2);
  bevel(p,"s",1,0,25,42,2); rect("f",3,1,19,3); rect("s",2,4,22);
  for(const [y,h] of [[5,12],[19,22]]) {
    bevel(p,"k",2,y,23,h); bevel(p,"f",2,y,22,h-1);
    rect("w",4,y,15); rect("s",23,y+2,1,h-4);
    rect("s",4,y+h-2,18);
  }
  for (const y of [11,21]) stamp(5,y,".gg../joo../joo../.ga..");
  stamp(15,21,".pppppp./.wrpppc./.pwpppc./.pBBppc./.pppppc./..zzzzz.");
  rect("q",4,42,3,2); rect("q",21,42,3,2);
}

function vending(p) {
  const {rect,stamp}=p;
  bevel(p,"S",4,3,29,46,2); bevel(p,"q",1,0,30,47,2); bevel(p,"e",2,0,27,45);
  rect("s",3,1,23,2); rect("k",27,4,2,39);
  bevel(p,"p",4,4,21,6); stamp(7,5,"...rr....ooo..../..rRrr..ojjoo.../.rRRrrr..oo");
  panel(p,3,11,21,25,"q","N","B","I");
  for (const [row,items] of [[0,["R","j","P"]],[1,["p","L","R"]],[2,["j","R","f"]]]) {
    items.forEach((ink,column)=>{
      const x=6+column*5, y=13+row*7;
      rect("I",x+1,y+1,4,5); rect(ink,x,y+1,4,4);
      rect(row===1?"s":"p",x+1,y,2); rect("w",x+1,y+2,2);
    });
    rect("U",5,18+row*7,17);
  }
  rect("f",25,12,3,5); rect("k",25,13,2,2); rect("g",25,21,2,3);
  rect("q",5,38,19,5); rect("D",6,38,17); rect("s",7,42,15);
}

// Each value indicates the indentation of both sides in a silhouette line.
function profile({rect}, color, x, y, w, insets) {
  insets.forEach((inset,i)=>rect(color,x+inset,y+i,w-2*inset));
}

function cafeTable(p) {
  const {rect,stamp}=p;
  stamp(7,11,".......aa......../......ooga......./......agaa......./......aoqa......./......aoqa......./......ojga......./.....aoggaa....../...aggoaoggaa..../.aoggga..aoggaa../.gga.......agga../.aa.........aaa");
  const shape=[9,5,3,1,1,0,0,0,1,1,3,5,9];
  profile(p,"d",0,2,32,shape); profile(p,"g",0,1,32,shape); profile(p,"p",0,0,32,shape);
  rect("w",7,2,16); rect("M",23,5,5); rect("c",20,6,4); rect("c",4,9,8);
  // Pires and pecks on top of the stone.
  stamp(17,4,"..pppp../.wbbcp../.wbncpc./..pcpc../wpppppc./.ccccz..");
}

function bentwoodBack(p,x,y,rear) {
  const {rect,stamp}=p;
  stamp(x,y,"...bbbbbbbb.../..bttlllltnb../.bmb......bnb/.ln........mb/tm..........nb/tm...bbbb...nb/tm..btttnb..nb/.mb.nb..mb.bn/.mb.nb..mb.bn/..mbnb..mbbn../..nmn....mnb../..nb......bb");
  if(rear) { rect("n",x+1,y+7,2,5); rect("b",x+11,y+7,2,5); }
}

function cafeChair(p,variant="down") {
  const {rect,stamp}=p;
  if(variant==="left"||variant==="right") {
    const east=variant==="right";
    const back=east?3:17;
    for(const x of [4,17]) {
      rect("b",x,13,2,9); rect("t",x,16,1,5); rect("d",x+1,21,2,2);
    }
    rect("b",6,19,11); rect("m",7,18,10);
    bevel(p,"b",2,10,18,6,2); bevel(p,"t",2,9,18,6,2);
    rect("l",5,10,12); rect("n",4,14,14);
    rect("b",back,2,3,12); rect("t",back,3,1,10);
    stamp(back-1,0,".bb./ttnb/.lmb/.tnb");
    rect("n",east?back+2:back-1,7,2,4);
    return;
  }
  for(const x of [4,16]) {
    rect("b",x,11,2,11); rect("t",x,16,1,6); rect("d",x,22,2,1);
  }
  rect("m",6,19,10); rect("b",6,20,10);
  if(variant==="down") bentwoodBack(p,4,0,false);
  bevel(p,"b",2,10,18,7,2); bevel(p,"n",2,9,18,7,2);
  bevel(p,"t",3,9,16,5); rect("l",5,10,12); rect("m",6,12,10);
  if(variant==="up") bentwoodBack(p,4,5,true);
}

const blueCloth=["N","B","U","L"], greenCloth=["q","k","e","s"];

function cushion(p,x,y,w,h,cloth) {
  const {rect}=p, [edge,face,top,light]=cloth;
  bevel(p,edge,x,y+1,w,h); bevel(p,face,x,y,w-1,h);
  rect(top,x+2,y,w-5,2); rect(light,x+2,y,w-6);
  rect(top,x+1,y+2,1,h-5); rect(edge,x+2,y+h-1,w-4);
}

function loungeSeat(p,variant,wide) {
  const {rect,stamp}=p, w=wide?72:32, cloth=wide?blueCloth:greenCloth;
  const [edge,face,top,light]=cloth, low=wide?28:30;
  const side=variant==="left"||variant==="right";
  for(const x of [4,w-8]) {
    rect("S",x+2,low-2,5,3); rect("b",x,low-6,5,6); rect("m",x,low-4,2,3);
  }
  if(side) {
    const left=variant==="left", bx=left?21:1;
    // Profile seat; the coast is high and the arm draws a short diagonal.
    bevel(p,"b",2,15,28,11,2); rect("m",4,23,24,2);
    cushion(p,bx,1,10,22,cloth);
    cushion(p,left?2:9,11,21,10,cloth);
    const armProfile=[4,2,1,0,0,0,1,2];
    profile(p,edge,left?2:9,17,21,armProfile);
    profile(p,face,left?2:9,16,20,armProfile);
    rect(top,left?5:12,16,14); rect(light,left?6:13,16,6);
    rect(edge,left?21:9,10,2,7); rect(top,bx+2,5,2,14);
    rect("g",left?5:26,24,2); return;
  }
  const h=wide?25:27;
  bevel(p,"b",2,13,w-4,h-12,2); rect("m",5,h-2,w-11,2);
  rect("l",6,h-2,w-15); rect("d",6,h,w-12);
  if(variant==="up") {
    cushion(p,3,3,w-6,14,cloth);
    cushion(p,1,7,7,14,cloth); cushion(p,w-8,7,7,14,cloth);
    cushion(p,2,11,w-4,h-11,cloth);
    rect(top,6,14,w-12); rect(edge,6,h-4,w-12);
    for(const xx of wide?[18,36,54]:[16]) {rect(top,xx,15,1,h-20);rect(edge,xx+1,16,1,h-20);}
    return;
  }
  const seats=wide?3:1, sw=wide?20:20;
  for(let i=0;i<seats;i++) {
    const x=6+i*sw;
    cushion(p,x,1,sw+1,13,cloth);
    rect(edge,x+6,7,2); rect(top,x+7,8,2);
    cushion(p,x,12,sw+1,9,cloth); rect(top,x+4,16,6);
  }
  for (const xx of [1,w-8]) {
    cushion(p,xx,7,7,16,cloth); rect(light,xx+2,8,3); rect(face,xx+2,12,3,6);
    rect("g",xx+2,22,2);
  }
  if(wide) stamp(51,5,"...bbb.../..bRRrb../.bRjjRrb/bRjjRjRrb/.rRjjRrb/..rRRrb../...rrb");
}

function coffeeTable(p,variant,state,seed) {
  const {rect,stamp}=p;
  for(const x of [5,43]) stamp(x,11,".bbbd/.tnbd/.mnb./.tnb./.mnb./bnb../bd...");
  rect("d",7,15,38,2); rect("m",8,15,36);
  bevel(p,"d",0,3,52,11,2); bevel(p,"b",0,2,51,11,2);
  bevel(p,"t",0,1,50,10,2); rect("l",3,1,43); rect("m",2,6,46);
  rect("l",3,7,42); rect("h",3,10,43);
  stamp(3,3,"....mm.../mmmn..nn/..tttt"); rect("m",34,8,9);
  if(seed===1) {
    stamp(9,4,cup); stamp(33,1,book);
    stamp(29,5,".RRRRRRRR./.rRjjjjjR./.rrRRRRRR./.rrRRRRRR./.pccccccc./..ddddddd.");
  } else {
    stamp(8,2,book); stamp(13,4,book);
    stamp(34,1,"..pppp../.peeep../peesssep/.peeeep./..zzzz..");
  }
}

function pingPong(p) {
  const {rect,stamp}=p;
  for(const x of [7,64]) {
    rect("q",x+3,16,3,12); rect("k",x,24,4,10); rect("s",x,25,1,7);
    rect("q",x,32,5,2); rect("S",x+1,34,6);
  }
  rect("q",9,29,56,2); rect("e",9,29,55); rect("k",37,25,3,5);
  bevel(p,"a",0,6,76,22); bevel(p,"b",0,4,75,22);
  rect("t",1,25,73); rect("n",2,26,71);
  rect("k",1,4,72,20); rect("s",2,5,70,18);
  rect("e",3,6,68,16); rect("f",3,13,68);
  // The net seen from above lets the color of the top pass between the nodes.
  rect("k",39,4,2,20); rect("N",35,1,1,21); rect("q",38,1,1,21);
  for(let yy=2;yy<22;yy+=3) rect("B",36,yy,2);
  rect("p",35,1,1,20); rect("L",37,1,1,20);
  rect("a",34,0,5,3); rect("g",34,0,4);
  rect("a",34,22,6,3); rect("j",34,22,4);
  stamp(58,15,"..rrr.../.rRRrr../rRRRRr../.rRRrb../..rrbmb/.....bnb/......bb");
  rect("c",55,13,3,2); rect("w",55,12,2,2);
}

function beanbag(p,variant="red") {
  const {rect,stamp}=p;
  const cloth={red:["T","r","R","t"],blue:["N","B","U","L"],
    yellow:["o","O","g","j"],green:["G","e","F","P"]}[variant];
  const [edge,face,top,light]=cloth;
  const outline=[11,9,7,6,5,5,4,4,3,2,1,1,0,0,0,0,1,1,2,3,5,8];
  profile(p,"S",2,2,32,outline); profile(p,edge,0,0,32,outline);
  profile(p,face,1,1,30,[10,8,6,5,5,4,4,3,3,2,1,1,0,0,0,1,1,2,3,5]);
  for(const [xx,yy,len] of [[10,2,10],[8,3,9],[7,4,8],[6,5,7],[6,6,6],[5,7,6],[5,8,6],[4,9,6]]) rect(top,xx,yy,len);
  rect(light,11,2,5); rect(top,11,10,7); rect(edge,12,11,8); rect(edge,16,12,6);
  rect(top,17,13,6); rect(top,21,14,4);
  for (const [xx,yy,len] of [[4,15,1],[5,16,2],[7,17,3],[10,18,5],[15,19,9]]) rect(edge,xx,yy,len);
  rect(light,6,15,2); rect(edge,24,11,2); rect(edge,26,10,2);
  stamp(27,14,".pp./pcz.");
}

function arcade(p) {
  const {rect,stamp}=p;
  // Painted wooden flanks, protruding pala and tilted console.
  bevel(p,"S",4,2,25,39,2); rect("d",2,2,25,36); rect("n",2,3,24,33);
  rect("b",3,18,22,12); rect("d",3,28,23,12); rect("N",4,29,21,9);
  rect("B",5,30,19,6); rect("d",3,39,23,2);
  bevel(p,"d",1,0,27,9); bevel(p,"g",2,0,25,7);
  rect("N",4,2,21,4);
  stamp(6,2,".j...w.....j..p../jjj.ww...jjj..pp./.j.www....j..ppp.");
  panel(p,4,8,21,14,"d","I","N","q");
  rect("B",7,10,15,8); rect("N",7,15,15,3);
  stamp(8,10,".j............/........p...../.......pp..w../......ppp.ww../.....ppppwww../.....bbbbbbb../.LL...BBBB");
  bevel(p,"b",0,22,29,7); bevel(p,"t",0,21,28,6);
  rect("n",2,26,24); rect("d",6,21,2,4); stamp(4,19,".RR./Rrrr/.rr.");
  stamp(17,22,".jj..RR./jgo.Rrr./.oo..rr.");
  stamp(10,30,".qggggq./qggggggq/qgqqqqgq/.gaaaag./..gggg..");
  rect("m",2,7,1,14); rect("t",1,22,1,4); rect("u",26,8,1,13);
}

function toiletStall(p,variant,state) {
  const {rect,stamp}=p;
  // The open room shows the storeroom, the toilet and the tiles on the floor.
  rect("S",3,5,41,40); rect("D",1,1,41,41);
  rect("p",3,2,36,24); rect("c",3,24,36,14); rect("M",4,35,35,5);
  for(const yy of [7,14,21]) rect("c",3,yy,36);
  for(const x of [8,17,26,35]) rect("c",x,2,1,21);
  rect("B",3,18,36,3);
  for(const x of [6,15,24,33]) stamp(x,18,".L./LwL/.L.");
  for(const x of [7,17,27,37]) rect("z",x,26,1,12);
  rect("z",4,30,34); rect("z",4,36,34);
  bevel(p,"z",13,10,17,10); bevel(p,"w",13,9,16,9);
  rect("c",15,16,12); rect("g",24,11,3);
  bevel(p,"z",16,19,11,12,2); bevel(p,"p",16,19,10,10,2);
  bevel(p,"D",12,17,19,10,2); bevel(p,"p",12,16,18,10,2);
  bevel(p,"w",13,16,16,8,2); bevel(p,"s",15,18,12,5);
  rect("e",17,18,8); rect("f",17,21,8);
  for(const x of [0,38]) {
    rect("d",x,2,5,41); rect("k",x,2,4,38); rect("s",x,2,2,35);
    rect("c",x,1,4,2); rect("D",x+1,42,3,2);
  }
  rect("c",2,0,37,2); rect("w",2,0,36);
  if(state) {
    panel(p,5,12,33,29,"q","e","s","k");
    panel(p,8,15,26,20,"k","e","s","k");
    for(const x of [14,21,28]) rect("k",x,16,1,17);
    rect("o",28,24,5,3); rect("j",28,24,4); rect("R",30,21,3,2);
    rect("p",15,18,9,4); rect("B",18,19,3,2);
  } else {
    // Round sheet on the left hinge. Pass is to the right.
    for(let x=0;x<9;x++) {
      const lift=Math.floor(x/2);
      rect(x===0?"q":x===8?"k":"e",5+x,12-lift,29);
      rect("s",5+x,12-lift); rect("k",5+x,39-lift);
    }
    rect("s",7,16,1,17); rect("g",11,22,2,3); rect("P",11,19,2,2);
  }
  for(const y of [17,33]) {rect("a",4,y,3,3); rect("g",4,y,2);}
}

function washBasin(p) {
  const {rect,stamp}=p;
  rect("S",5,22,22,8); rect("d",5,13,21,15); rect("b",6,14,19,12);
  panel(p,7,15,16,10,"n","t","l","m"); rect("j",13,17,5); rect("o",14,18,4);
  for(const x of [6,22]) {rect("b",x,25,3,4); rect("n",x,26);}
  const body=[3,1,0,0,0,0,0,1,2,4,7];
  profile(p,"D",0,8,31,body); profile(p,"p",0,6,30,body);
  profile(p,"w",1,6,28,[2,1,0,0,0,0,1,3]);
  bevel(p,"c",3,8,23,6,2); bevel(p,"s",5,8,19,5);
  rect("e",8,8,13); rect("f",8,12,13); rect("D",14,10,2);
  stamp(8,0,spout); rect("g",5,7,3); rect("g",21,7,3);
}

function reception(p, variant) {
  const {rect,stamp}=p;
  // Two pillows from the old door turned into front of the counter.
  rect("S",4,19,72,11); rect("d",2,11,72,17); rect("b",3,12,70,14);
  for(const x of [5,36]) {
    panel(p,x,13,30,12,"n","m","l","b"); panel(p,x+3,15,24,7,"b","n","m","t");
    rect("v",x+5,18,19); rect("m",x+7,19,15);
  }
  rect("m",68,14,3,12);
  stamp(67,17,".gg./gjjg/.oa./.go./.oo.");
  rect("n",3,26,70,2); rect("t",4,26,67); rect("d",5,28,6,2); rect("d",66,28,6,2);
  bevel(p,"d",0,5,76,9); bevel(p,"m",0,4,75,9); rect("l",2,4,70,7);
  rect("v",6,7,13); rect("t",18,8,8); rect("h",2,11,69);
  // The catalogue retains the original entry book. The game places the notebook independently.
  stamp(8,2,"....g..../...jgo.../..ogjgo../.ojggggo/ogjjgggoa/.aaaoaaa/.ddddddd");
  if (variant !== "notebook") stamp(31,2,".pppppp..pppppp./wppppppcpwwppppc/wppzzppcpwzzpppc/wpzzpppcpwppzzpc/wppppppcpwzzzppc/wppzpppcpwpppppc/.cccccczcccccccz/.bbbbbbdbbbbbbbd");
  stamp(58,5,".nnnnnnnn./nlggllllnb/nbjjgtttnb/.bbggbbbb./...ogg....");
}

function bench(p) {
  const {rect,stamp}=p;
  // Seat run with cast iron feet and independent pine rulers.
  for(const x of [5,45]) {
    stamp(x,6,".gg...../.oka..../.gkaa.../.gk.a.../.ok..a../.akeeoa/..kqqaa/..seqa../..ekqa../..eka.../.ekqa.../.eka.a../.ka..aa/aka..aaa");
  }
  for(const [y,w] of [[0,54],[4,54],[9,58],[12,58]]) {
    const x=w===54?2:0;
    rect("d",x+1,y+1,w-1,3); rect("m",x,y,w-1,3);
    rect("l",x+1,y,w-3); rect("n",x+1,y+2,w-3);
    rect("b",x+5,y+1); rect("b",x+w-7,y+1);
  }
  rect("b",7,16,45,2); rect("t",8,16,42); rect("S",5,20,7); rect("S",47,20,6);
  rect("t",14,5,9); rect("n",24,10,6); rect("l",37,13,7);
}

export const commonFurniture = {
  elevator: piece(56,51,elevator),
  door_frame: piece(48,47,doorway),
  sign: piece(61,17,sign),
  mirror: piece(27,29,mirror),
  shelf_wall: piece(54,21,wallShelf),
  counter: piece(32,25,counter),
  counter_sink: piece(32,32,kitchenSink),
  coffee_machine: piece(32,43,coffeeMachine),
  microwave: piece(32,36,microwave),
  fridge: piece(29,45,fridge),
  vending_machine: piece(33,49,vending),
  cafe_table: piece(32,22,cafeTable),
  cafe_chair: piece(22,23,cafeChair),
  sofa: piece(72,29,(p,v="down")=>loungeSeat(p,v,true)),
  armchair: piece(32,31,(p,v="up")=>loungeSeat(p,v,false)),
  coffee_table: piece(52,18,coffeeTable),
  pingpong_table: piece(76,35,pingPong),
  beanbag: piece(34,24,beanbag),
  arcade: piece(29,41,arcade),
  toilet_stall: piece(44,45,toiletStall),
  sink: piece(31,30,washBasin),
  reception_desk: piece(76,30,reception),
  bench: piece(58,21,bench),
};
