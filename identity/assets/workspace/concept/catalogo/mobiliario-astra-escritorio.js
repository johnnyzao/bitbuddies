// Furniture from the old BitBuddies building. Design of GPT-6.2 Astra at robot scale.
const ink = "#383639", iron = "#34494c", petrol = "#486664", enamel = "#628782";
const sage = "#91ada2", mist = "#c4d2bb", shell = "#e9dbc2", chalk = "#fbedd0";
const bark = "#54423d", umber = "#75513e", oak = "#986646", pine = "#c99765";
const honey = "#dfb483", lightwood = "#efd09b", bronze = "#897347", brass = "#b29254";
const gold = "#e7ca81", clay = "#a55543", coral = "#d48362", blue = "#597181";
const sea = "#92b5bb", putty = "#a59c88", stone = "#cbbfa6";

const marks = {
  i:ink, q:iron, k:petrol, e:enamel, s:sage, f:mist, p:shell, w:chalk,
  d:bark, b:umber, n:oak, t:pine, l:honey, h:lightwood, o:bronze, g:brass,
  j:gold, r:clay, R:coral, B:blue, L:sea, z:putty, c:stone,
};

function sprite(width, height, draw) {
  return { width, height, paint(ctx, x, y, variant, state, seed = 0) {
    function rect(color, dx, dy, w = 1, h = 1) {
      ctx.fillStyle = color;
      ctx.fillRect(x + dx, y + dy, w, h);
    }
    function stamp(dx, dy, rows, colors = marks) {
      rows.split("/").forEach((row, i) => {
        for (const part of row.matchAll(/([^.])\1*/g)) {
          rect(colors[part[1]], dx + part.index, dy + i, part[0].length);
        }
      });
    }
    function line(color, x1, y1, x2, y2, thick = 1) {
      const steps = Math.max(1, Math.abs(x2 - x1), Math.abs(y2 - y1));
      for (let i = 0; i <= steps; i++) {
        rect(color, Math.round(x1 + (x2 - x1) * i / steps),
          Math.round(y1 + (y2 - y1) * i / steps), thick, thick);
      }
    }
    draw({rect, stamp, line}, variant, seed);
  }};
}

const finishes = {
  wood: [lightwood,honey,pine,"#b88155",oak,umber],
  white: [chalk,"#e7e0cc","#d6cfbc","#c4baa6","#a99a86","#776d64"],
  dark: [sage,"#77847b","#65726c","#59665f","#49554f","#333e3c"],
};

function planks({rect}, x, y, w, h, f) {
  const [glint,lit,body,fibre,edge,dark] = f;
  rect(dark,x+1,y+1,w-1,h+3);
  rect(edge,x,y+1,w-1,h+2);
  rect(body,x+1,y,w-3,h);
  rect(lit,x+2,y,w-5);
  for (let row=4; row<h-1; row+=5) {
    rect(fibre,x+1,y+row,w-3);
    rect(lit,x+2,y+row+1,w-5);
  }
  for (const [dx,dy,span] of [[5,2,11],[w-17,6,9],[9,h-3,6]]) {
    rect(fibre,x+dx,y+dy,span);
    rect(fibre,x+dx+span,y+dy-1,4);
  }
  // The wooden wires open around the knot of the last board.
  rect(fibre,x+w-20,y+h-4,7);
  rect(fibre,x+w-22,y+h-3,2);
  rect(fibre,x+w-19,y+h-2,6);
  rect(lit,x+w-18,y+h-3,3);
  rect(glint,x+1,y+h-1,w-5);
  rect(fibre,x+2,y+h,w-5);
}

function trestle({stamp}, x, y) {
  stamp(x,y,"...bbnb..../...ltnb..../..nt.bb..../..tn..nb.../.nt...nb.../.tn....nb../nttttttnb../tnbbbbtnb../nb.....tnb/db.....bdb");
}

function notebook({rect}, x, y, cover) {
  rect(bark,x+1,y+1,10,8);
  rect(stone,x,y,10,8);
  rect(cover,x,y,10,6);
  rect(shell,x+3,y+1,5,2);
  rect(umber,x+1,y,1,6);
}
const cup = ".wwww../wcddw../spccsk./sfps.ek/.sssek./..kkk..";
const keyboard = ".sssssssssssssss./sfcfcfcfcfcfcfcs/sccfcfcfcfcfcccs/seeeeeeffeeeeeek/.kkkkkkkkkkkkkk.";
const mouse = ".ss./sfsk/sekk/.qq.";

