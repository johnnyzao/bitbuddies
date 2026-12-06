// The southern street is painted on the same native pixel grid as the viaduct.
(() => {
  const cache = new Map();
  const palettes = {
    day: { base:'#b0c5c6',line:'#9eafb2',stone:'#becac8',joint:'#afbfbd',edge:'#e0e9e2',side:'#829b9e',ink:'#30454d',
      light:'#e6efeb',body:'#9bacac',deep:'#657e84',roof:'#c2d0cb',window:'#527279',glass:'#a4cace',green:'#779990',map:'#dce8ed',mapPlot:'#a7bcc3',mapEdge:'#839ea9' },
    night: { base:'#344957',line:'#364c55',stone:'#495c66',joint:'#42555f',edge:'#617682',side:'#243a46',ink:'#16252e',
      light:'#77949e',body:'#4c6776',deep:'#2c4859',roof:'#587583',window:'#1e3843',glass:'#bda983',green:'#41686c',map:'#22333f',mapPlot:'#485c68',mapEdge:'#688591' },
  };

  const southernColors = {
    day: {
      skyline:'#a5babb', haze:'#b5c8c6', distant:'#95aaa9', back:'#94a5a1', backLit:'#aab8ad',
      brick:'#a68470', brickWarm:'#b9977e', brickShade:'#8a7065', mortar:'#997c6d', soot:'#5d615b',
      metal:'#486267', dark:'#35494d', pale:'#98ada6', roof:'#778c88', roofLight:'#acbab1',
      glass:'#6f9696', glint:'#afc9c0', room:'#4b6664', inset:'#324746', wood:'#aa8765',
      woodLit:'#caa57c', ivory:'#dad5ba', bulb:'#e6cf96', teal:'#6e9692', ice:'#a9e9e9',
      shrub:'#557267', leaf:'#789281', tip:'#a2ac85', slab:'#becac8', vein:'#b0bfbd',
      slabLight:'#d0d6ce', seam:'#95a9a7', shade:'#a5b7b3', copper:'#987862'
    },
    night: {
      skyline:'#3a505d', haze:'#3e5461', distant:'#405861', back:'#475c5e', backLit:'#566b69',
      brick:'#725f5a', brickWarm:'#8b7061', brickShade:'#5e5250', mortar:'#695955', soot:'#444c4d',
      metal:'#344c53', dark:'#23373d', pale:'#718985', roof:'#516965', roofLight:'#738980',
      glass:'#627673', glint:'#91a59a', room:'#645f51', inset:'#293b3e', wood:'#88694e',
      woodLit:'#b09065', ivory:'#bbae8b', bulb:'#efd59d', teal:'#547976', ice:'#a9e9e9',
      shrub:'#304d4a', leaf:'#49665c', tip:'#687b68', slab:'#495c66', vein:'#42555f',
      slabLight:'#5b7076', seam:'#354b55', shade:'#3e525b', copper:'#735e51'
    }
  };

  function drawSouthernStreet(r, mode) {
    const c=southernColors[mode], night=mode==='night';
    function line(x1,y1,x2,y2,color,thickness=1) {
      const length=Math.max(1,Math.abs(x2-x1),Math.abs(y2-y1));
      for(let i=0;i<=length;i++)r(Math.round(x1+(x2-x1)*i/length),Math.round(y1+(y2-y1)*i/length),thickness,thickness,color);
    }
    // Scan-convert polygons into whole pixels, including roof slopes and cast iron.
    function polygon(points,color) {
      const ys=points.map(point=>point[1]);
      for(let y=Math.min(...ys);y<Math.max(...ys);y++) {
        const scan=y+.5, xs=[];
        for(let i=0;i<points.length;i++) {
          const a=points[i], b=points[(i+1)%points.length];
          if((a[1]<=scan&&b[1]>scan)||(b[1]<=scan&&a[1]>scan))xs.push(a[0]+(scan-a[1])*(b[0]-a[0])/(b[1]-a[1]));
        }
        xs.sort((a,b)=>a-b);
        for(let i=0;i+1<xs.length;i+=2)r(Math.ceil(xs[i]),y,Math.ceil(xs[i+1])-Math.ceil(xs[i]),1,color);
      }
    }
    function wheel(cx,cy,radius) {
      const k=Math.round(radius*.45);
      const ring=[[cx-k,cy-radius],[cx+k,cy-radius],[cx+radius,cy-k],[cx+radius,cy+k],
        [cx+k,cy+radius],[cx-k,cy+radius],[cx-radius,cy+k],[cx-radius,cy-k]];
      for(let i=0;i<ring.length;i++)line(...ring[i],...ring[(i+1)%ring.length],c.dark,2);
      line(cx-radius+2,cy,cx+radius-1,cy,c.pale);line(cx,cy-radius+2,cx,cy+radius-1,c.pale);
      line(cx-k,cy-k,cx+k,cy+k,c.metal);line(cx-k,cy+k,cx+k,cy-k,c.metal);
      r(cx-1,cy-1,3,3,c.woodLit);
    }
    function weeds(x,y,count) {
      for(let i=0;i<count;i++) {
        const xx=x+i*5, h=3+((i*7+x)%8);
        line(xx,y,xx-3,y-h+1,c.shrub,2);line(xx+1,y,xx+4,y-h,c.leaf,2);
        r(xx+3,y-h,3,2,i%3===0?c.tip:c.leaf);
      }
    }

    // Low retaining walls behind the shops, with their ends visible in the garden.
    for(const [x,w] of [[389,283],[752,127]]) {
      r(x,418,w,30,c.back);r(x,417,w,3,c.backLit);r(x,421,w,2,c.distant);
      for(let yy=425;yy<437;yy+=8) {
        r(x,yy,w,1,c.distant);
        for(let xx=x+5+(yy%16);xx<x+w;xx+=25)r(xx,yy+1,1,7,c.distant);
      }
      r(x,436,w,8,c.soot);r(x,444,w,4,c.shade);
      r(x,417,4,29,c.backLit);r(x+w-4,418,4,28,c.distant);
    }

    if(night) {
      // Quiet reflected light on the workshop's small doorstep.
      polygon([[502,448],[535,448],[540,457],[537,460],[501,460],[499,456]],'#4e5e63');
      polygon([[507,448],[530,448],[537,455],[501,455]],'#596560');
      r(507,454,9,1,'#66716b');r(520,451,6,1,'#778076');
    }

    // The railway workshop. Three northlights give the roof its own street silhouette.
    polygon([[440,377],[451,366],[595,366],[602,374],[602,437],[594,443],[440,443]],c.soot);
    r(444,375,151,66,c.brick);
    for(let y=378;y<440;y+=6) {
      r(444,y,151,1,c.mortar);
      for(let x=446+(y%12);x<594;x+=16) {
        r(x,y+1,1,5,c.mortar);
        if((x+y)%5===0)r(x+2,y+2,Math.min(9,595-x-2),2,c.brickWarm);
      }
    }
    r(444,438,151,5,c.brickShade);
    for(let i=0;i<3;i++) {
      const x=440+i*52;
      polygon([[x,372],[x+34,347],[x+49,352],[x+52,372]],c.dark);
      polygon([[x+2,371],[x+34,349],[x+34,371]],c.glass);
      polygon([[x+35,349],[x+48,353],[x+51,371],[x+35,371]],c.roof);
      line(x+3,369,x+33,347,c.roofLight,2);
      line(x+39,352,x+40,369,c.pale);line(x+44,354,x+47,370,c.metal);
      for(let j=0;j<3;j++) {
        const xx=x+10+j*8, yy=366-j*6;
        r(xx,yy,2,371-yy,c.metal);
        if(j>0)r(xx-4,yy+6,2,3,c.glint);
      }
      r(x+1,371,51,3,c.metal);
    }
    r(438,374,160,2,c.roofLight);r(438,376,160,4,c.metal);r(440,380,157,2,c.soot);
    for(let x=452;x<592;x+=24){r(x,376,3,3,c.dark);r(x,376,2,1,c.pale);}
    r(445,381,4,50,c.metal);r(446,381,1,49,c.pale);
    line(445,430,440,434,c.metal,3);r(439,434,3,8,c.metal);
    // Panoramic workshop windows. The lathe wheel and task lamp sit behind the mullions.
    for(const [x,w] of [[453,47],[541,47]]) {
      r(x-2,391,w+4,32,c.brickShade);r(x-1,390,w+2,32,c.dark);
      r(x+1,392,w-2,27,c.room);r(x+2,393,w-4,5,night?c.woodLit:c.glass);
      r(x+2,393,w-5,1,night?c.bulb:c.glint);
      r(x-3,422,w+6,2,c.ivory);r(x-2,424,w+4,2,c.soot);
    }
    r(455,414,43,3,c.wood);r(459,417,2,3,c.dark);r(493,417,2,3,c.dark);
    wheel(466,407,6);
    r(480,408,11,5,c.metal);r(483,406,4,2,c.woodLit);r(489,411,6,2,c.pale);
    r(544,413,41,3,c.wood);r(548,416,2,4,c.soot);r(581,416,2,4,c.soot);
    line(552,412,557,403,c.dark,2);line(557,403,552,401,c.dark);
    r(549,400,5,2,c.metal);r(549,402,4,1,c.bulb);
    r(567,406,11,6,c.wood);r(568,404,2,3,c.pale);r(571,402,2,4,c.dark);r(575,403,1,4,c.pale);
    for(const x of [453,541]) {
      for(const dx of [0,15,31,45]){r(x+dx,392,2,28,c.metal);r(x+dx,392,1,6,c.pale);}
      r(x,398,47,2,c.metal);
    }
    // Folded door leaf, deep jamb and lit rear wall frame the sole playable opening.
    r(504,398,32,45,c.brickShade);r(505,397,30,3,c.ivory);
    r(506,401,28,42,c.dark);r(510,403,17,36,c.inset);
    r(511,404,14,24,night?c.wood:c.room);r(512,405,12,2,night?c.bulb:c.glass);
    r(512,424,11,2,c.woodLit);r(514,426,2,4,c.dark);
    polygon([[525,407],[532,402],[532,442],[525,438]],c.teal);
    r(527,410,3,13,c.metal);r(526,429,2,2,c.ice);
    r(507,440,17,3,c.inset);
    r(504,443,32,2,c.pale);r(502,445,36,2,c.slabLight);r(501,447,38,1,c.seam);
    r(501,390,38,2,c.dark);r(503,388,34,2,c.pale);r(506,386,28,2,c.roof);
    r(519,383,2,3,c.metal);r(516,385,8,2,c.dark);r(517,387,6,1,night?c.bulb:c.ivory);
    r(592,383,2,55,c.copper);r(591,399,4,2,c.metal);r(591,427,4,2,c.metal);

    // Rain barrel with a gooseneck feed, and a cast-iron bench on the back apron.
    r(404,413,2,14,c.metal);r(404,412,11,2,c.metal);r(414,413,2,9,c.metal);
    polygon([[402,421],[405,418],[419,418],[423,421],[422,439],[419,442],[405,442],[402,439]],c.metal);
    r(405,421,14,18,c.teal);r(405,422,2,15,c.pale);r(402,426,21,2,c.metal);r(402,435,21,2,c.metal);
    r(406,418,12,2,c.pale);r(420,437,5,2,c.dark);r(423,439,2,2,c.dark);
    weeds(389,443,3);
    for(const xx of [619,644]){r(xx,429,2,14,c.dark);line(xx+1,438,xx+4,442,c.metal,2);}
    r(616,426,34,3,c.woodLit);r(616,430,34,3,c.wood);r(615,435,36,2,c.woodLit);r(615,437,36,2,c.soot);
    // A conduit deliberately dips between the workshop and the lamp standard.
    line(600,377,619,382,c.metal);line(619,382,637,382,c.metal);line(637,382,655,375,c.metal);
    r(656,372,3,71,c.metal);r(656,377,1,63,c.pale);r(654,439,7,4,c.soot);
    r(647,370,12,3,c.metal);r(646,371,2,5,c.dark);
    polygon([[646,374],[649,374],[653,377],[642,377]],c.dark);r(644,377,7,2,night?c.bulb:c.ivory);

    // Low pump house, with cooling fins and ceramic insulators instead of a second doorway.
    polygon([[767,387],[777,376],[856,376],[865,383],[865,441],[771,444]],c.soot);
    r(771,387,91,54,c.metal);r(774,390,85,46,c.roof);
    polygon([[768,384],[778,375],[855,375],[865,383]],c.pale);
    polygon([[771,383],[780,377],[854,377],[861,383]],c.roof);
    for(let x=782;x<852;x+=10)line(x,382,x+4,378,c.metal);
    r(767,384,100,2,c.roofLight);r(768,386,98,4,c.dark);r(771,438,92,5,c.soot);
    for(const x of [778,852]) {
      r(x,391,3,44,c.metal);r(x,392,1,42,c.pale);
      for(const yy of [394,426])r(x+1,yy,1,2,c.dark);
    }
    r(785,399,47,27,c.dark);r(786,400,45,24,c.metal);
    for(let x=789;x<830;x+=5){r(x,402,2,20,c.roofLight);r(x+2,402,1,20,c.dark);}
    r(783,426,51,2,c.pale);
    wheel(844,416,5);r(841,419,3,14,c.copper);r(841,431,10,3,c.copper);
    for(const x of [794,814,834]) {
      r(x,361,2,15,c.metal);
      for(const y of [363,366,369]){r(x-2,y,6,2,c.ivory);r(x-1,y+1,5,1,c.pale);}
      r(x-3,374,8,2,c.dark);
    }
    line(796,361,815,363,c.metal);line(815,363,835,361,c.metal);line(835,361,852,367,c.metal);
    weeds(868,443,3);
  }
  function drawOf(ctx, mode, overview) {
    const L = window.CircuitLayout, C = palettes[mode];
    const r = (x, y, w, h, color) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); };
    const fill = (rect, color) => r(rect.x, rect.y, rect.w, rect.h, color);
    const dashedPath = pts => {
      ctx.beginPath(); ctx.strokeStyle = mode === 'day' ? '#3d6873' : '#93c8cb'; ctx.lineWidth = 2;
      ctx.setLineDash([6, 6]); pts.forEach(({x,y}, i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.stroke();
      ctx.setLineDash([]);
    };
    if (overview) {
      r(0, 0, L.width, L.height, C.map);
      for (let x = 0; x < L.width; x += 16) for (let y = 0; y < L.height; y += 16) r(x,y,1,1,C.mapEdge);
      for (const section of L.sections) {
        const a = section.art;
        r(a.x+9,a.y+9,a.w-18,a.h-18,C.mapPlot);
        r(a.x+9,a.y+9,a.w-18,2,C.mapEdge);
      }
      for (const rect of L.surfaces) {
        fill(rect, C.mapEdge);
        r(rect.x+2,rect.y+2,rect.w-4,rect.h-4,C.light);
      }
      fill(L.west.floor,C.light);
      fill(L.south.floor,C.light);
      for (const rect of L.passage.legs) r(rect.x+2,rect.y+2,rect.w-4,rect.h-4,C.light);
      dashedPath(L.passage.spine);
      const roofs = [[47,137,123,53], [173,137,144,53], [451,137,143,53], [444,403,147,40], [779,409,85,34]];
      for (const [x,y,w,h] of roofs) {
        r(x+4,y+4,w,h,C.mapEdge);
        r(x,y,w,h,C.deep);
        r(x+3,y+3,w-6,h-6,C.roof);
      }
      for (const d of L.doors) r(d.x-7,d.y-13,14,7,d.kind === 'closed' ? C.mapEdge : '#a9e9e9');
      return;
    }
    drawSouthernStreet(r, mode);
  }
  window.CircuitExtension = {
    draw(ctx, mode, overview) {
      const key = mode + ':' + overview;
      if (!cache.has(key)) {
        const layer = document.createElement('canvas');
        layer.width = window.CircuitLayout.width;
        layer.height = window.CircuitLayout.height;
        const art = layer.getContext('2d');
        drawOf(art, mode, overview);
        if (!overview) window.CircuitDoorArt?.drawRest(art, 'rui', mode);
        cache.set(key, layer);
      }
      ctx.drawImage(cache.get(key), 0, 0);
    },
  };
})();
