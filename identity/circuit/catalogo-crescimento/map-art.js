/* Original pixel scenery for the BitBuddies Circuit street preview. */
(() => {
  'use strict';

  const W = 640, H = 320, westBleed = 40;
  const cached = new Map();
  const colors = {
    day: {
      sky: '#c9e6e8', haze: '#dcebea', cloud: '#eaf2eb', skyline: '#a3bfc1', far: '#b3cdcd',
      stone: '#8b9091', lightStone: '#adaeaa', midStone: '#989b99', shadeStone: '#737c7e',
      deepStone: '#515e63', mortar: '#808889', cap: '#c2c2b9', ink: '#293940',
      steel: '#40585e', metal: '#637e80', rim: '#93acab', ice: '#a9e9e9',
      wall: '#92a39d', timber: '#b58c69', paleWood: '#cfa783', woodDark: '#725c50',
      recess: '#384948', glass: '#587876', glassLow: '#71908b', reflection: '#a6b8aa',
      warmGlass: '#c9b188', lamp: '#f1d39c', leafShade: '#3e5e58', leaf: '#58776a',
      leafLit: '#789381', leafTip: '#9eae8c', trunk: '#635f51', floor: '#becac8',
      joint: '#afbfbd', fleck: '#cbd3cc', edge: '#ced7ce', shadow: '#9baead',
      paving: '#aebdbc', curb: '#899e9f', clay: '#a17766', darkClay: '#795b52',
      shutter: '#84928f', vent: '#566b6b', enamel: '#688681'
    },
    night: {
      sky: '#293c51', haze: '#465d6a', cloud: '#43566a', skyline: '#3e5363', far: '#384b5c',
      stone: '#49555e', lightStone: '#59666d', midStone: '#525d65', shadeStone: '#404d56',
      deepStone: '#2c3b46', mortar: '#434f58', cap: '#738184', ink: '#16252e',
      steel: '#263c46', metal: '#405964', rim: '#6a8189', ice: '#a9e9e9',
      wall: '#556362', timber: '#8f715b', paleWood: '#b99471', woodDark: '#504544',
      recess: '#243a40', glass: '#525e59', glassLow: '#746c57', reflection: '#d2b988',
      warmGlass: '#b79a6f', lamp: '#f2d597', leafShade: '#243e41', leaf: '#35514e',
      leafLit: '#466662', leafTip: '#688078', trunk: '#464a47', floor: '#495c66',
      joint: '#42555f', fleck: '#566b72', edge: '#647a7f', shadow: '#354b55',
      paving: '#40545e', curb: '#304650', clay: '#775e59', darkClay: '#51474a',
      shutter: '#56666b', vent: '#394d55', enamel: '#476368'
    }
  };

  function pixelTools(ctx) {
    const r = (x, y, w, h, color) => {
      ctx.fillStyle = color;
      ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
    };
    function line(x, y, endX, endY, color, size = 1) {
      const length = Math.max(Math.abs(endX-x), Math.abs(endY-y), 1);
      for (let i=0; i<=length; i++) r(x+(endX-x)*i/length, y+(endY-y)*i/length, size, size, color);
    }
    // Rasterize directly on the native grid so diagonals have no translucent fringe.
    function poly(points, color) {
      const ys = points.map(p => p[1]);
      for (let y=Math.min(...ys); y<Math.max(...ys); y++) {
        const xs = [], scan=y+.5;
        for (let i=0; i<points.length; i++) {
          const a=points[i], b=points[(i+1)%points.length];
          if ((a[1]<=scan && b[1]>scan) || (b[1]<=scan && a[1]>scan)) {
            xs.push(a[0]+(scan-a[1])*(b[0]-a[0])/(b[1]-a[1]));
          }
        }
        xs.sort((a,b)=>a-b);
        for (let i=0; i+1<xs.length; i+=2) r(Math.ceil(xs[i]),y,Math.ceil(xs[i+1])-Math.ceil(xs[i]),1,color);
      }
    }
    function oval(cx,cy,rx,ry,color,step=1) {
      for (let dy=-ry;dy<ry;dy+=step) {
        const span=Math.max(step,Math.round(rx*Math.sqrt(Math.max(0,1-((dy+step/2)/ry)**2))/step)*step);
        r(cx-span,cy+dy,span*2,step,color);
      }
    }
    return {r,line,poly,oval};
  }

  function courtyardBack(g,c) {
    const {r}=g;
    r(341,149,110,33,c.wall);
    for (let x=346;x<448;x+=12) {r(x,152,1,26,c.vent);r(x+1,152,1,26,c.rim);}
    r(341,148,110,3,c.metal);r(343,177,106,5,c.deepStone);
  }

  function courtyardDetails(g,c) {
    const {r,poly}=g;
    poly([[0,189],[343,189],[337,196],[319,197],[315,201],[0,201]],c.shadow);
    poly([[448,189],[633,189],[633,201],[437,201]],c.shadow);
    for (const [x,w] of [[13,16],[181,19],[471,15],[610,13]]) {
      r(x,197,w,3,c.curb);
      for(let xx=x+2;xx<x+w-1;xx+=3)r(xx,198,1,1,c.deepStone);
    }
    // Planting beds sit beside the shared stonework.
    for (const [x,w] of [[347,65],[580,41]]) {
      poly([[x,299],[x+5,294],[x+w-5,294],[x+w,299],[x+w,307],[x,307]],c.curb);
      r(x+2,299,w-4,5,c.cap);r(x+4,297,w-8,3,c.trunk);
      for(let k=0;k<w-12;k+=6) {
        const top=292-(k*13%7);
        poly([[x+k+6,299],[x+k+3,top+2],[x+k+7,top+4],[x+k+8,top],[x+k+10,299]],k%4 ? c.leaf:c.leafLit);
      }
    }
  }

  function westGarden(g,c) {
    const {r,line,poly,oval}=g;
    // The curb opens around the planted nose of the forecourt, then meets its south edge.
    const rim=[[-7,190],[2,199],[2,264],[0,273],[-10,284],[-15,290],
      [-15,300],[-10,307],[5,315],[17,318],[31,318]];
    for(let i=1;i<rim.length;i++){
      const [x,y]=rim[i-1],[xx,yy]=rim[i];
      line(x,y+3,xx,yy+3,c.deepStone,3);
      line(x,y+1,xx,yy+1,c.curb,3);
      line(x,y,xx,yy,c.edge,2);
    }
    for(const [x,y] of [[2,211],[2,230],[2,249],[1,268],[-7,281],[-15,296],[-7,309],[10,316]])
      r(x,y,2,2,c.curb);
    poly([[-13,291],[-4,281],[1,277],[3,290],[12,294],[81,294],[88,299],
      [88,305],[75,307],[28,307],[20,315],[6,313],[-8,305],[-13,299]],c.curb);
    poly([[-12,291],[0,281],[2,292],[11,295],[80,295],[85,298],[77,302],
      [23,302],[15,310],[5,309],[-11,300]],c.trunk);
    line(23,303,79,303,c.cap,2);line(14,311,23,303,c.cap,2);
    for(const [x,y,rx,ry] of [[-8,292,8,7],[0,294,10,9],[8,302,8,5],[16,298,8,6]]){
      oval(x,y,rx,ry,c.leafShade);oval(x-1,y-2,rx-1,ry-2,c.leaf);
      r(x-rx+2,y-ry+1,rx-2,2,c.leafLit);
    }
    for(let x=28;x<79;x+=6){
      const y=291-x%7;
      poly([[x,299],[x-3,y+1],[x+1,y+4],[x+2,y],[x+4,299]],x%4?c.leaf:c.leafLit);
    }
  }

  function stonework(g,c,x0,x1) {
    const {r,line}=g;
    r(x0,50,x1-x0,142,c.stone);
    for(let j=0;j<16;j++) {
      const y=52+j*9;
      r(x0,y,x1-x0,1,c.mortar);
      for(let x=x0-20+(j%2)*11;x<x1;x+=23) {
        const left=Math.max(x,x0), right=Math.min(x+22,x1);
        if(left>=right)continue;
        r(left,y+1,right-left,8,(Math.abs(x*7+j)%5===0)?c.midStone:c.stone);
        r(left,y+1,Math.min(7,right-left),1,c.midStone);
        if(x>=x0 && x<x1)r(x,y+1,1,8,c.mortar);
      }
    }
    r(x0,46,x1-x0,2,c.cap);r(x0,48,x1-x0,4,c.shadeStone);
    r(x0,52,x1-x0,2,c.deepStone);
    for(let x=x0+2;x<x1-2;x+=19) {
      r(x,39,2,7,c.steel);r(x,37,2,2,c.metal);
    }
    r(x0,38,x1-x0,2,c.metal);r(x0,42,x1-x0,1,c.steel);
    for(const x of [x0+2,x1-5]) {r(x,35,3,12,c.deepStone);r(x-1,34,5,2,c.cap);}
    r(x0,187,x1-x0,5,c.shadeStone);
    line(x0,191,x1-1,191,c.deepStone);
  }

  function arch(g,c,center,rad) {
    const {r}=g;
    const spring=122, rise=55;
    const palette=[c.midStone,c.stone,c.lightStone,c.midStone,c.lightStone,c.stone,c.midStone];
    for(let i=-rad-9;i<=rad+9;i++) {
      const outerRatio=i/(rad+10);
      const outer=spring-Math.round((rise+10)*Math.sqrt(Math.max(0,1-outerRatio**2)));
      const innerRatio=i/rad;
      const inner=Math.abs(i)<rad ? spring-Math.round(rise*Math.sqrt(Math.max(0,1-innerRatio**2))) : spring;
      const angle=Math.acos(Math.max(-1,Math.min(1,outerRatio)));
      const portion=angle*19/Math.PI;
      const seam=portion%1<.065;
      const x=center+i;
      r(x,outer-1,1,2,c.shadeStone);
      r(x,outer+1,1,Math.max(1,inner-outer),seam?c.shadeStone:palette[Math.floor(portion)%palette.length]);
      if(Math.abs(i)>=rad)continue;
      r(x,inner,1,189-inner,c.recess);
      r(x,inner,1,3,c.deepStone);
      r(x,inner+3,1,2,c.steel);
      if(Math.abs(i)<rad-4) {
        const top=inner+6;
        const height=Math.max(0,115-top);
        r(x,top,1,height,c.glass);
        if(height>10)r(x,top+2,1,Math.min(height-2,7),c.glassLow);
        const reflection=103-Math.floor((i+rad)%32*.7);
        if(reflection>top && reflection<111 && (i+rad)%32<15)r(x,reflection,1,3,c.glassLow);
        if(top<99)r(x,99,1,2,c.metal);
        if(top<110)r(x,110,1,1,c.vent);
        if(i%13===0 || i%13===1) r(x,top,1,height,c.steel);
      }
    }
    r(center-5,spring-rise-13,10,3,c.cap);
    r(center-4,spring-rise-10,8,10,c.lightStone);
    r(center-3,spring-rise-1,6,2,c.cap);
    for(const x of [center-rad-7,center+rad-1]) {
      r(x,121,9,65,c.midStone);r(x,124,3,61,c.lightStone);
      for(let y=136;y<184;y+=13)r(x,y,9,1,c.shadeStone);
      r(x-1,119,11,3,c.cap);r(x-2,185,13,5,c.shadeStone);
    }
  }

  function westAbutment(g,c) {
    const {r,poly,line}=g;
    // Battered courses widen at the foot. The upper quoins key into the old shutter lintel.
    for(let row=0;row<11;row++){
      const y=54+row*12, left=-16-Math.max(0,row-5)*2;
      const end=row<5?(row%2?7:13):-1;
      r(left,y,end-left,12,c.shadeStone);
      r(left+2,y+1,end-left-3,10,row%3?c.midStone:c.stone);
      r(left+2,y+1,end-left-4,1,c.lightStone);
      r(left+2,y+2,2,8,c.stone);
      if(row%2===0)r(end-6,y+9,4,1,c.stone);
    }
    r(-28,185,28,6,c.shadeStone);r(-29,184,30,2,c.lightStone);
    r(-30,190,32,3,c.deepStone);
    poly([[-23,47],[-16,42],[10,42],[10,48],[-23,48]],c.lightStone);
    r(-23,47,35,3,c.cap);r(-21,50,32,3,c.shadeStone);r(-18,53,28,2,c.deepStone);
    line(-18,45,-8,45,c.cap);
    // Return the iron railing to its stone pier.
    r(-16,36,3,7,c.steel);r(-17,35,5,2,c.cap);
    line(-14,38,-2,40,c.metal);line(-14,41,-2,43,c.steel);
  }

  function windows(g,c,x,y,w,h,panes,lit=false) {
    const {r,line}=g;
    r(x-2,y-2,w+4,h+5,c.recess);r(x,y,w,h,c.glass);
    const size=w/panes;
    for(let i=0;i<panes;i++) {
      const px=x+Math.floor(i*size), end=x+Math.floor((i+1)*size);
      r(px+1,y+2,end-px-2,h-4,lit && i%3!==0?c.warmGlass:c.glassLow);
      r(px+1,y+2,end-px-2,2,c.reflection);
      if(i%3===0 && end-px>8) {
        line(px+2,y+h-8,px+8,y+h-14,c.glass);
        line(px+4,y+h-8,px+8,y+h-12,c.glass);
      }
      r(px,y,2,h,c.steel);
    }
    r(x,y+Math.floor(h*.38),w,2,c.steel);
    r(x-3,y+h+1,w+6,2,c.rim);r(x-2,y+h+3,w+4,2,c.steel);
  }

  function door(g,c,x,style) {
    const {r,poly}=g;
    const y=152;
    r(x-12,y-4,24,41,c.ink);r(x-13,y-5,26,2,style===1?c.metal:c.paleWood);
    r(x-11,y-2,22,2,c.rim);
    if(style===0) {
      r(x-9,y,18,36,c.timber);r(x-7,y+2,14,18,c.glassLow);
      r(x-7,y+2,14,2,c.reflection);r(x-1,y+2,2,18,c.woodDark);
      r(x-7,y+10,14,2,c.woodDark);r(x-6,y+24,12,8,c.woodDark);
      r(x-5,y+25,10,6,c.timber);r(x+6,y+21,2,2,c.ice);
    } else if(style===1) {
      r(x-8,y,17,36,c.recess);r(x-5,y+2,10,26,c.vent);
      r(x-4,y+2,8,2,c.warmGlass);r(x-4,y+24,9,4,c.woodDark);
      r(x-7,y+29,15,7,c.ink);
      poly([[x+2,y+5],[x+10,y],[x+10,188],[x+2,185]],c.enamel);
      r(x+3,y+8,4,13,c.glass);r(x+3,y+21,2,2,c.ice);
    } else {
      r(x-9,y,18,36,c.shutter);
      for(let yy=y+2;yy<187;yy+=4) {r(x-9,yy,18,1,c.vent);r(x-8,yy+1,16,1,c.metal);}
      r(x-9,186,18,2,c.steel);r(x-3,179,6,2,c.ink);r(x-1,178,2,1,c.rim);
    }
    r(x-14,189,28,2,c.cap);r(x-13,191,26,2,c.deepStone);
    r(x-13,193,26,2,c.paving);r(x-14,195,28,1,c.edge);
  }

  function lamp(g,c,x,y,night) {
    const {r}=g;
    r(x-1,y-4,3,4,c.ink);r(x-4,y,9,2,c.steel);
    r(x-3,y+2,7,4,night?c.lamp:c.cap);r(x-2,y+6,5,1,c.ink);
  }

  function firstShop(g,c,night) {
    const {r,poly,line}=g;
    r(48,117,101,70,c.timber);
    for(let x=49;x<149;x+=6)r(x,117,1,70,c.woodDark);
    r(49,121,99,5,c.woodDark);r(49,125,99,2,c.paleWood);
    windows(g,c,54,141,42,29,3,night);
    // Little arrangements inside the front window, behind a continuous sill.
    r(58,162,9,3,c.timber);r(61,157,2,5,c.leaf);r(63,155,3,3,c.leafLit);
    r(73,165,11,2,c.woodDark);r(76,162,6,3,c.timber);
    door(g,c,115,0);
    poly([[48,126],[148,126],[151,136],[44,136]],c.steel);
    poly([[50,124],[146,124],[149,133],[46,133]],c.enamel);
    for(let x=50;x<145;x+=12)line(x,125,x-2,133,c.metal);
    r(45,133,106,2,c.rim);r(46,135,105,3,c.steel);
    r(50,139,2,4,c.woodDark);r(144,139,2,4,c.woodDark);
    lamp(g,c,137,147,night);
    r(132,170,11,11,c.woodDark);r(133,171,9,8,c.wall);
    r(135,173,5,1,c.steel);r(135,175,3,1,c.steel);
    r(51,177,43,3,c.woodDark);r(52,180,4,7,c.woodDark);r(88,180,4,7,c.woodDark);
  }

  function secondShop(g,c,night) {
    const {r,line,poly}=g;
    r(192,117,125,68,c.wall);
    r(194,122,121,2,c.shadeStone);
    windows(g,c,194,132,52,35,4,night);
    windows(g,c,285,138,28,22,2,night);
    // Two adjustable desk lamps and a high drafting table seen through the panes.
    r(198,160,20,2,c.woodDark);r(200,162,2,4,c.woodDark);r(215,162,2,4,c.woodDark);
    line(200,159,204,154,c.steel);line(204,154,201,152,c.steel);r(198,151,5,2,c.steel);
    r(225,158,14,2,c.woodDark);r(228,160,2,6,c.woodDark);
    r(230,151,8,6,c.steel);r(231,152,6,3,c.wall);r(233,157,2,2,c.steel);
    r(193,175,55,11,c.enamel);r(283,166,32,20,c.enamel);
    for(let x=196;x<245;x+=12)r(x,176,1,9,c.metal);
    for(let x=285;x<314;x+=9)r(x,167,1,17,c.metal);
    // Sawtooth rain hood over the open doorway, held by two exposed tie rods.
    line(250,123,246,141,c.steel,2);line(280,122,285,141,c.steel,2);
    poly([[244,140],[253,135],[253,139],[264,134],[264,139],[276,134],[276,139],[284,136],[287,143],[242,143]],c.rim);
    r(242,143,45,3,c.metal);r(243,146,43,2,c.steel);
    door(g,c,264,1);
    r(297,171,9,11,c.metal);r(298,172,7,8,c.rim);r(300,174,3,1,c.steel);
    r(299,180,1,5,c.steel);r(304,180,1,5,c.steel);
    lamp(g,c,280,151,night);
  }

  function thirdShop(g,c,night) {
    const {r,line,oval}=g;
    r(467,116,132,71,c.midStone);
    for(let y=119;y<186;y+=6) {
      r(467,y,132,1,c.shadeStone);
      for(let x=471+(y%12)*2;x<598;x+=17)r(x,y+1,1,5,c.shadeStone);
    }
    windows(g,c,470,140,43,25,3,false);windows(g,c,564,143,30,22,2,false);
    for(const [x,w] of [[470,43],[564,30]])for(let xx=x+4;xx<x+w;xx+=8) r(xx,141,1,22,c.steel);
    r(519,144,38,43,c.shadeStone);r(520,144,36,3,c.lightStone);
    door(g,c,538,2);
    oval(538,120,11,11,c.deepStone);oval(538,120,9,9,c.rim);oval(538,120,7,7,c.steel);
    for(let y=116;y<=124;y+=3)r(533,y,10,1,c.metal);
    lamp(g,c,558,147,night);
    r(471,177,40,9,c.deepStone);r(473,178,36,6,c.vent);
    for(let x=475;x<508;x+=4)r(x,179,1,4,c.ink);
    r(601,112,3,64,c.metal);line(601,176,596,181,c.metal,3);r(596,181,3,7,c.metal);
    r(600,135,5,2,c.steel);r(600,167,5,2,c.steel);
  }

  function tree(g,c,x,y) {
    const {r,poly,oval}=g;
    oval(x+2,y+1,15,3,c.shadow,1);
    r(x-8,y-1,18,2,c.vent);r(x-5,y,13,1,c.trunk);
    poly([[x-3,y],[x-2,y-34],[x-9,y-44],[x-6,y-45],[x,y-38],[x+5,y-56],[x+8,y-55],[x+3,y-35],[x+4,y]],c.trunk);
    const clumps=[[-15,-47,15,12],[0,-58,17,15],[17,-49,14,12],[-4,-43,18,13],[13,-60,12,10],[-18,-57,9,8]];
    for(const [dx,dy,w,h] of clumps)oval(x+dx,y+dy,w,h,c.leafShade,2);
    for(const [dx,dy,w,h] of clumps) {
      oval(x+dx-1,y+dy-3,w-2,h-2,c.leaf,2);
      oval(x+dx-4,y+dy-5,Math.max(3,w-7),Math.max(2,h-6),c.leafLit,2);
    }
    for(const [dx,dy] of [[-19,-60],[-4,-68],[9,-62],[-13,-49],[19,-53]]) {r(x+dx,y+dy,5,2,c.leafTip);r(x+dx-2,y+dy+2,3,2,c.leafTip);}
  }

  function bench(g,c,x,y) {
    const {r,line}=g;
    r(x-1,y+1,42,2,c.shadow);
    for(const xx of [x+3,x+33]) {
      r(xx,y-13,2,14,c.ink);line(xx+1,y-4,xx+4,y,c.steel,2);
    }
    r(x,y-13,38,3,c.paleWood);r(x,y-10,38,1,c.woodDark);
    r(x,y-8,38,2,c.timber);r(x-2,y-5,42,2,c.paleWood);
    r(x-2,y-3,42,2,c.woodDark);
  }

  function bike(g,c,x,y) {
    const {r,line}=g;
    for(const xx of [x,x+16]) {
      const rim=[[xx-5,y-2],[xx-3,y-5],[xx+2,y-5],[xx+5,y-2],[xx+5,y+2],[xx+2,y+5],[xx-2,y+5],[xx-5,y+2],[xx-5,y-2]];
      for(let i=1;i<rim.length;i++)line(...rim[i-1],...rim[i],c.ink);
      r(xx-2,y+4,5,1,c.rim);
    }
    line(x,y,x+5,y-7,c.clay,2);line(x+5,y-7,x+9,y,c.clay,2);line(x,y,x+9,y,c.clay);
    line(x+9,y,x+13,y-7,c.rim,2);line(x+5,y-7,x+13,y-7,c.clay);
    line(x+12,y-10,x+16,y,c.rim);r(x+11,y-11,4,2,c.ink);r(x+2,y-9,6,2,c.ink);
  }

  function sideDetails(g,c) {
    const {r,line,poly}=g;
    // Side faces of the surviving abutments add depth to the break in the deck.
    poly([[335,54],[345,46],[345,180],[335,191]],c.shadeStone);
    poly([[335,48],[345,42],[345,47],[335,55]],c.midStone);
    for(let y=69;y<180;y+=14)line(336,y,344,y-7,c.mortar);
    r(327,57,3,117,c.metal);r(330,58,1,114,c.rim);
    for(let y=71;y<170;y+=31)r(326,y,6,2,c.steel);
    line(328,173,322,179,c.metal,3);r(322,179,3,9,c.metal);
    // The compact service door sits against the western abutment.
    r(0,114,20,72,c.deepStone);r(0,121,14,63,c.vent);
    for(let y=124;y<182;y+=5)r(0,y,14,1,c.steel);
    r(0,117,18,3,c.cap);r(15,120,2,66,c.midStone);
    for(const [x,y] of [[182,37],[300,37],[484,37],[591,37]]) {
      r(x,y-2,4,2,c.steel);r(x+1,y-4,3,3,c.steel);r(x+3,y-5,2,2,c.steel);
    }
  }

  function drawScene(ctx,night) {
    const c=colors[night?'night':'day'], g=pixelTools(ctx);
    courtyardBack(g,c);
    courtyardDetails(g,c);
    westGarden(g,c);
    g.poly([[623,51],[633,44],[633,180],[623,191]],c.shadeStone);
    g.r(629,53,2,127,c.deepStone);
    stonework(g,c,-3,336);stonework(g,c,451,624);
    arch(g,c,103,67);arch(g,c,250,72);arch(g,c,535,75);
    westAbutment(g,c);sideDetails(g,c);
    firstShop(g,c,night);secondShop(g,c,night);thirdShop(g,c,night);
    window.CircuitDoorArt?.drawRest(ctx,'lia',night?'night':'day');
    tree(g,c,420,190);
    bench(g,c,362,193);bike(g,c,151,184);
    // Back of a foreground bench, with wider feet and slats closer to the camera.
    for (const x of [477,519]) {
      g.r(x,300,3,14,c.steel);g.r(x-1,313,5,2,c.deepStone);
    }
    g.r(471,303,57,3,c.woodDark);g.r(472,296,54,4,c.woodDark);
    g.r(472,295,54,3,c.timber);g.r(472,291,54,3,c.paleWood);
    g.r(474,291,2,1,c.woodDark);g.r(522,291,2,1,c.woodDark);
  }

  window.CircuitMap={
    westBleed,
    draw(ctx,mode) {
      const theme=mode==='night'?'night':'day';
      if(!cached.has(theme)) {
        const layer=document.createElement('canvas');
        layer.width=westBleed+W;layer.height=H+6;
        const art=layer.getContext('2d');
        art.translate(westBleed,0);
        drawScene(art,theme==='night');
        cached.set(theme,layer);
      }
      ctx.save();
      ctx.imageSmoothingEnabled=false;
      ctx.drawImage(cached.get(theme),-westBleed,0);
      ctx.restore();
    }
  };
})();