function monitor({rect,stamp}, x, y, back, seed) {
  rect(iron,x+8,y+10,4,5);
  rect(sage,x+8,y+11,2,3);
  rect(iron,x+4,y+14,13,2);
  rect(enamel,x+5,y+14,10);
  rect(iron,x+1,y,20,12);
  rect(petrol,x,y+1,22,10);
  rect(sage,x+1,y,19);
  if (back) {
    rect(enamel,x+1,y+1,19,9);
    rect(sage,x+2,y+1,16);
    stamp(x+3,y+3,"qq.qq.qq.qq/ee.ee.ee.ee");
    stamp(x+8,y+5,".ssss./skeksk/.kqqk./..kk..");
    rect(iron,x+15,y+9,3);
    stamp(x+16,y+10,"..q/.q./q../q../.qq");
  } else {
    rect(iron,x+2,y+1,18,9);
    rect("#305369",x+3,y+2,16,7);
    rect(sea,x+3,y+2,16);
    rect(petrol,x+4,y+3,3,5);
    rect(mist,x+8,y+4,4+seed%3);
    rect(sage,x+10,y+6,5);
    rect(seed%2 ? coral : gold,x+8,y+7,3+seed%2);
    rect(enamel,x+1,y+10,19);
    rect(gold,x+17,y+10);
  }
}

export const planningComputer = sprite(24,22, g => {
  g.rect("#5e4d4080",3,18,18,3);
  monitor(g,0,0,false,2);
  g.stamp(1,16,keyboard);
  g.stamp(20,17,mouse);
});

function workstation(back) {
  return sprite(62,32, (g,variant,seed) => {
    const {rect,stamp} = g;
    trestle(g,4,22);
    trestle(g,46,22);
    rect(umber,10,23,41,3);
    rect(oak,12,23,37);
    planks(g,0,8,62,13,finishes[variant] || finishes.wood);
    const mx = [21,18,25,16,23,25][seed] ?? 21;
    const side = mx < 20 ? 46 : 4;
    if (back) {
      // The end of the keyboard appears next to the housing, facing north.
      stamp(mx-4,9,keyboard);
      monitor(g,mx,0,true,seed);
      rect(umber,7,20,46,6);
      rect(oak,8,20,44,4);
      rect(pine,9,21,17);
      rect(umber,26,21,2,4);
      rect(brass,9,23,2);
      rect(brass,49,23,2);
    } else {
      monitor(g,mx,0,false,seed);
      stamp(mx+1,16,keyboard);
      stamp(mx+19,17,mouse);
    }
    if (seed%3===0) {
      notebook(g,side,11,blue);
    } else if (seed%3===1) {
      stamp(side,11,"..cccccccc../.wwwwwwwwwz./.wccwccwwwz./.wccccccwwz./.wwwwcwwwwz./.wwccwwwwwz./.wppppppppz./..zzzzzzzzz.");
    } else {
      stamp(side+1,10,"...b..q.../.j.t..R.../.g.R..r.../.ssffss.../.seesek.../..seek..../..kkkk");
    }
    const cx = side===4 ? 51 : 4;
    stamp(cx,11+(seed%2),cup);
  });
}

const upholstery = {
  black:["#81857a","#575e59","#454d49","#333b3b"],
  blue:["#91b3c1","#597d90","#496879","#344e60"],
  red:["#e4a087","#b66e60","#985549","#704041"],
  green:["#a9b18b","#7a926e","#58745d","#3e564a"],
  gray:["#c4c4b5","#a3a497","#84897e","#60685e"],
};

function swivel(forward) {
  return sprite(21,24, ({rect,stamp},variant) => {
    const [a,b,c,d] = upholstery[variant] || upholstery.black;
    const fabric = {...marks,a,b,c,d};
    stamp(1,16,"...kk....kk..kk..../.....e...sk.ek...../......eeeskek....../..qqeeeeekkeeeeqq../.kk...eeekkk...kk../.....ee..k..ee...../....sk...q...ek..../...qq........qq");
    const seat="...aaaaaaaaaa.../.aabbbbbbbbbbaa/abbbbbbbbbbbbbbc/abbbbbbbbbbbbbbc/.abbcccccccccccd/..ccddddddddddd";
    const backrest="..aaaaaaaaaaaa../.abbbbbbbbbbbbc./abbbbbbbbbbbbbbc/abbbbbbbbbbbbbbc/abbbbbbbbbbbbbbc/.abbbbbbbbbbbccd/.abcccccccccccd./..cddddddddddd..";
    if (forward) {
      stamp(3,0,backrest,fabric);
      rect(c,6,4,10);
      rect(a,6,5,8);
      rect(petrol,6,8,2,4);
      rect(iron,14,8,2,4);
      stamp(3,10,seat,fabric);
      stamp(0,9,".ss../sekk./.k.../.k.../.qq");
      stamp(17,9,".ss../sekk./..k../..k../.qq..");
    } else {
      stamp(3,0,seat,fabric);
      stamp(0,5,".ss../sekk./.k.../.k.../.qq");
      stamp(17,5,".ss../sekk./..k../..k../.qq..");
      stamp(2,7,"..aaaaaaaaaaaaaa../.abbbbbbbbbbbbbbcc/abcccccccccccccccd/bccdddddddddddddcd/bccdddddddddddddcd/.ccdddddddddddddd./..cddddddddddddd../...dddddddddddd...",fabric);
      stamp(5,9,".ee.........ee./..kk.......kk../...ekk...kke.../.....eesee...../......skk....../......ekq....../......ekq....../......kkq");
    }
  });
}

function carcass({rect}, w, h) {
  rect(bark,1,2,w-1,h-4);
  rect(umber,2,5,w-4,h-9);
  rect(bark,4,6,w-8,h-12);
  rect(oak,1,4,3,h-7);
  rect(honey,1,5,1,h-9);
  rect(oak,w-5,5,3,h-9);
  rect(pine,w-5,6,1,h-10);
  rect(umber,0,1,w,4);
  rect(pine,1,0,w-3,3);
  rect(honey,2,0,w-6);
  rect(lightwood,1,3,w-4);
  rect(pine,1,h-5,w-4,2);
  rect(bark,2,h-2,4,2);
  rect(bark,w-7,h-2,4,2);
}

const spines = [
  [blue,sea],[clay,coral],[petrol,sage],[bronze,gold],
  ["#777479","#b9a7aa"],["#b18b67",lightwood],
];
function book({rect}, x, base, w, h, id, binder=false) {
  const [dark,light] = spines[id % spines.length];
  rect(ink,x,base-h,w,h);
  rect(dark,x,base-h,w-1,h-1);
  rect(light,x,base-h,1,h-2);
  if (binder) {
    rect(shell,x+1,base-h+2,w-2,3);
    rect(putty,x+1,base-h+3,w-3);
    rect(ink,x+1,base-3,2);
  } else {
    rect(light,x,base-h+2,w-1);
    if(w>3) rect(dark,x+1,base-h+2);
  }
}

function archiveBox({rect},x,base,w) {
  rect(umber,x,base-6,w,6);
  rect(pine,x,base-6,w-1,5);
  rect(honey,x,base-6,w);
  rect(shell,x+3,base-4,w-6,2);
  rect(umber,x+4,base-3,3);
}
function shelf(isBinder) {
  const w=isBinder?29:56, h=isBinder?42:37;
  return sprite(w,h,(g,variant,seed) => {
    const {rect,stamp}=g;
    carcass(g,w,h);
    const levels=isBinder?[17,29,37]:[17,32];
    levels.forEach((base,row) => {
      rect(umber,3,base,w-7,2);
      rect(honey,3,base,w-8);
      if(isBinder && row===2) {
        archiveBox(g,4,base,11);
        archiveBox(g,15,base,9);
      } else {
        let x=5;
        for(let i=0;x<w-9;i++){
          if(!isBinder && i===3 && row===seed%2){
            stamp(x,base-7,".....lt/....ln./...ln../...tn../..tn.../.tn..../.nb");
            x+=8;
            continue;
          }
          const bw=isBinder?5:3+(i+seed+row)%3;
          const bh=isBinder?9+(seed+i)%2:7+(i*2+seed+row)%5;
          book(g,x,base,bw,bh,seed+i+3*row,isBinder);
          x+=bw;
        }
      }
    });
  });
}

const filingCabinet = sprite(24,34, ({rect,stamp}) => {
  rect(iron,1,2,23,30);
  rect(petrol,1,30,3,4);
  rect(iron,18,30,3,4);
  rect(enamel,0,1,22,29);
  rect(sage,1,0,20,4);
  rect(mist,2,0,18);
  rect(mist,1,4,20);
  for(const y of [6,14,22]){
    rect(iron,2,y,19,8);
    rect(enamel,2,y,18,7);
    rect(sage,3,y,16);
    stamp(7,y+1,".ggggg./gjpppgo/.ooooo.");
    stamp(9,y+4,"gooog/.qqq.");
  }
  rect(gold,19,7);
});

const printer = sprite(27,26,({rect,stamp}) => {
  rect(bark,2,18,24,6);
  rect(oak,2,19,23,4);
  rect(umber,3,23,3,3);
  rect(umber,22,23,3,3);
  rect(honey,0,17,27,2);
  rect(bark,1,19,26);
  rect(stone,6,0,15,7);
  rect(chalk,7,0,13,6);
  rect(blue,9,2,7);
  rect(stone,9,4,8);
  rect(iron,1,7,26,10);
  rect(petrol,0,8,27,7);
  rect(mist,2,5,22,7);
  rect(sage,3,6,20,3);
  rect(iron,4,6,17,2);
  rect(chalk,4,9,18);
  rect(shell,1,11,25,4);
  rect(stone,2,15,23,2);
  rect(iron,6,12,14,3);
  rect(shell,7,13,12,3);
  rect(chalk,6,15,12,2);
  stamp(21,11,".kkk/ksjk/.kkk");
  rect(oak,5,21,14);
  rect(brass,12,21,4);
});

const trash = sprite(14,15,({stamp}) => {
  stamp(0,0,"...ssssssss.../.sskkkkkkkkss/skqqqqqqqqqqks/skqfppqqqqqqks/.ssffppkkksse/.seesssssseek/.seekseeseekk/..ekseeseekk../..sesseseekk../..sekesseskq../..sekesseskq../...ekessskq.../...ekessskq.../...seeeeekq.../....kkkkkk");
});

const foliage = {
  d:"#3a5343", k:"#48634d", e:"#628362", s:"#8eaa79", f:"#b6c392",
  b:bark, n:oak, g:brass, j:gold, p:shell, R:coral, r:clay,
};
function leaf({stamp},x,y,rows,reverse=false){
  const pattern = reverse ? rows.split("/").map(r=>[...r].reverse().join("")).join("/") : rows;
  stamp(x,y,pattern,foliage);
}
const broadLeaf = "...ssse./.sseeeek/sseeesek/seeeskek/.eeekkdk/..ekkdk./...kkd..";
const splitLeaf = "....sssse.../..ssseeekk../.sssseeeekk/.se.eese.ekk/see.eeseekkk/seeeees.ek.k/.keeess.ekk/.k.eeseekk../..keesek.k../...ksek.k.../....skkk..../.....kk";
const needles = "...ssssss.../.sseesseek../seeekkseeekk/.ekkkkkkkek/..kk.k..k";
const flower = ".pp./pjjp/.Rr.";
const smallPot = ".RRRRRRRr./RtttttttRr/Rrbbbbbbrr/.Rttttttr./.RtRRRrbr./..RttRrb../..RttRrb../...rrrb...";
function planter({stamp},x,y,seed,wide=false) {
  const colors = [{...marks},{...marks,R:enamel,r:petrol,t:sage,b:iron},{...marks,R:brass,r:bronze,t:honey,b:umber}][seed%3];
  const profile = wide
    ? "..RRRRRRRRRRRR../.RtttttttttttRr./Rrbbbbbbbbbbbbrb/.Rtttttttttttbr./..RtttttttRrrb../..RtRRRRRRRrrb../..RtttttttRrrb../...RttttttRrb.../...RtttttRrrb.../....rrrrrrrb"
    : smallPot;
  stamp(x,y,profile,colors);
}

const smallPlant = sprite(21,22,(g,variant,seed) => {
  const {line}=g;
  const shift=seed-1;
  if (variant==="succulent") {
    const spear="..ss./.ssek/ssekk/.ekk./..kk.";
    leaf(g,7+shift,4,spear);
    leaf(g,11,5,spear,true);
    leaf(g,4,8,"ssse.../.ssekk/..eeekk/...kkkd");
    leaf(g,11,8,"ssse.../.ssekk/..eeekk/...kkkd",true);
    leaf(g,7,9,".ssse./sssekk/.eeskk/..ekk./...kk.");
  } else if (variant==="flower") {
    for(const [tx,ty] of [[4+shift,5],[10,2+seed],[15-shift,6]]){
      line(foliage.k,10,15,tx+1,ty+1);
      leaf(g,tx,ty,flower);
    }
    leaf(g,3,9,"ssse../.seekk/..kkkd");
    leaf(g,11,10,"ssse../.seekk/..kkkd",true);
  } else {
    for(const [bx,by,tx,ty] of [[9,14,1,5+seed],[9,14,4,2+seed],[10,14,10+shift,0],[10,14,17,3+seed],[10,14,19,8]]) {
      line(foliage.k,bx,by,tx,ty);
      for(let j=1;j<=4;j++){
        const xx=Math.round(tx+(bx-tx)*j/6), yy=Math.round(ty+(by-ty)*j/6);
        line(foliage.s,xx-2,yy-2,xx,yy);
        line(foliage.e,xx,yy,xx+2,yy-2);
        line(foliage.k,xx-1,yy,xx+1,yy);
      }
    }
  }
  planter(g,5,14,seed);
});

const tallPlant = sprite(32,41,(g,variant,seed) => {
  const {rect,line}=g;
  const shift=seed-1;
  if(variant==="palm"){
    line(umber,15,33,14+shift,8,3);
    line(pine,15,32,14+shift,8);
    for(const y of [13,17,21,25,29]) rect(oak,15,y,2);
    const crownX=15+shift;
    for(const [endX,apexY,endY] of [[0,7,17],[2,3,9],[7,0,4],[22,0,4],[28,2,9],[30,7,16],[23,9,20],[7,9,20]]){
      const bend=Math.round((endX+crownX)/2);
      line(foliage.s,crownX,9,bend,apexY,2);
      line(foliage.e,bend,apexY,endX,endY);
      for(let i=1;i<=4;i++){
        const tx=Math.round(bend+(endX-bend)*i/5);
        const ty=Math.round(apexY+(endY-apexY)*i/5);
        line(foliage.k,tx,ty+1,tx-1,ty+4-(i%2));
        line(foliage.e,tx,ty,tx,ty+2);
      }
    }
  } else if(variant==="bonsai"){
    line(bark,11,32,19,24,4);
    line(umber,13,31,20,24,2);
    line(bark,19,25,11,18,3);
    line(oak,19,24,12,18);
    line(umber,13,18,19,12,2);
    line(umber,17,23,5+shift,20,2);
    line(umber,17,22,26,17,2);
    for(const [lx,ly,rev] of [[0,16+seed,false],[5,13+seed,true],[19,13,false],[10+shift,9,true],[13+shift,6,false]]){
      leaf(g,lx,ly,needles,rev);
    }
  } else {
    const monstera=variant==="monstera";
    const branches=monstera
      ? [[0,12],[20,6],[4+shift,1],[16,18]]
      : [[2,11],[20,8],[6+shift,1],[14,4],[3,21],[20,18],[8,17]];
    for(const [lx,ly] of branches) {
      line(monstera?foliage.k:umber,15,32,lx+4,ly+5);
    }
    for(const [lx,ly] of branches){
      leaf(g,lx,ly,monstera?splitLeaf:broadLeaf,lx>12);
    }
  }
  planter(g,8,31,seed,true);
});

const glass = sprite(34,32,({rect,line,stamp},variant) => {
  function post(x,y,h) {
    rect(iron,x,y,4,h);
    rect(enamel,x,y,3,h-1);
    rect(sage,x,y,1,h-2);
    rect(gold,x,y+2,3);
  }
  if(variant==="v") {
    // The longitudinal frame has two amounts away in depth.
    for(let i=0;i<18;i++){
      const x=13-Math.floor(i/4), y=i;
      rect("#8dbbb57d",x+1,y+2,5,13);
      rect(mist,x,y,5);
      rect(petrol,x+5,y,1,15);
      rect(stone,x,y+13,5,2);
    }
    post(13,0,15); post(8,17,15);
    line(sea,15,8,12,17); line(mist,14,13,12,18);
    rect(umber,8,31,8);
  } else if(variant==="end") {
    rect(umber,12,27,10,4);
    rect(honey,11,26,10,3);
    post(13,2,25);
    post(17,3,25);
    stamp(11,0,"..gggggg../.gjjjjjgo./ogggggggoo/.oooooood.");
    rect(brass,13,25,7);
    rect(sage,15,6,1,15);
    rect(iron,11,30,11,2);
  } else {
    rect("#87bbb78a",2,12,28,15);
    rect("#d6e6d7b0",3,12,26,2);
    for(const [x,y] of [[6,21],[9,22],[23,19]]){
      line(mist,x,y,x+4,y-6);
    }
    rect(umber,0,29,34,3);
    rect(stone,1,25,32,5);
    rect(shell,1,25,31);
    rect(putty,3,29,27);
    rect(iron,0,10,34,2);
    rect(sage,0,9,32);
    post(0,9,23); post(30,9,23);
    rect(enamel,15,11,2,14);
  }
});

const meetingTable = sprite(91,33,(g,variant,seed) => {
  const {rect,stamp,line}=g;
  for(const x of [7,73]){
    trestle(g,x,23);
    rect(umber,x+5,19,4,6);
  }
  rect(umber,12,25,65,3);
  rect(pine,12,25,62);
  planks(g,0,0,91,21,finishes.wood);
  for(const x of [3,86]){
    rect(oak,x,1,1,18);
    for(const y of [3,16]) rect(umber,x-1,y,2);
  }
  if(variant==="planning"){
    stamp(7,4,cup);
  } else if(variant==="intelligence"){
    // Leave the middle of the worktop clear for the Intelligence Center's glass cube.
    notebook(g,10,7,petrol);
    stamp(72,4,cup);
  } else if(seed%2){
    // Meeting of materials with samples of burel, enamel and ash.
    for(const [x,y,cover] of [[17,4,petrol],[25,8,clay],[37,5,blue],[56,9,brass]]) notebook(g,x,y,cover);
    stamp(72,4,cup);
    line(umber,47,14,58,16); line(gold,47,13,57,15);
  } else {
    rect(umber,24,3,36,16);
    rect(shell,23,2,36,16);
    rect(chalk,24,2,33);
    rect(stone,40,3,1,14);
    rect(chalk,41,3,1,14);
    for(const [x,y,w,h] of [[26,5,12,1],[26,6,1,7],[27,12,6,1],[34,6,1,5],[43,5,12,1],[50,6,1,7],[43,12,12,1]]) rect(blue,x,y,w,h);
    stamp(64,7,cup);
    line(umber,12,14,26,16); line(brass,12,13,25,15);
    rect(clay,54,14,3);
  }
});

const stool = sprite(18,16,({stamp}) => {
  stamp(1,5,"..nn.....nb...../..tn.....nb...../..tn.....nb...../..tn.....nb...../..tnnnnnnb...../..tb...bnnb...../.nt....b.nb...../.tn....b..nb..../.nb.......nb..../nb........bnb.../db.........db");
  stamp(0,0,"....llllllllll..../..llttttttttttnb../.ltttttnnntttttnb/ltttttnllnntttttnb/lttttttnnnttttttnb/.ltttttttttttttnb/..lhlllllllllltnb/...nbbbbbbbbbbnb");
});

const lamp = sprite(23,36,({rect,stamp,line}) => {
  stamp(4,30,"....oooooo...../..ogjjjjjgoo.../.ogjjgggggggo../ogggggoooooogo/.oooooooooood../..dddddddddd");
  rect(bronze,10,11,3,21);
  rect(gold,10,13,1,18);
  rect(brass,10,28,4,4);
  rect(umber,13,27,1,3);
  stamp(0,0,".........oggo........../........ogjjgo........./.....pppppppppppp....../....pwpppppppppccp...../....wwpppppppppccc...../...pwwppppppppppcccp.../...wwpppppppppppcccc.../..pwwppppppppppppcccp../..wwpppppppppppppcccc../.pwwpppppppppppppccccp/.wwppppppppppppppccccc/pwwpppppppppppppppccccp/.jjjgggggggggggggggggo/..oooooooooooooooooo");
  line(stone,7,3,4,11);
  line(chalk,8,3,6,11);
  line(stone,14,3,16,11);
  rect(bronze,17,13,1,5);
  rect(gold,17,17,2,2);
});

const cooler = sprite(19,34,({rect,stamp})=>{
  stamp(2,0,"....kkkkkkk..../...kssLLLssk.../..sLLffLLLLsk../.sLfLLLLLLLssk/.sLffLLLLLLsek/.sLffLLLLLLsek/.sLLfLLLLLLsek/.sLLLsseeeeekk/.sLffLLLLLLsek/..sLLsssseeek../...kseeeeekk.../.....kkkkk");
  rect(iron,1,12,18,20);
  rect(stone,0,13,17,18);
  rect(mist,1,12,15,5);
  rect(chalk,1,12,15);
  rect(petrol,3,17,12,9);
  rect(enamel,4,19,10,6);
  stamp(4,16,".LL...RR./.BB...rr./..q....q.");
  stamp(6,21,".www./.pcz./.psz./..zz.");
  rect(shell,2,26,13,4);
  rect(putty,3,28,9);
  rect(iron,2,31,3,3);
  rect(iron,13,31,3,3);
});

function framed({rect},x,y,w,h,field) {
  rect(bark,x+1,y+1,w-1,h-1);
  rect(oak,x,y,w-1,h-1);
  rect(honey,x+1,y,w-3);
  rect(pine,x,y+1,1,h-3);
  rect(umber,x+2,y+2,w-5,h-5);
  rect(field,x+3,y+3,w-7,h-7);
  rect(honey,x+2,y+h-4,w-5);
  rect(oak,x+3,y+h-3,w-6);
}
const whiteboard = sprite(64,29,(g)=>{
  const {rect,stamp}=g;
  framed(g,0,0,64,27,"#e1e2cd");
  rect(chalk,4,3,54);
  for(const [x,w,c] of [[6,10,blue],[25,8,clay],[45,10,petrol]]) {
    rect(c,x,6,w,2);
    rect(stone,x,9,14);
  }
  for(const x of [22,42]) rect(stone,x,6,1,15);
  for(const [x,y,c] of [[6,11,gold],[13,11,sea],[6,17,sea],[26,11,coral],[34,15,gold],[46,11,sage]]) {
    rect(putty,x+1,y+1,6,5);
    rect(c,x,y,6,5);
    rect(petrol,x+1,y+2,3);
  }
  rect(iron,14,26,37,2);
  rect(sage,14,25,36,2);
  stamp(19,24,".ksssss./.qqqqqq.");
  stamp(30,24,".rppppp./.dzzzzz.");
  rect(umber,47,27,3,2);
});

function coast({rect,line},x,y,w,h,lighthouse){
  rect(sea,x,y,w,h);
  rect("#bad0c7",x,y+1,w,3);
  rect(shell,x+2,y+3,6);
  rect(mist,x+4,y+2,7);
  rect(blue,x,y+h-6,w,6);
  rect(enamel,x,y+h-5,w,3);
  rect(mist,x+2,y+h-4,5);
  rect(sea,x+w-12,y+h-2,6);
  if(lighthouse){
    const tx=x+Math.floor(w*0.66);
    for(let i=0;i<13;i++){
      const drop=Math.min(4,Math.floor(i/3));
      rect(petrol,x+w-1-i,y+h-5+drop,1,5-drop);
    }
    rect(shell,tx,y+3,4,h-8);
    rect(putty,tx+3,y+3,1,h-8);
    rect(clay,tx,y+6,4,2);
    rect(iron,tx-1,y+2,6,2);
    rect(gold,tx+1,y+2,2);
    rect(clay,tx,y+1,4);
    line(mist,x+6,y+h-6,x+9,y+h-9);
    rect(umber,x+5,y+h-5,7);
  } else {
    // Riverside front with chimneys and the sunny empena of the workshop.
    const roofs=[[0,6],[5,4],[11,7],[18,4],[24,6],[30,3],[36,5]];
    for(const [offset,rise] of roofs){
      if(offset+5>=w) continue;
      const yy=y+h-5-rise;
      rect(stone,x+offset,yy+2,5,rise-1);
      rect(shell,x+offset,yy+2,3,rise-2);
      rect(clay,x+offset,yy+1,6,2);
      rect(coral,x+offset+1,yy,4);
      rect(umber,x+offset+3,yy-1,1,2);
      rect(petrol,x+offset+1,yy+4);
    }
  }
}
const windowItem = sprite(58,30,(g)=>{
  const {rect,stamp}=g;
  framed(g,9,1,40,27,sea);
  coast(g,12,4,33,19,false);
  rect(umber,27,3,3,21);
  rect(shell,27,3,1,21);
  rect(honey,12,11,34,2);
  rect(umber,12,13,34);
  const shutter=(x)=>{
    rect(iron,x,2,9,23);
    rect(enamel,x,1,8,23);
    rect(sage,x,1,1,22);
    for(let y=4;y<22;y+=4){
      rect(petrol,x+2,y,5,3);
      rect(sage,x+2,y,5);
    }
    rect(brass,x+6,7,3);
    rect(brass,x+6,20,3);
  };
  shutter(0);shutter(49);
  rect(putty,6,26,46,3);
  rect(stone,4,25,49,3);
  rect(chalk,5,25,47);
  rect(umber,8,29,43);
  stamp(28,15,".g./.jg/.o.");
});

function disc({rect},color,cx,cy,rx,ry){
  for(let y=-ry;y<=ry;y++){
    const span=Math.round(rx*Math.sqrt(1-y*y/(ry*ry)));
    rect(color,cx-span,cy+y,span*2+1);
  }
}
const clock = sprite(23,24,(g)=>{
  const {rect,line}=g;
  disc(g,bark,11,12,11,11);
  disc(g,bronze,11,11,11,11);
  disc(g,brass,11,10,10,10);
  disc(g,iron,11,10,9,9);
  disc(g,shell,11,10,8,8);
  rect(chalk,7,4,4);
  for(let i=0;i<12;i++) {
    const angle=i*Math.PI/6;
    const xx=11+Math.round(7*Math.sin(angle)), yy=10-Math.round(7*Math.cos(angle));
    rect(i%3===0?iron:bronze,xx,yy,i%3===0?2:1);
  }
  line(iron,11,10,6,7);
  line(iron,11,10,15,5);
  rect(clay,10,9,3,2);
  rect(gold,11,9);
});

// Six small engravings in two paints, inspired by the workshop and the pier.
const posters = {
  code: {
    field:iron, paper:mist, accent:gold,
    cut:"....aa......aa../...aa......aa.../..aa..ppp.aa..../.aa..pp..aa..pp/aa..pp..aa..pp../.aa..ppaa..pp.../..aa..aa..pp..../...aa.aa.pp...../....aaa..pp",
  },
  coffee: {
    field:"#924f42",paper:shell,accent:gold,
    cut:".......p..p...../......p..p....../.......p..p...../...pppppppppp.../...paaaaaaappaa/...ppppppppp..a/....ppppppp..aa/.....ppppppaa.../..aaaaaaaaaaaaa/...ppppppppppp",
  },
  rocket: {
    field:"#36556b",paper:mist,accent:coral,
    cut:"..........ppp.../.........pppp.../........pappp.../.......paappp.../......pppppp..a/....ppppppp...../...aaaappp....../.....ppppa....../....aapp.a....../...aap...a....../..aa",
  },
  cat: {
    field:"#bfa17d",paper:iron,accent:shell,
    cut:"...p......p...../...pp....pp...../...pppppppp...../...paappapp...../....pppppp....../.....pppp......./....pppppp....p/...pppppppp..pp/...ppppappp..p../....pppapppppp../..pppppapppp",
  },
  bug: {
    field:petrol,paper:gold,accent:mist,
    cut:".....a....a...../......a..a....../.....pppppp...../..a.pppapppp.a../...apppappppa.../....pppapppp..../..aapppappppaa../....pppapppp..../...apppappppa.../..a..pppppp..a../......pppp",
  },
  ship_it: {
    field:"#476a78",paper:shell,accent:coral,
    cut:"........p......./.......pp.a...../......ppp.aa..../.....pppp.aaa.../....ppppp.aaaa../...pppppp.aaaaa/........p......./.pppppppppppppp/..pppppppppppp../...aaaaaaaaaa.../aa..pp...pp...aa",
  },
};

const poster = sprite(23,27, (g,variant)=>{
  const {rect,stamp}=g;
  const print=posters[variant] || posters.code;
  rect(umber,1,1,22,26);
  rect(shell,0,0,22,26);
  rect(chalk,1,0,20);
  rect(print.field,2,2,18,19);
  rect(print.accent,4,4,4);
  stamp(3,7,print.cut,{a:print.accent,p:print.paper});
  rect(print.field,3,22,9);
  rect(putty,3,24,13);
  rect(print.accent,17,22,3,2);
});

const painting = sprite(45,25,(g,variant,seed)=>{
  framed(g,0,0,45,25,sea);
  coast(g,4,4,36,16,seed%2===0);
  g.rect(brass,2,2,2);
  g.rect(bronze,41,21,2);
});

const television = sprite(46,26,({rect,line,stamp})=>{
  rect(ink,1,1,45,23);
  rect(iron,0,0,45,23);
  rect(enamel,1,0,42);
  rect("#294651",2,2,41,18);
  rect("#36545f",3,3,39,15);
  for(let i=0;i<3;i++) line("#42606a",4+4*i,12,12+4*i,4);
  rect(petrol,2,20,41,2);
  stamp(5,20,"qq.qq.qq");
  rect(gold,38,21,2);
  rect(ink,18,23,11,3);
  rect(petrol,19,23,8);
});

const lightSwitch = sprite(12,14,({rect,stamp},variant)=>{
  rect(umber,1,1,11,13);
  rect(bronze,0,0,11,13);
  rect(stone,1,1,9,11);
  rect(shell,1,1,8,10);
  rect(putty,5,2,2);
  rect(putty,5,10,2);
  stamp(3,4,variant==="off" ? ".kkk./kssk./.seq./.qqq." : ".ggg./gjjgo/.wpg./.pcg.");
});

export const officeFurniture = {
  desk:workstation(false), desk_back:workstation(true),
  office_chair_front:swivel(true), office_chair:swivel(false), bookshelf:shelf(false),
  filing_cabinet:filingCabinet, printer, trash_bin:trash, plant_small:smallPlant,
  plant_tall:tallPlant, glass_partition:glass, binder_shelf:shelf(true),
  meeting_table:meetingTable, stool, floor_lamp:lamp, water_cooler:cooler,
  whiteboard, window:windowItem, clock, poster, painting, tv:television, light_switch:lightSwitch,
};
