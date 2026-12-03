// Native-pixel architecture and garden furniture for the ten modular Circuit streets.
(() => {
  'use strict';
  const W=384, H=320;
  const layers=new WeakMap();
  const themes={
    day:{
      grass:'#a9bfb1',grassLine:'#98afa0',leaf:'#718c7a',leafHi:'#93a384',leafDark:'#526e60',
      paving:'#becac8',joint:'#b0bfbd',curb:'#92a6a4',slabHi:'#d4dacf',shadow:'#8ea19a',
      stone:'#919d98',stoneHi:'#b6b9a9',stoneDark:'#74817e',cream:'#cec8ae',chalk:'#e1d9bc',
      brick:'#a27f6c',brickHi:'#b6957a',brickLine:'#8c7165',wood:'#a18364',woodHi:'#c2a17a',
      woodDark:'#756456',seam:'#657773',metal:'#4e6769',metalHi:'#8ba2a0',ink:'#30454a',
      roof:'#748d87',teal:'#668b86',blue:'#758e94',glass:'#93afaa',shine:'#c1d5c6',
      interior:'#435958',window:'#71908b',lamp:'#efd39c',copper:'#ac7c61',white:'#e1e4d7',
      recess:'#354849',glassLow:'#587776',warmGlass:'#baa583',slate:'#526873',slateHi:'#8b9b9e',
      mortar:'#848a87',stoneMid:'#9fa39c',brickBed:'#916f60',brickShade:'#7a625a',
      woodGrain:'#8b705b',plaster:'#baaf99',iron:'#3d535a',tile:'#8f6658',tileHi:'#bc8e70'
    },
    night:{
      grass:'#2f504b',grassLine:'#35564f',leaf:'#466453',leafHi:'#677e68',leafDark:'#294740',
      paving:'#495c66',joint:'#42555f',curb:'#354a53',slabHi:'#61767a',shadow:'#28423f',
      stone:'#53646a',stoneHi:'#71817d',stoneDark:'#44585d',cream:'#8b8b78',chalk:'#b3ab8d',
      brick:'#705e58',brickHi:'#887062',brickLine:'#5b5050',wood:'#806749',woodHi:'#ae8b63',
      woodDark:'#554d45',seam:'#405556',metal:'#344c54',metalHi:'#678181',ink:'#1d323a',
      roof:'#526c69',teal:'#4b6c68',blue:'#506771',glass:'#788e86',shine:'#a9b7a3',
      interior:'#4e5652',window:'#877d64',lamp:'#f0d093',copper:'#926c55',white:'#a4b2a7',
      recess:'#23383d',glassLow:'#52605e',warmGlass:'#b49873',slate:'#394d59',slateHi:'#677a81',
      mortar:'#49555a',stoneMid:'#617071',brickBed:'#635451',brickShade:'#50474a',
      woodGrain:'#67574c',plaster:'#72756c',iron:'#293f49',tile:'#624e4c',tileHi:'#886b5d'
    }
  };
  const styles={
    arches:    {wall:'stone',trim:'stoneHi',eaves:'stoneDark'},
    central:   {wall:'cream',trim:'chalk',eaves:'teal'},
    workshops: {wall:'brick',trim:'brickHi',eaves:'metal'},
    depot:     {wall:'blue',trim:'metalHi',eaves:'seam'},
    dock:      {wall:'wood',trim:'woodHi',eaves:'woodDark'},
    rails:     {wall:'cream',trim:'chalk',eaves:'roof'},
    coils:     {wall:'teal',trim:'metalHi',eaves:'metal'},
    greenhouse:{wall:'roof',trim:'shine',eaves:'teal'},
    platform:  {wall:'brick',trim:'cream',eaves:'teal'},
    signal:    {wall:'cream',trim:'woodHi',eaves:'woodDark'},
    forges:    {wall:'brick',trim:'copper',eaves:'iron'},
    dynamo:    {wall:'slate',trim:'metalHi',eaves:'teal'}
  };
  // Street families share industrial details, but individual lots have their own
  // roof section, principal material, dominant window and secondary volume.
  const streetLots={
    arches:[['arches','stone','oriel','arch','left'],['arches','brick','round','barrel','none'],['arches','cream','arcade','tower','right']],
    central:[['central','cream','oriel','steps','none'],['central','brick','display','mansard','left'],['central','teal','round','barrel','none'],['central','stone','shutters','lantern','right']],
    workshops:[['workshops','brick','bench','teeth','left'],['workshops','wood','display','monitor','none'],['workshops','blue','round','kiln','right']],
    depot:[['depot','blue','shutters','monitor','none'],['depot','brick','arcade','barrel','left'],['depot','wood','bench','lean','right'],['depot','stone','display','lantern','none']],
    dock:[['dock','wood','round','lean','right'],['dock','brick','bench','tower','none'],['dock','teal','shutters','barrel','left']],
    rails:[['rails','cream','arcade','lantern','left'],['rails','blue','bench','monitor','none'],['rails','brick','shutters','lean','right'],['rails','teal','oriel','steps','none']],
    coils:[['coils','teal','bench','coils','none'],['coils','wood','round','kiln','left'],['coils','brick','arcade','monitor','right']],
    greenhouse:[['greenhouse','teal','plants','glass','none'],['greenhouse','wood','plants','barrel','left'],['greenhouse','cream','oriel','lantern','right']],
    platform:[['platform','brick','display','platform','right'],['platform','cream','arcade','mansard','none'],['platform','blue','bench','lean','left'],['platform','stone','round','steps','none']],
    signal:[['signal','cream','oriel','tower','right'],['signal','wood','shutters','signal','none'],['signal','brick','round','kiln','left']],
    forges:[['forges','brick','bench','forge','left'],['forges','slate','round','kiln','none'],['forges','wood','arcade','forge','right']],
    dynamo:[['dynamo','slate','arcade','turbine','right'],['dynamo','teal','round','dynamo','none'],['dynamo','cream','oriel','lantern','left'],['dynamo','blue','bench','turbine','none']]
  };
  function pixels(ctx) {
    function r(x,y,w,h,color) {
      w=Math.round(w);h=Math.round(h);
      if(w>0&&h>0){ctx.fillStyle=color;ctx.fillRect(Math.round(x),Math.round(y),w,h);}
    }
    function ln(x,y,X,Y,color,size=1) {
      const n=Math.max(Math.abs(X-x),Math.abs(Y-y),1);
      for(let i=0;i<=n;i++)r(x+(X-x)*i/n,y+(Y-y)*i/n,size,size,color);
    }
    function poly(points,color) {
      const ys=points.map(point=>point[1]);
      for(let y=Math.floor(Math.min(...ys));y<Math.max(...ys);y++) {
        const scan=y+.5, xs=[];
        for(let i=0;i<points.length;i++){
          const a=points[i],b=points[(i+1)%points.length];
          if((a[1]<=scan&&b[1]>scan)||(b[1]<=scan&&a[1]>scan))xs.push(a[0]+(scan-a[1])*(b[0]-a[0])/(b[1]-a[1]));
        }
        xs.sort((a,b)=>a-b);
        for(let i=0;i+1<xs.length;i+=2)r(Math.ceil(xs[i]),y,Math.ceil(xs[i+1])-Math.ceil(xs[i]),1,color);
      }
    }
    function oval(x,y,rx,ry,color) {
      for(let j=-ry;j<ry;j++){
        const half=Math.max(1,Math.round(rx*Math.sqrt(Math.max(0,1-((j+.5)/ry)**2))));
        r(x-half,y+j,2*half,1,color);
      }
    }
    return {r,ln,poly,oval};
  }
  function touches(a,b,gap=0) {
    return a.x<b.x+b.w+gap&&a.x+a.w>b.x-gap&&a.y<b.y+b.h+gap&&a.y+a.h>b.y-gap;
  }
  function garden(g,block,c,overview,exclusions) {
    const {r,ln,oval,poly}=g;
    const pocket=(w,h,seed)=>{
      const tx=29+(block.index*73+seed*137)%330,ty=25+(block.index*53+seed*103)%270;
      let best,score=Infinity;
      for(let y=5;y+h<H-3;y+=9)for(let x=5;x+w<W-3;x+=9){
        const area={x,y,w,h};
        if(exclusions.some(a=>touches(area,a,3)))continue;
        const value=Math.abs(tx-x-w/2)+Math.abs(ty-y-h/2);
        if(value<score){score=value;best=area;}
      }
      if(best)exclusions.push(best);
      return best;
    };
    for(let i=0;i<5;i++){
      const tree=i<2, a=pocket(tree?56:64,tree?48:26,i);if(!a)continue;
      const x=a.x+Math.round(a.w/2),y=a.y+a.h-5, kind=(block.index+i)%4;
      if(tree){
        oval(x+3,y,19,4,c.grassLine);r(x-2,y-24,4,25,c.woodDark);
        ln(x,y-13,x-8,y-25,c.woodDark,2);ln(x+1,y-17,x+8,y-31,c.woodDark,2);
        if(kind===1){
          for(let j=0;j<3;j++){
            const xx=x+(j-1)*11, yy=y-6-(j===1?10:4);
            poly([[xx-9,yy],[xx-5,yy-7],[xx-7,yy-7],[xx,yy-25],[xx+8,yy-7],[xx+6,yy-7],[xx+10,yy]],c.leafDark);
            poly([[xx-7,yy-3],[xx-2,yy-11],[xx-4,yy-10],[xx,yy-21],[xx+3,yy-12],[xx+1,yy-13],[xx+3,yy-5]],c.leaf);
          }
        }else{
          for(const [dx,dy,rx,ry] of [[-13,-21,10,9],[8,-20,13,10],[0,-30,14,12],[-12,-29,9,7],[12,-30,8,7]]){
            oval(x+dx,y+dy,rx,ry,c.leafDark);oval(x+dx-2,y+dy-2,rx-2,ry-2,c.leaf);
            if(!overview)oval(x+dx-4,y+dy-4,Math.max(3,rx-8),2,c.leafHi);
          }
          if(kind===2&&!overview)for(const [dx,dy] of [[-16,-27],[-7,-23],[5,-26],[13,-20]])r(x+dx,y+dy,3,2,c.copper);
        }
      }else{
        const l=a.x+3,top=y-12;
        poly([[l,top+3],[l+5,top],[l+50,top],[l+56,top+5],[l+51,y],[l+4,y]],c.grassLine);
        if(kind!==2){r(l+4,y-2,49,3,c.woodDark);r(l+5,y-3,46,2,c.wood);}
        for(let j=0;j<8;j++){
          const xx=l+6+j*6,yy=y-6-(j*5%4);
          if(kind===0||kind===2){
            oval(xx,yy,5,4,c.leafDark);oval(xx-1,yy-2,4,3,c.leaf);
            if(j%3!==0){r(xx-2,yy-6,3,2,kind===0?c.chalk:c.copper);r(xx+1,yy-4,2,2,c.woodHi);}
          }else{
            ln(xx,yy+2,xx-3,yy-5,c.leafDark,2);ln(xx,yy+2,xx+3,yy-9+j%4,c.leaf,2);
            if(j%2===0)r(xx+3,yy-9+j%4,2,3,c.woodHi);
          }
        }
      }
    }
    for(let i=0;i<31;i++) {
      const x=6+(i*59+block.index*17)%367, y=8+(i*83+block.index*23)%302;
      if(exclusions.some(a=>touches({x:x-5,y:y-6,w:12,h:9},a,3)))continue;
      r(x,y,5,1,c.grassLine);
      if(!overview && i%4===0){
        ln(x,y,x-2,y-3,c.leaf);ln(x+1,y,x+3,y-4,c.leaf);
        r(x+3,y-4,2,1,c.leafHi);
      }
    }
    // Small low shrubs are spaced independently of the furniture and of the paths.
    for(let i=0;i<5;i++){
      const x=17+(block.index*27+i*97)%346,y=18+(i*113+block.index*31)%279;
      if(exclusions.some(a=>touches({x:x-13,y:y-11,w:27,h:18},a,5)))continue;
      oval(x+2,y+2,12,4,c.grassLine);oval(x,y-1,11,6,c.leafDark);oval(x-3,y-4,7,5,c.leaf);
      if(!overview){r(x-7,y-6,5,2,c.leafHi);r(x+4,y-3,3,2,c.leaf);}
    }
  }
  function findLandmark(block,occupied) {
    const tx=[66,192,316,61,320,191,74,310,78,314][block.index%10];
    let best=null, score=Infinity;
    for(let y=62;y<H-9;y+=8)for(let x=28;x<W-25;x+=8){
      const box={x:x-24,y:y-47,w:48,h:52};
      if(occupied.some(a=>touches(box,a,3)))continue;
      const d=Math.abs(x-tx)+Math.abs(y-(block.index%2?230:184))*.55;
      if(d<score){score=d;best={x,y,box};}
    }
    return best;
  }
  function landmark(g,c,style,x,y,overview) {
    const {r,ln,poly,oval}=g;
    const wheel=(cx,cy,rad)=>{
      oval(cx,cy,rad,rad,c.ink);oval(cx,cy,rad-2,rad-2,c.metalHi);
      oval(cx,cy,rad-4,rad-4,c.leafDark);
      for(const [a,b] of [[1,0],[0,1],[.7,.7],[.7,-.7]])ln(cx-a*(rad-2),cy-b*(rad-2),cx+a*(rad-2),cy+b*(rad-2),c.metalHi,2);
      r(cx-2,cy-2,4,4,c.woodHi);
    };
    oval(x+2,y+2,19,4,c.grassLine);
    if(style==='arches'){
      // Reclaimed arch stones mounted in a planted bed.
      for(let a=-16;a<=16;a++){
        const t=Math.sqrt(Math.max(0,1-(a/16)**2));
        r(x+a,y-12-Math.round(13*t),1,6,(a+16)%8<2?c.stoneDark:c.stoneHi);
      }
      r(x-17,y-14,6,14,c.stone);r(x+12,y-14,6,14,c.stone);r(x-20,y-2,40,4,c.woodDark);
      oval(x,y-4,12,5,c.leaf);r(x-6,y-8,6,2,c.leafHi);
    }else if(style==='central'){
      r(x-2,y-37,4,37,c.metal);r(x-6,y-2,12,3,c.stoneDark);
      oval(x,y-33,11,11,c.ink);oval(x,y-33,9,9,c.chalk);
      ln(x,y-34,x,y-39,c.ink,2);ln(x,y-34,x+4,y-31,c.ink);
      r(x-3,y-46,6,3,c.teal);
    }else if(style==='workshops'){
      poly([[x-15,y],[x-8,y-15],[x+8,y-15],[x+15,y]],c.metal);
      wheel(x,y-18,15);r(x-19,y,38,3,c.stoneDark);
    }else if(style==='depot'){
      for(const dx of [-10,8])ln(x+dx,y-24,x+dx*1.35,y,c.metal,3);
      ln(x-11,y-20,x+9,y-4,c.seam,2);ln(x+9,y-20,x-11,y-4,c.seam,2);
      r(x-14,y-36,28,16,c.teal);oval(x,y-20,14,4,c.metal);
      oval(x,y-36,14,4,c.metalHi);r(x-14,y-29,28,2,c.metal);r(x-5,y-37,8,2,c.shine);
    }else if(style==='dock'){
      r(x-14,y-4,27,5,c.stone);r(x-9,y-31,5,28,c.metal);ln(x-8,y-28,x+15,y-40,c.wood,3);
      ln(x-7,y-17,x+11,y-38,c.metal,2);ln(x+15,y-38,x+15,y-18,c.ink);r(x+12,y-18,4,3,c.copper);
      r(x+5,y-11,13,11,c.wood);r(x+6,y-9,11,1,c.woodHi);ln(x+6,y-8,x+15,y-2,c.woodDark);
    }else if(style==='rails'){
      for(let j=0;j<5;j++)r(x-19,y-27+j*6,39,3,c.woodDark);
      for(const dx of [-10,9]){ln(x+dx,y-30,x+dx-4,y,c.metalHi,2);ln(x+dx,y-30,x+dx+9,y,c.metal,2);}
      r(x+15,y-24,3,21,c.metal);r(x+11,y-27,10,5,c.chalk);
    }else if(style==='coils'){
      r(x-17,y-2,36,4,c.stoneDark);r(x-14,y-24,27,20,c.copper);
      for(let xx=x-9;xx<x+12;xx+=4){r(xx,y-23,2,19,c.woodDark);r(xx,y-22,1,4,c.woodHi);}
      oval(x-14,y-14,5,15,c.wood);oval(x+12,y-14,6,15,c.woodHi);
      oval(x+12,y-14,3,9,c.wood);r(x+11,y-16,3,4,c.metal);
    }else if(style==='greenhouse'){
      r(x-20,y-7,40,9,c.woodDark);r(x-19,y-6,38,4,c.wood);
      poly([[x-21,y-8],[x-12,y-23],[x+9,y-23],[x+21,y-8]],c.glass);
      ln(x-21,y-8,x-12,y-23,c.chalk,2);ln(x-11,y-23,x+9,y-23,c.chalk,2);
      ln(x+9,y-23,x+20,y-8,c.metal,2);ln(x-2,y-22,x-3,y-8,c.shine,2);
      r(x-20,y-9,40,2,c.teal);r(x+6,y-16,4,5,c.leaf);
    }else if(style==='platform'){
      for(const dx of [-16,15])r(x+dx,y-23,2,25,c.metal);
      poly([[x-22,y-25],[x-12,y-31],[x+16,y-31],[x+22,y-25]],c.teal);
      r(x-22,y-25,44,3,c.metal);r(x-14,y-12,29,4,c.woodHi);r(x-15,y-6,31,3,c.wood);
    }else if(style==='forges'){
      // Brick forge brazier + iron anvil on an oak stump.
      r(x-18,y-2,36,4,c.stoneDark);
      r(x-15,y-17,15,15,c.brick);r(x-15,y-17,15,2,c.brickHi);r(x-13,y-13,11,5,c.iron);
      r(x-12,y-12,9,3,c.copper);r(x-10,y-12,5,2,c.lamp);
      r(x-13,y-30,6,13,c.iron);r(x-15,y-31,10,2,c.metalHi);
      r(x+5,y-11,10,9,c.woodDark);r(x+6,y-11,8,8,c.wood);
      poly([[x+2,y-13],[x+17,y-13],[x+14,y-17],[x+4,y-17]],c.iron);
      r(x+4,y-17,10,2,c.metalHi);
    }else if(style==='dynamo'){
      // Copper dynamo turbine drum + Gelo condenser cap.
      r(x-18,y-3,36,5,c.stoneDark);r(x-16,y-5,32,2,c.stoneHi);
      r(x-13,y-24,26,19,c.slate);r(x-11,y-22,22,15,c.copper);
      for(let xx=x-9;xx<=x+9;xx+=4)r(xx,y-21,2,13,c.iron);
      oval(x,y-24,13,4,c.metalHi);oval(x,y-26,7,3,'#a9e9e9');
      r(x-1,y-37,3,11,c.iron);r(x-4,y-34,9,2,c.chalk);r(x-3,y-38,7,2,'#a9e9e9');
    }else{
      r(x-2,y-40,4,40,c.metal);r(x-4,y-2,8,3,c.stoneDark);
      ln(x-15,y-41,x+7,y-29,c.copper,5);ln(x-12,y-40,x-8,y-38,c.chalk,4);
      oval(x,y-34,4,4,c.ink);r(x-1,y-35,3,3,c.glass);
      r(x+4,y-28,2,27,c.metal);
      if(!overview)for(let yy=y-25;yy<y;yy+=5)r(x+1,yy,5,1,c.metalHi);
    }
  }

  function cladding(g,c,material,x,y,w,h,seed) {
    const {r,ln}=g, end=x+w, base=y+h;
    r(x,y,w,h,c[material]);
    if(material==='brick'||material==='stone'){
      const stone=material==='stone', course=stone?7:5, span=stone?18:12;
      const mortar=stone?c.mortar:c.brickBed, light=stone?c.stoneMid:c.brickHi;
      for(let yy=y,row=0;yy<base;yy+=course,row++){
        const dy=Math.min(course-1,base-yy-1);
        r(x,yy,w,1,mortar);
        for(let xx=x-(row%2)*Math.floor(span/2),i=0;xx<end;xx+=span,i++){
          const a=Math.max(x,xx+1),n=Math.min(end,xx+span)-a;
          if(n<=0)continue;
          if(xx>=x)r(xx,yy+1,1,dy,mortar);
          const tone=(i*3+row*7+seed)%11;
          if(tone===2||tone===8)r(a,yy+1,n,dy,stone?c.stoneMid:c.brickBed);
          if(tone<6&&dy>1)r(a+1,yy+1,Math.min(n-1,3+tone),1,light);
          if(stone&&tone===6&&dy>3)r(a+1,yy+dy-1,Math.min(5,n-1),1,c.mortar);
        }
      }
    }else if(material==='wood'){
      for(let yy=y,i=0;yy<base;yy+=5,i++){
        r(x,yy,w,1,c.woodGrain);r(x,yy+1,w,1,c.woodHi);
        const knot=x+3+(i*17+seed*3)%Math.max(1,w-9);
        r(knot,yy+3,4,1,c.woodGrain);
      }
    }else if(material==='cream'){
      for(let yy=y+3,i=0;yy<base-1;yy+=8,i++){
        const a=x+(i*19+seed*7)%Math.max(1,w-6);
        r(a,yy,5,1,c.plaster);r(a+3,yy+1,2,1,c.plaster);
      }
      r(x,base-6,w,6,c.plaster);
    }else{
      for(let xx=x+2,i=0;xx<end-2;xx+=12,i++){
        r(xx,y,1,h,c.seam);r(xx+1,y+1,1,h-2,c.metalHi);
        if(h>12){r(xx+3,y+4,1,2,c.metal);r(xx+3,base-5,1,1,c.metal);}
        if(i%3===1&&h>17)ln(xx+4,y+7,xx+4,y+13,c.seam);
      }
    }
  }

  function sheetRoof(g,c,x,y,w,h,skin) {
    const {r,ln,poly}=g, end=x+w, base=y+h, pitch=Math.min(8,h-3);
    poly([[x,base],[x+5,y+pitch],[end-8,y],[end,base]],skin);
    ln(x+5,y+pitch,end-8,y,c.metalHi);
    for(let xx=x+11;xx<end-7;xx+=10){
      const yy=y+Math.round(pitch*(end-8-xx)/(w-13));
      ln(xx,yy+1,xx-3,base-1,c.seam);
      ln(xx+1,yy+1,xx-2,base-1,c.metalHi);
    }
    r(x,base-1,w,1,c.iron);
  }

  function roof(g,c,b,x,y,w,h) {
    const {r,ln,poly,oval}=g, end=x+w, mid=x+Math.floor(w/2), base=y+h;
    const form=b.design[3];
    if(form==='teeth'){
      for(let i=0;i<3;i++){
        const a=x+Math.floor(i*w/3),z=x+Math.floor((i+1)*w/3),peak=z-7;
        poly([[a,base],[peak,y+1],[z-3,y+4],[z,base]],c.iron);
        poly([[a+2,base-1],[peak,y+3],[peak,base-1]],c.window);
        for(let n=1;n<4;n++){
          const xx=a+Math.floor((peak-a)*n/4), yy=base-Math.floor((h-2)*n/4);
          r(xx,yy,1,base-yy,c.metal);
          if(n>1)r(xx-3,yy+4,2,2,c.shine);
        }
        ln(a,base-1,peak,y,c.stoneHi,2);
        ln(peak+2,y+2,z-2,base-2,c.roof);
      }
    }else if(form==='glass'){
      const ridge=x+Math.round(w*.41), rightRidge=ridge+Math.round(w*.22);
      poly([[x,base],[ridge,y],[rightRidge,y+1],[end,base]],c.iron);
      poly([[x+2,base-1],[ridge,y+2],[rightRidge-1,y+3],[end-3,base-1]],c.glass);
      poly([[ridge,y+2],[rightRidge-1,y+3],[end-3,base-1],[ridge,base-1]],c.window);
      for(let xx=x+8;xx<end-6;xx+=9){
        const yy=xx<ridge?base-Math.round(h*(xx-x)/(ridge-x)):xx<rightRidge?y+2:y+2+Math.round((h-2)*(xx-rightRidge)/(end-rightRidge));
        ln(xx,yy,xx-2,base,c.teal,2);
        if(yy<base-7)ln(xx+2,yy+4,xx+4,yy+2,c.shine);
      }
      ln(x,base-1,ridge,y,c.shine,2);ln(ridge,y,rightRidge,y+1,c.metalHi,2);
      ln(rightRidge,y+1,end-2,base-1,c.metal,2);r(x+6,base-4,w-13,1,c.teal);
    }else if(form==='barrel'){
      // Longitudinal glazing/standing seams turn over the barrel, with a dark return on the right.
      const glazed=b.design[0]==='greenhouse';
      for(let i=0;i<w;i++){
        const u=(i+.5-w/2)/(w/2), rise=Math.sqrt(Math.max(0,1-u*u));
        const yy=base-Math.round((h-1)*rise);
        const tone=glazed?(u>.58?c.glassLow:c.glass):(u>.54?c.slate:u<-.35?c.slateHi:c.roof);
        r(x+i,yy,1,base-yy,tone);
        r(x+i,yy,1,1,c.metalHi);
        if(i%10<2)r(x+i,yy+1,1,base-yy-1,i%10===0?c.metal:c.metalHi);
        if(glazed&&i%10>2&&i%10<7&&base-yy>6)r(x+i,yy+3,1,2,c.shine);
        if(!glazed&&base-yy>9&&i%10>1){r(x+i,yy+5,1,1,c.metalHi);r(x+i,base-6,1,1,c.seam);}
      }
      r(x+4,base-3,w-7,1,c.metal);
      r(mid-9,y+3,17,5,c.iron);r(mid-8,y+3,15,2,c.metalHi);
      for(let xx=mid-6;xx<mid+7;xx+=4)r(xx,y+5,2,2,c.slateHi);
    }else if(form==='mansard'||form==='signal'){
      const tile=form==='signal', hip=tile?Math.round(w*.32):11;
      poly([[x,base],[x+hip,y+1],[end-11,y+1],[end,base]],tile?c.tile:c.slate);
      for(let yy=y+4,row=0;yy<base-1;yy+=4,row++){
        const k=(base-yy)/(h-1), a=x+Math.ceil(hip*k), z=end-Math.ceil(11*k);
        r(a,yy,z-a,1,tile?c.woodDark:c.metal);
        for(let xx=a+2+(row%2)*3;xx<z-3;xx+=7)r(xx,yy-1,3,1,tile?c.tileHi:c.slateHi);
      }
      ln(x,base-1,x+hip,y+1,c.metalHi);r(x+hip,y,w-hip-11,2,tile?c.tileHi:c.slateHi);
      for(const ratio of (tile?[.45]:[.30,.72])){
        const cx=x+Math.round(w*ratio), cap=y+3;
        r(cx-5,cap+4,11,h-6,c.woodDark);r(cx-3,cap+5,7,h-8,c.glassLow);
        r(cx-3,cap+5,6,2,c.glass);r(cx,cap+6,1,h-9,c.metal);
        poly([[cx-7,cap+5],[cx,cap],[cx+7,cap+5]],tile?c.cream:c.metalHi);
        ln(cx,cap,cx+7,cap+5,c.iron);
      }
    }else if(form==='steps'){
      for(let i=0;i<4;i++){
        const dx=i*6, yy=y+9-i*3;
        r(x+dx,yy,w-2*dx,base-yy,c.stoneHi);r(x+dx,yy,w-2*dx,2,c.chalk);
        r(x+dx+1,yy+2,w-2*dx-2,1,c.plaster);
      }
      const yy=y+5;
      for(let xx=x+8;xx<end-7;xx+=7){r(xx,base-5,3,3,c.plaster);r(xx,base-5,2,1,c.chalk);}
      r(x+4,base-2,w-8,1,c.stoneDark);
      r(mid-13,yy-1,26,8,c.plaster);r(mid-11,yy,22,6,c.stoneDark);r(mid-9,yy,18,4,c.teal);
      for(const dx of [-5,0,5])r(mid+dx,yy+1,2,2,c.cream);
      for(const xx of [x+9,end-14]){r(xx,base-10,5,3,c.chalk);r(xx+1,base-9,3,2,c.plaster);}
    }else if(form==='tower'||form==='lantern'||form==='monitor'){
      const tw=Math.round(w*(form==='monitor'?.64:form==='tower'?.33:.47));
      const tx=x+Math.round((w-tw)*(form==='tower'?.64:.44));
      sheetRoof(g,c,x,base-8,w,8,c.slate);
      const cap=form==='tower'?6:3;
      r(tx,y+cap,tw,base-y-cap-2,c.iron);r(tx+2,y+cap+2,tw-5,h-cap-6,c.glassLow);
      for(let xx=tx+3;xx<tx+tw-4;xx+=7){
        r(xx,y+cap+2,4,2,c.glass);r(xx,y+cap+4,1,h-cap-7,c.metalHi);
      }
      r(tx+tw-4,y+cap+1,4,h-cap-2,c.seam);
      if(form==='tower'){
        const cx=tx+Math.floor(tw/2);
        poly([[tx-3,y+6],[cx-2,y],[cx+3,y],[tx+tw+2,y+6]],c.tile);
        ln(tx-3,y+6,cx-2,y,c.tileHi);r(tx-3,y+6,tw+5,2,c.woodDark);
      }else{
        r(tx-3,y+1,tw+6,2,c.metalHi);r(tx-2,y+3,tw+5,2,c.iron);
      }
      r(tx-1,base-3,tw+2,2,c.stoneHi);
    }else if(form==='platform'){
      sheetRoof(g,c,x+2,y+6,w-4,h-6,c.roof);
      r(x+2,y+1,w-4,2,c.metalHi);r(x+1,y+3,w-2,3,c.teal);
      for(let xx=x+7;xx<end-6;xx+=14){
        ln(xx,y+5,xx+4,y+10,c.iron);ln(xx+4,y+10,xx+8,y+5,c.metal);
      }
    }else if(form==='forge'){
      // Stepped iron forge roof with twin copper-capped chimneys and warm vent louver.
      sheetRoof(g,c,x,y+6,w,h-6,c.iron);
      r(x+4,y+5,w-8,2,c.copper);
      for(const ratio of [.24,.76]){
        const sx=x+Math.round(w*ratio);
        r(sx-4,y,8,h-4,c.iron);r(sx-3,y+1,2,h-6,c.metalHi);
        r(sx-6,y-1,12,2,c.copper);r(sx-5,y+1,10,1,c.tileHi);
      }
      r(mid-9,y+7,18,6,c.recess);
      for(let xx=mid-7;xx<mid+7;xx+=4)r(xx,y+8,2,4,c.copper);
    }else if(form==='turbine'||form==='dynamo'){
      // Ribbed copper/slate powerhouse dome with Gelo clerestory and twin insulator masts.
      for(let i=0;i<w;i++){
        const u=(i+.5-w/2)/(w/2), rise=Math.sqrt(Math.max(0,1-u*u));
        const yy=base-Math.round((h-2)*rise);
        const tone=u>.52?c.iron:u<-.32?c.slateHi:c.slate;
        r(x+i,yy,1,base-yy,tone);
        if(i%9===0)r(x+i,yy,1,base-yy,c.copper);
        r(x+i,yy,1,1,c.metalHi);
      }
      r(mid-12,y+4,24,6,c.iron);
      for(let xx=mid-10;xx<mid+10;xx+=5)r(xx,y+5,3,4,'#a9e9e9');
      if(form==='dynamo'){
        for(const ratio of [.22,.78]){
          const xx=x+Math.round(w*ratio);
          r(xx-1,y-2,2,8,c.iron);r(xx-3,y,6,2,c.chalk);r(xx-2,y-2,4,2,'#a9e9e9');
        }
        ln(x+Math.round(w*.22),y-1,x+Math.round(w*.78),y-1,c.copper);
      }
    }else{
      const lifted=form==='kiln'||form==='coils';
      sheetRoof(g,c,x,y+(lifted?8:1),w,h-(lifted?8:1),form==='lean'?c.slate:c.roof);
      if(form==='kiln'){
        const sx=x+Math.round(w*.67);
        poly([[sx-6,base-3],[sx-4,y+2],[sx+4,y+2],[sx+6,base-3]],c.brick);
        r(sx+2,y+3,3,h-6,c.brickShade);r(sx-6,y,12,2,c.brickHi);r(sx-5,y+2,10,2,c.brickLine);
        for(let yy=y+6;yy<base-4;yy+=4)r(sx-3,yy,7,1,c.brickLine);
      }else if(form==='coils'){
        let prev;
        for(const ratio of [.19,.44,.73]){
          const xx=x+Math.round(w*ratio);
          r(xx-2,y+2,3,9,c.iron);r(xx-4,y+7,8,2,c.metalHi);
          for(const j of [2,5]){r(xx-3,y+j,6,2,c.cream);r(xx-2,y+j,3,1,c.chalk);}
          if(prev){const half=Math.round((prev+xx)/2);ln(prev,y+1,half,y+4,c.iron);ln(half,y+4,xx,y+1,c.iron);}
          prev=xx;
        }
      }
    }
  }

  // Material illuminated at the left lip and shaded at the back of the reveal.
  function windowFrame(g,c,x,y,w,h,trim) {
    const {r}=g;
    r(x-2,y-2,w+4,h+5,c.recess);r(x-2,y-2,w+4,1,trim);
    r(x-1,y-1,1,h+1,c.iron);r(x+w,y,1,h,c.metal);
    r(x-3,y+h+1,w+6,2,trim);r(x-2,y+h+3,w+4,1,c.iron);
  }
  function interior(g,c,kind,x,y,w,h,look,night) {
    const {r,ln,oval,poly}=g, base=y+h, cx=x+Math.floor(w*.48), shelf=base-4;
    r(x,y,w,h,c.glassLow);r(x+1,y+1,w-2,Math.max(3,Math.floor(h*.38)),night?c.warmGlass:c.window);
    r(x+1,y+1,w-2,1,night?c.lamp:c.shine);
    r(x+1,base-3,w-2,3,c.recess);
    if(w<9||h<8)return;
    if(kind==='plants'){
      for(let xx=x+4,i=0;xx<x+w-2;xx+=8,i++){
        const tall=i%2?7:4;
        ln(xx,shelf-2,xx+1,shelf-tall-2,c.leafDark);
        oval(xx-1,shelf-tall,2,2,c.leaf);oval(xx+2,shelf-tall-1,2,2,c.leafHi);
        poly([[xx-3,shelf-2],[xx+3,shelf-2],[xx+2,shelf+2],[xx-2,shelf+2]],c.copper);
        r(xx-3,shelf-2,6,1,c.woodHi);
      }
    }else if(kind==='bench'||kind==='oriel'){
      const cy=Math.max(y+5,shelf-4);
      if(look%2===0&&w>13){
        oval(cx-2,cy,4,4,c.iron);oval(cx-2,cy,2,2,c.metalHi);r(cx-2,cy,1,1,c.ink);
        r(cx+1,cy,5,3,c.metal);r(cx+3,cy-2,3,2,c.woodHi);
      }else{
        ln(cx-3,shelf-1,cx+2,cy-2,c.ink,2);ln(cx+2,cy-2,cx-1,cy-5,c.iron);
        r(cx-4,cy-5,5,2,c.iron);r(cx-4,cy-3,4,1,night?c.lamp:c.stoneHi);
      }
      r(x+2,shelf,w-4,2,c.woodHi);r(x+4,shelf+2,2,2,c.iron);
    }else{
      const px=x+Math.floor(w*.25);
      r(px-1,shelf-4,5,4,c.wood);r(px,shelf-6,3,2,c.chalk);
      if(w>13){
        const xx=x+w-7;
        r(xx,shelf-5,4,6,c.teal);r(xx+1,shelf-7,2,2,c.metalHi);
        r(px-2,shelf+1,w-7,1,c.woodHi);
      }
    }
  }

  function shopWindow(g,c,kind,x,y,w,h,look,night) {
    if(w<7||h<8)return;
    const {r,ln,oval,poly}=g, mid=x+Math.floor(w/2),base=y+h;
    if(kind==='round'){
      const rad=Math.max(3,Math.min(Math.floor(w/2)-1,Math.floor(h/2))), cy=y+Math.floor(h/2);
      oval(mid+1,cy+1,rad+2,rad+2,c.recess);oval(mid,cy,rad+2,rad+2,c.woodHi);
      oval(mid,cy,rad,rad,c.iron);oval(mid,cy,rad-2,rad-2,night?c.warmGlass:c.window);
      r(mid-rad+3,cy-3,2*rad-5,2,night?c.window:c.glass);
      r(mid-1,cy-rad+1,2,2*rad-2,c.iron);r(mid-rad+1,cy,2*rad-2,2,c.metal);
      if(rad>5){r(mid-rad+3,cy-4,3,1,c.shine);r(mid+2,cy-rad+2,2,1,c.shine);}
      r(mid-rad,cy+rad+2,rad*2,2,c.stoneDark);return;
    }
    if(kind==='arcade'&&w>14){
      const span=Math.floor(w/2);
      for(let i=0;i<2;i++){
        const xx=x+i*span, rx=Math.floor((span-3)/2),cx=xx+rx+1,cy=y+5;
        oval(cx,cy,rx+2,6,c.stoneHi);r(cx-rx-2,cy,(rx+2)*2,h-4,c.stoneHi);
        oval(cx,cy,rx,4,c.glassLow);r(cx-rx,cy,2*rx,h-5,c.glassLow);
        r(cx-rx+1,cy,rx*2-2,3,night?c.warmGlass:c.glass);
        r(cx,cy-3,1,h-2,c.iron);r(cx-rx,cy+4,2*rx,1,c.metal);r(cx-1,y-2,3,3,c.chalk);
      }
      r(x-1,base,w+2,2,c.stoneHi);r(x,base+2,w,1,c.iron);return;
    }
    windowFrame(g,c,x,y,w,h,kind==='oriel'?c.woodHi:c.metalHi);
    interior(g,c,kind,x,y,w,h,look,night);
    if(kind==='oriel'){
      poly([[x-2,y],[x+3,y-3],[x+w-4,y-3],[x+w+2,y],[x+w,y+1],[x,y+1]],c.teal);
      r(x+1,y+2,3,h-2,c.glassLow);r(x+w-4,y+2,3,h-2,c.glassLow);
      for(const dx of [3,w-5]){r(x+dx,y+1,2,h-1,c.woodDark);r(x+dx,y+2,1,4,c.woodHi);}
      r(x+2,base+1,w-4,2,c.woodHi);
    }else if(kind==='shutters'){
      const sw=Math.max(4,Math.floor(w*.33));
      r(x-1,y,sw+1,h,c.iron);r(x,y,sw-1,h-1,c.teal);
      for(let yy=y+2;yy<base-1;yy+=3){r(x+1,yy,sw-2,1,c.metalHi);r(x+1,yy+1,sw-2,1,c.metal);}
      r(x+sw+Math.floor((w-sw)/2),y,1,h,c.metal);
    }else{
      for(let xx=x+Math.max(8,Math.round(w/(w>24?3:2)));xx<x+w-2;xx+=Math.max(8,Math.round(w/(w>24?3:2)))){
        r(xx,y,2,h,c.iron);r(xx,y+1,1,4,c.metalHi);
      }
      if(w>19){ln(x+3,y+5,x+6,y+2,night?c.window:c.glass);r(x+w-5,y+2,3,1,c.shine);}
    }
    r(x,y+Math.max(4,Math.floor(h*.33)),w,1,c.metal);
  }

  function archFront(g,c,x,y,w,h) {
    const {r}=g, mid=x+Math.floor(w/2), rx=Math.floor((w-10)/2), rise=Math.min(24,Math.floor(h*.40)), spring=y+rise+8;
    const stones=[c.stoneHi,c.stoneMid,c.stone,c.stoneHi,c.stoneMid,c.stoneHi];
    for(let i=-rx-3;i<=rx+3;i++){
      const norm=Math.min(1,Math.max(-1,i/(rx+4))), angle=Math.acos(norm)*13/Math.PI;
      const out=spring-Math.round((rise+4)*Math.sqrt(1-norm*norm));
      const inner=spring-(Math.abs(i)<rx?Math.round(rise*Math.sqrt(1-(i/rx)**2)):0);
      r(mid+i,out-1,1,1,c.mortar);
      r(mid+i,out,1,Math.max(1,inner-out),angle%1<.10?c.mortar:stones[Math.floor(angle)%6]);
      if(Math.abs(i)>=rx)continue;
      r(mid+i,inner,1,y+h-inner,c.recess);r(mid+i,inner+1,1,2,c.iron);
      if(inner+4<spring){
        r(mid+i,inner+4,1,spring-inner-3,c.glassLow);
        if(i>0&&i%13<5&&spring-inner>10)r(mid+i,inner+6,1,2,c.glass);
        if(i%11===0)r(mid+i,inner+3,1,spring-inner-2,c.iron);
      }
    }
    r(mid-3,y+2,6,2,c.chalk);r(mid-2,y+4,5,6,c.stoneHi);
    for(const xx of [x+1,x+w-6]){
      r(xx,spring,5,y+h-spring,c.stone);r(xx,spring,2,y+h-spring,c.stoneHi);
      for(let yy=spring+7;yy<y+h-2;yy+=8)r(xx,yy,5,1,c.mortar);
      r(xx-1,spring-2,7,3,c.stoneHi);r(xx-1,y+h-5,7,4,c.stoneDark);
    }
    r(x,y,w,2,c.stoneHi);r(x+1,y+2,w-2,2,c.stoneDark);
    return spring;
  }

  function porch(g,c,x,y,w,kind) {
    const {r,ln,poly}=g, z=x+w;
    const top=kind==='tile'?c.tileHi:kind==='wood'?c.woodHi:c.metalHi;
    const skin=kind==='tile'?c.tile:kind==='wood'?c.wood:c.teal;
    poly([[x,y+4],[x+3,y],[z-4,y],[z,y+4],[z,y+6],[x,y+6]],skin);
    r(x+3,y,w-7,1,top);
    for(let xx=x+8;xx<z-4;xx+=8)ln(xx,y+1,xx-2,y+4,top);
    r(x,y+4,w,1,top);r(x,y+5,w,2,c.iron);
    r(x+2,y+7,2,2,c.woodDark);r(z-4,y+7,2,2,c.woodDark);
  }

  const glyphs={
    A:[2,5,7,5,5],B:[6,5,6,5,6],C:[3,4,4,4,3],D:[6,5,5,5,6],E:[7,4,6,4,7],
    F:[7,4,6,4,4],G:[3,4,5,5,3],H:[5,5,7,5,5],I:[7,2,2,2,7],J:[1,1,1,5,2],
    K:[5,5,6,5,5],L:[4,4,4,4,7],
    1:[2,6,2,2,7],2:[6,1,2,4,7],3:[6,1,2,1,6],4:[5,5,7,1,1]
  };
  function addressPlate(g,c,b,x,y) {
    const {r}=g;
    r(x,y,13,9,c.iron);r(x,y,12,1,c.stoneHi);r(x+1,y+1,11,6,c.teal);
    for(const [i,char] of [b.lot[0],b.lot.at(-1)].entries()){
      (glyphs[char]??[7,1,3,0,2]).forEach((bits,dy)=>{
        for(let dx=0;dx<3;dx++)if(bits&(4>>dx))r(x+3+i*4+dx,y+2+dy,1,1,c.chalk);
      });
    }
  }
  function entry(g,c,b,x,top,w,night) {
    const {r,poly}=g,foot=b.foot,h=foot-top;
    r(x-2,top-2,w+4,h+2,c.ink);r(x-3,top-3,w+6,2,c.stoneHi);r(x-2,top-1,w+4,2,c.iron);
    r(x-1,top+1,2,h-2,c.metalHi);
    if(b.open){
      r(x+1,top+1,w-2,h-1,c.interior);r(x+3,top+3,w-8,h-8,c.recess);
      r(x+4,top+4,w-10,Math.max(4,h-16),night?c.window:c.glassLow);
      r(x+4,top+4,w-10,2,night?c.lamp:c.glass);r(x+3,foot-10,w-8,2,c.wood);
      r(x+5,foot-8,2,3,c.iron);
      const doorType=b.look%3;
      if(doorType===0){
        // Varnished folding timber. Two inset panels catch the light at different angles.
        poly([[x+1,top+1],[x+7,top+4],[x+7,foot-4],[x+1,foot]],c.woodDark);
        poly([[x+2,top+3],[x+6,top+5],[x+6,foot-5],[x+2,foot-2]],c.wood);
        r(x+2,top+6,3,Math.floor(h*.30),c.window);r(x+2,top+6,3,2,c.glass);
        r(x+3,foot-10,3,4,c.woodGrain);r(x+5,foot-13,2,2,'#a9e9e9');
        r(x+8,foot-4,w-9,3,c.ink);
      }else if(doorType===1){
        // Sliding steel leaf on a visible rail, drawn back from the sill.
        r(x+w-6,top+2,5,h-3,c.teal);r(x+w-6,top+4,1,h-6,c.metalHi);
        r(x+w-4,top+6,3,Math.floor(h*.3),c.glassLow);r(x+w-4,top+6,3,2,c.glass);
        r(x+w-7,foot-12,2,4,c.ink);r(x+w-7,foot-12,1,2,'#a9e9e9');
        r(x+1,foot-4,w-8,3,c.ink);
      }else{
        poly([[x+w-7,top+5],[x+w-1,top+1],[x+w-1,foot],[x+w-7,foot-4]],c.teal);
        r(x+w-6,top+7,3,Math.floor(h*.32),c.glassLow);r(x+w-6,top+7,3,2,c.glass);
        r(x+w-6,foot-10,2,2,'#a9e9e9');r(x+1,foot-4,w-9,3,c.ink);
      }
    }else{
      r(x+1,top+1,w-2,h-2,c.stoneDark);
      for(let yy=top+3;yy<foot-3;yy+=4){r(x+1,yy,w-2,1,c.metalHi);r(x+1,yy+1,w-2,1,c.metal);}
      r(x+Math.floor(w/2)-2,foot-7,5,2,c.ink);r(x+Math.floor(w/2)-1,foot-8,3,1,c.metalHi);
    }
    r(x-3,foot-1,w+6,2,c.stoneHi);r(x-4,foot+1,w+8,2,c.stoneDark);r(x-4,foot+1,w+7,1,c.chalk);
  }
  function serviceWing(g,c,b,x,top,w,night) {
    const {r,ln,poly,oval}=g, base=b.foot,end=x+w, eave=top+7;
    const material=b.design[1], style=b.design[0];
    const isStone=style==='arches'||style==='central'||style==='platform';
    cladding(g,c,isStone?'stone':material,x+1,eave,w-2,base-eave-2,b.look+2);
    r(x,base-3,w,3,c.iron);r(x,base-4,w,1,c.stoneHi);
    poly([[x,eave],[x+3,top+2],[end-4,top],[end,eave]],isStone?c.slate:c.roof);
    ln(x+3,top+2,end-4,top,c.metalHi);
    for(let xx=x+6;xx<end-3;xx+=5)ln(xx,top+3,xx-2,eave-1,c.metal);
    r(x,eave,w,1,c.metalHi);r(x,eave+1,w,2,c.iron);
    const cy=Math.min(base-14,eave+9), wx=x+3, ww=w-7;
    if(style==='coils'||style==='workshops'||style==='depot'){
      r(wx,cy,ww,13,c.iron);r(wx+1,cy+1,ww-2,11,c.seam);
      for(let xx=wx+2;xx<wx+ww-1;xx+=3){r(xx,cy+2,1,9,c.metalHi);r(xx+1,cy+3,1,8,c.iron);}
      if(base-cy>24){
        r(wx+2,cy+14,2,6,c.copper);r(wx+2,cy+19,ww-5,2,c.copper);r(wx+ww-5,cy+20,2,base-cy-23,c.iron);
      }
    }else if(style==='dock'||style==='signal'){
      r(wx,cy,ww,13,c.woodDark);r(wx+1,cy+1,ww-2,10,c.wood);
      ln(wx+1,cy+2,wx+ww-3,cy+10,c.woodHi,2);
      r(wx,cy+3,4,2,c.iron);r(wx,cy+9,4,2,c.iron);r(wx+ww-3,cy+6,2,2,c.iron);
      if(base-cy>21){oval(x+Math.floor(w/2),base-7,5,4,c.woodDark);oval(x+Math.floor(w/2),base-7,3,2,c.woodHi);}
    }else{
      const hh=Math.min(base-cy-7,17);
      shopWindow(g,c,style==='greenhouse'?'plants':'display',wx+1,cy,ww-1,hh,b.look,night);
      if(base-cy>29){
        r(wx,base-10,ww,6,c.metal);r(wx+1,base-9,ww-2,3,c.metalHi);
        for(let xx=wx+3;xx<wx+ww-2;xx+=3)r(xx,base-9,1,3,c.metal);
      }
    }
    const cx=x+Math.floor(w/2);
    if(style==='dock'){
      // Jib foot and winding drum are fixed to the roof of the waterside store.
      r(x+4,top-6,3,11,c.woodDark);ln(x+5,top-5,end-3,top-11,c.woodHi,2);
      ln(x+6,top+1,end-5,top-9,c.iron);ln(end-3,top-10,end-3,top,c.iron);
      r(end-5,top-1,3,2,c.copper);oval(x+5,top+1,3,3,c.iron);r(x+4,top,2,2,c.metalHi);
    }else if(style==='signal'){
      r(cx,top-10,2,13,c.iron);r(cx-2,top+1,6,2,c.stoneHi);
      ln(cx-6,top-10,cx+3,top-6,c.copper,3);r(cx-5,top-9,2,3,c.chalk);
      oval(cx+1,top-6,2,2,c.ink);r(cx+1,top-7,1,1,night?c.lamp:c.glass);
    }else if(style==='coils'){
      for(const xx of [x+4,end-7]){
        r(xx,top-8,2,11,c.metal);r(xx-2,top-6,6,2,c.chalk);r(xx-1,top-3,5,2,c.stoneHi);
      }
      ln(x+5,top-8,cx,top-6,c.iron);ln(cx,top-6,end-6,top-8,c.iron);
    }else if(style==='workshops'||style==='depot'){
      r(cx-3,top-5,7,9,c.metal);r(cx-2,top-4,2,7,c.metalHi);
      poly([[cx-7,top-5],[cx-3,top-9],[cx+3,top-9],[cx+7,top-5]],c.metalHi);
      r(cx-6,top-5,12,2,c.iron);r(cx-1,top-3,3,1,c.ink);
    }else if(style==='greenhouse'){
      // A hinged ventilation sash stands open above the annex.
      poly([[x+2,top],[x+5,top-7],[end-3,top-4],[end-6,top+2]],c.glassLow);
      ln(x+5,top-7,end-3,top-4,c.shine);ln(x+2,top,x+5,top-7,c.metalHi);ln(end-3,top-4,end-3,top+1,c.iron);
      ln(cx,top-5,cx-3,top+1,c.teal);
    }else if(style==='rails'||style==='platform'){
      // Twin iron brackets carry a short platform awning above the aperture.
      porch(g,c,x,cy-7,w,style==='rails'?'wood':'metal');
      ln(x+2,cy+4,x+6,cy,c.iron);ln(end-4,cy+4,end-8,cy,c.iron);
    }else if(style==='arches'){
      // Reclaimed dressed stone on the little abutment beside the arch.
      r(x+2,top-3,w-4,5,c.stone);r(x+1,top-4,w-2,2,c.stoneHi);
      for(let xx=x+4;xx<end-3;xx+=5){r(xx,top-7,2,3,c.iron);r(xx,top-7,1,1,c.metalHi);}
      r(x+3,top-8,w-5,1,c.metal);
    }
    const pipe=b.design[4]==='left'?end-3:x+1;
    r(pipe,eave+3,2,base-eave-5,c.iron);r(pipe,eave+4,1,base-eave-8,c.metalHi);
  }

  function upperFacade(g,c,b,left,end,eave,available,night) {
    const {r,ln,oval,poly}=g,style=b.design[0],x=b.x,w=end-left,yy=eave+5;
    if(available<6)return;
    const ph=Math.min(11,available-1), side=Math.max(9,Math.floor(w*.25));
    if(['greenhouse','signal','workshops','depot'].includes(style)){
      const trim=style==='signal'?c.woodDark:c.metal;
      r(left+3,yy,w-6,ph,c.recess);
      for(let xx=left+5,i=0;xx<end-6;xx+=8,i++){
        const pw=Math.min(6,end-5-xx);
        r(xx,yy+1,pw,ph-3,night&&i%3===1?c.warmGlass:c.glassLow);
        r(xx,yy+1,pw-1,2,night&&i%3===1?c.lamp:c.glass);
        r(xx-1,yy+1,1,ph-2,trim);
      }
      r(left+3,yy+ph-1,w-6,1,c.metalHi);
    }else if(style==='coils'){
      for(const xx of [left+6,left+16,end-11]){
        r(xx,yy+1,2,5,c.iron);r(xx-2,yy,5,2,c.cream);r(xx-1,yy+3,4,1,c.stoneHi);
      }
      ln(left+7,yy+1,left+17,yy+3,c.iron);ln(left+17,yy+3,x,yy+5,c.iron);
      ln(x,yy+5,end-10,yy+1,c.iron);
    }else if(style==='dock'||style==='platform'){
      for(let xx=left+5;xx<end-7;xx+=12){
        ln(xx,yy,xx+5,yy+ph-2,c.woodDark,2);ln(xx+5,yy+ph-2,Math.min(xx+12,end-4),yy,c.woodDark);
      }
      r(left+3,yy+ph-1,w-6,2,style==='dock'?c.woodHi:c.metalHi);
    }else if(style==='rails'&&ph>=7){
      oval(x,yy+4,5,5,c.iron);oval(x,yy+4,4,4,c.chalk);
      r(x,yy+1,1,4,c.metal);r(x,yy+4,3,1,c.metal);
      r(left+5,yy+4,side-4,2,c.wood);r(end-side,yy+4,side-5,2,c.wood);
    }else{
      r(left+3,yy+2,w-6,1,c.stoneHi);
      if(ph>6){
        for(const xx of [left+6,end-16]){
          r(xx,yy+1,10,5,c.stoneDark);r(xx+1,yy+2,8,2,c.stoneHi);
          for(const j of [2,5])r(xx+j,yy+2,1,2,c.metal);
        }
      }
    }
  }

  function shop(g,c,block,b,night) {
    const {r,ln,poly}=g, material=b.design[1],form=b.design[3],side=b.design[4];
    const start=Math.round(b.x-b.w/2),finish=start+b.w,foot=b.foot,top=foot-b.h;
    const wing=side==='none'?0:Math.round(b.w*.21);
    const left=start+(side==='left'?wing:0),end=finish-(side==='right'?wing:0),w=end-left;
    const cap=Math.min(23,Math.max(14,Math.round(b.h*.29))),eave=top+cap;
    const stoneArch=form==='arch',style=block.style,trim=c[styles[style].trim];
    const lit=night&&b.open;
    if(!night){
      poly([[start+2,foot-1],[finish,foot-1],[finish-4,foot+3],[b.x+11,foot+3],[b.x+10,foot+1],[b.x-10,foot+1],[b.x-12,foot+4],[start-2,foot+4]],c.shadow);
    }
    if(wing)serviceWing(g,c,b,side==='left'?start:end,top+b.inset,wing,lit);
    cladding(g,c,material,left+1,stoneArch?top:eave,w-4,foot-(stoneArch?top:eave),b.look);
    // A narrow return puts the main frontage ahead of its low wing.
    r(end-4,stoneArch?top+3:eave,4,foot-(stoneArch?top+3:eave),material==='brick'?c.brickShade:c.seam);
    r(left,foot-5,w,5,c.iron);r(left+1,foot-5,w-2,1,c.stoneHi);
    let facadeStart=eave+4;
    if(stoneArch){
      facadeStart=archFront(g,c,left,top,w,b.h)-1;
    }else{
      roof(g,c,b,left,top,w,cap);
      r(left,eave,w,2,trim);r(left,eave+2,w,3,c.iron);r(left+2,eave+5,w-4,1,c.seam);
      for(let xx=left+7;xx<end-5;xx+=17){r(xx,eave+2,3,2,c.metal);r(xx,eave+2,1,1,c.metalHi);}
    }
    const dh=Math.min(37,Math.max(25,foot-facadeStart-5));
    const doorTop=foot-dh,dw=b.w>=94?19:17;
    const rawCenter=b.x+(stoneArch?0:(b.doorOffset||0));
    const doorCenter=Math.max(left+15,Math.min(end-15,rawCenter));
    const doorX=doorCenter-Math.floor(dw/2);
    const archShop=style==='arches'&&stoneArch;
    const desiredH=archShop?23:style==='greenhouse'?29:b.look%3===1?25:22;
    const sill=foot-(style==='dock'||style==='workshops'||style==='forges'?7:9);
    const wy=Math.max(facadeStart+4,sill-desiredH), wh=sill-wy;
    if(!stoneArch)upperFacade(g,c,b,left,end,eave,Math.min(doorTop-4,wy-3)-eave-5,lit);
    const bounds=[[left+6,doorX-4],[doorX+dw+4,end-6]];
    const main=side==='right'||(side==='none'&&b.look%2===0)?0:1;
    for(const [i,[x,z]] of bounds.entries()){
      const width=z-x;if(width<7)continue;
      const kind=i===main?b.design[2]:style==='greenhouse'?'plants':style==='workshops'||style==='coils'||style==='forges'?'bench':'display';
      const offset=kind==='round'?0:i===main?0:Math.min(3,Math.max(0,wh-13));
      shopWindow(g,c,kind,x,wy+offset,width,wh-offset,b.look+i,lit);
      if(kind!=='round'&&foot-sill>=9&&width>14){
        const trimMat=material==='wood'||style==='arches'?c.woodDark:c.metal;
        r(x,sill+5,width,3,trimMat);r(x+1,sill+5,width-2,1,trim);
        for(let xx=x+4;xx<z-3;xx+=8)r(xx,sill+6,1,2,c.seam);
      }
      if(kind==='oriel'||(kind==='display'&&b.look%3===2)||(width>=28&&b.look%4===3)){
        porch(g,c,x-2,wy+offset-7,width+4,material==='brick'||style==='forges'?'tile':archShop?'wood':'metal');
      }
    }
    if(style==='platform'&&wy-eave>8){
      porch(g,c,left,eave+4,w,'metal');
      for(const xx of [left+2,end-4]){
        r(xx,eave+10,2,foot-eave-12,c.metal);r(xx,eave+10,1,foot-eave-13,c.metalHi);
        ln(xx,eave+15,xx+(xx===left+2?5:-5),eave+10,c.iron);
      }
    }
    if(!stoneArch){
      const xx=side==='left'?end-4:left+1;
      r(xx,eave+5,2,foot-eave-12,style==='coils'||style==='workshops'||style==='forges'||style==='dynamo'?c.copper:c.metalHi);
      for(const yy of [eave+9,foot-13])r(xx-1,yy,4,2,c.metal);
      ln(xx,foot-8,xx+(xx===left+1?2:-2),foot-5,c.iron,2);
    }
    entry(g,c,b,doorX,doorTop,dw,lit);
    // Street-level character props so neighboring studios feel distinct.
    const propKind=(b.look+block.index)%4;
    if(propKind===0&&!stoneArch){
      // Hanging iron workshop sign projecting from the corner.
      const sx=side==='left'?end:left-9, sy=eave+9;
      r(side==='left'?end-1:left-8,sy,9,1,c.iron);
      r(sx,sy+2,8,6,c.iron);r(sx+1,sy+3,6,4,style==='forges'?c.copper:style==='dynamo'?'#a9e9e9':c.teal);
    }else if(propKind===1){
      // Planter box with leafy shrub near the outer corner.
      const px=doorCenter>b.x?left+4:end-16;
      r(px,foot-6,12,6,c.woodDark);r(px+1,foot-5,10,3,c.wood);
      r(px+2,foot-9,8,4,c.leafDark);r(px+3,foot-10,5,3,c.leaf);r(px+4,foot-10,2,1,c.leafHi);
    }else if(propKind===2){
      // Stacked studio crate or copper barrel beside the wall.
      const cx=doorCenter>b.x?left+3:end-13;
      r(cx,foot-8,9,8,c.woodDark);r(cx+1,foot-7,7,6,c.wood);ln(cx+1,foot-7,cx+7,foot-2,c.woodGrain);
      r(cx+2,foot-13,6,5,c.copper);r(cx+2,foot-11,6,1,c.iron);
    }
    // The address is enamel lettering fixed to the lintel or to its upper wall.
    const signY=doorTop-13;
    if(signY>=top+4){
      if(!stoneArch&&signY>=eave+5&&b.look%3===1){
        r(doorX-3,signY-1,dw+6,11,c.woodDark);r(doorX-2,signY,dw+4,8,c.wood);
      }
      addressPlate(g,c,b,doorCenter-6,signY);
    }
    if(!stoneArch&&doorTop-eave>=11&&b.look%3===2)porch(g,c,doorX-4,doorTop-9,dw+8,'metal');
    // A small shaded lamp sits on the jamb, with the same warm light as the room.
    const lampX=doorX+dw+1,lampY=doorTop+4;
    r(lampX,lampY-2,2,3,c.iron);r(lampX-1,lampY,5,2,c.iron);
    r(lampX,lampY+2,3,3,lit?c.lamp:c.stoneHi);r(lampX,lampY+5,3,1,c.metal);
  }
  function render(ctx,block,mode,overview,part='all') {
    const c=themes[mode], g=pixels(ctx);
    // Low depots between two pavements keep their sill and door at full height.
    // Only the roof height gives way to the walking surface immediately behind.
    const buildings=block.buildings.map((b,i)=>{
      let top=b.foot-b.h;
      for(const path of block.paths){
        const bottom=path.y+path.h;
        if(bottom<=b.foot && bottom>top-2 && b.x+b.w/2>path.x && b.x-b.w/2<path.x+path.w)top=bottom+2;
      }
      const design=streetLots[block.style][i],h=b.foot-top;
      return {...b,h,design,inset:Math.round(h*(.26+(b.look%3)*.035))};
    }).sort((a,b)=>a.foot-b.foot);
    const boxes=buildings.map(b=>({x:b.x-b.w/2-2,y:b.foot-b.h-2,w:b.w+4,h:b.h+6}));
    const occupied=[...block.paths,...(block.reserved??[]),...boxes], mark=findLandmark(block,occupied);
    if(mark)occupied.push(mark.box);
    if(part==='all'||part==='garden'){
      garden(g,block,c,overview,occupied);
      if(mark)landmark(g,c,block.style,mark.x,mark.y,overview);
    }
    for(const b of buildings){
      if(part!=='all'&&part!==b.id)continue;
      if(mode==='night'&&b.open){
        g.poly([[b.x-8,b.foot+2],[b.x+8,b.foot+2],[b.x+14,b.foot+9],[b.x-14,b.foot+9]],'#516166');
      }
      shop(g,c,block,b,mode==='night');
    }
  }
  function layerFor(block,mode,overview,part){
    let variants=layers.get(block);
    if(!variants){variants=new Map();layers.set(block,variants);}
    const key=mode+(overview?'Far':'Near')+part;
    if(!variants.has(key)){
      const layer=document.createElement('canvas');
      layer.width=W;layer.height=H;
      render(layer.getContext('2d'),block,mode,overview,part);
      variants.set(key,layer);
    }
    return variants.get(key);
  }
  const landmarkCache=new WeakMap();
  function blockMeta(block){
    if(landmarkCache.has(block))return landmarkCache.get(block);
    const style=block.style;
    const buildings=block.buildings.map((b,i)=>{
      let top=b.foot-b.h;
      for(const path of block.paths){
        const bottom=path.y+path.h;
        if(bottom<=b.foot && bottom>top-2 && b.x+b.w/2>path.x && b.x-b.w/2<path.x+path.w)top=bottom+2;
      }
      const design=streetLots[style][i],h=b.foot-top;
      const start=Math.round(b.x-b.w/2), finish=start+b.w;
      const side=design[4], wing=side==='none'?0:Math.round(b.w*.21);
      const left=start+(side==='left'?wing:0), end=finish-(side==='right'?wing:0), w=end-left;
      const cap=Math.min(23,Math.max(14,Math.round(h*.29))), eave=top+cap;
      const stoneArch=design[3]==='arch';
      const facadeStart=stoneArch?(top+Math.min(24,Math.floor(h*.40))+7):(eave+4);
      const dw=b.w>=94?19:17;
      const rawCenter=b.x+(stoneArch?0:(b.doorOffset||0));
      const doorCenter=Math.max(left+15,Math.min(end-15,rawCenter));
      const doorX=doorCenter-Math.floor(dw/2);
      const archShop=style==='arches'&&stoneArch;
      const desiredH=archShop?23:style==='greenhouse'?29:b.look%3===1?25:22;
      const sill=b.foot-(style==='dock'||style==='workshops'||style==='forges'?7:9);
      const wy=Math.max(facadeStart+4,sill-desiredH), wh=sill-wy;
      const bounds=[[left+6,doorX-4],[doorX+dw+4,end-6]];
      const main=side==='right'||(side==='none'&&b.look%2===0)?0:1;
      const [bx,bz]=bounds[main], bw=bz-bx;
      const win=(bw>=7&&wh>=8)?{x:bx,y:wy,w:bw,h:wh,kind:design[2]}:null;
      return {...b,h,top,left,end,mainW:w,design,win};
    });
    const boxes=buildings.map(b=>({x:b.x-b.w/2-2,y:b.foot-b.h-2,w:b.w+4,h:b.h+6}));
    const occupied=[...block.paths,...(block.reserved??[]),...boxes];
    const mark=findLandmark(block,occupied);
    const meta={buildings,mark};
    landmarkCache.set(block,meta);
    return meta;
  }

  function drawLife(ctx,block,mode,time,overview=false){
    const c=themes[mode], night=mode==='night', g=pixels(ctx), {r,ln,oval}=g;
    const {buildings,mark}=blockMeta(block);
    const sec=time/1000;
    const smokeHi=night?'#7e9aa0':'#dfe7e2';
    const smokeMid=night?'#58747c':'#c2d0ca';
    const smokeLow=night?'#3e5860':'#9eb2ad';

    // Organic native-pixel chimney wisps that curl gently and dissolve into 1px motes.
    const drawSmoke=(ox,oy,seed,maxRise)=>{
      for(let p=0;p<6;p++){
        const phase=((sec*0.27+p/6+seed)%1+1)%1;
        const sway=Math.sin(sec*1.8+p*1.4+seed*5.1)*(0.7+phase*1.3);
        const px=Math.round(ox+phase*10+sway);
        const py=Math.round(oy-phase*maxRise);
        const fade=Math.sin(phase*Math.PI);
        if(phase<0.28){
          ctx.globalAlpha=fade*(night?0.58:0.68);
          r(px,py,2,1,smokeHi);
          r(px-1,py+1,1,1,smokeMid);
        }else if(phase<0.68){
          ctx.globalAlpha=fade*(night?0.52:0.62);
          r(px,py,2,1,smokeHi);
          r(px+1,py-1,2,1,smokeMid);
          r(px-1,py+1,1,1,smokeLow);
        }else{
          const spread=Math.round((phase-0.68)*9);
          ctx.globalAlpha=fade*(night?0.44:0.52);
          r(px-spread,py,1,1,smokeMid);
          r(px+1+spread,py-1,1,1,smokeLow);
        }
      }
    };

    ctx.save();
    for(const [i,b] of buildings.entries()){
      const form=b.design[3], left=b.left, w=b.mainW, mid=left+Math.floor(w/2);

      // 1. Chimney smoke (kiln & forge flues only).
      if(form==='kiln'){
        drawSmoke(left+Math.round(w*.67),b.top-1,i*0.19+block.index*0.11,20);
      }else if(form==='forge'){
        drawSmoke(left+Math.round(w*.24),b.top-2,i*0.23+block.index*0.07,19);
        drawSmoke(left+Math.round(w*.76),b.top-2,i*0.23+block.index*0.07+0.43,19);
      }

      // 2. Forge louver breathing ember glow and occasional 1x1 rising sparks.
      if(form==='forge'){
        const pulse=0.5+0.5*Math.sin(sec*3.2+i*1.7+block.index);
        for(let xx=mid-7;xx<mid+7;xx+=4){
          ctx.globalAlpha=(night?0.34:0.24)+pulse*0.28;
          r(xx,b.top+8,2,4,'#d9874c');
          ctx.globalAlpha=(night?0.42:0.28)+pulse*0.32;
          r(xx,b.top+9,2,2,'#f0c674');
        }
        for(let k=0;k<2;k++){
          const sp=((sec*0.85+i*0.37+k*0.53)%1+1)%1;
          if(sp<0.65){
            const sx=Math.round(mid-4+k*7+Math.sin(sec*5.2+i+k*2.1)*2);
            const sy=Math.round(b.top+7-sp*15);
            ctx.globalAlpha=(1-sp/0.65)*(night?0.85:0.72);
            r(sx,sy,1,1,k===0?'#f0c674':'#d9874c');
          }
        }
      }

      // 3. Delicate Gelo spark glints along Coils, Dynamo, and Turbine rooflines.
      if(form==='coils'){
        const p0=left+Math.round(w*.19), p1=left+Math.round(w*.44), p2=left+Math.round(w*.73);
        const t=((sec*0.55+i*0.31+block.index*0.13)%1+1)%1;
        const a=t<0.5?p0:p1, z=t<0.5?p1:p2, u=t<0.5?t*2:(t-0.5)*2;
        const px=Math.round(a+(z-a)*u);
        const py=Math.round(b.top+1+(1-Math.abs(u*2-1))*3);
        ctx.globalAlpha=night?0.88:0.76;
        r(px,py,2,1,'#a9e9e9');
        if(Math.abs(u-0.5)>0.35){
          ctx.globalAlpha=night?0.95:0.84;
          r(px,py,1,1,'#f2fbff');
        }
      }else if(form==='dynamo'){
        const x1=left+Math.round(w*.22), x2=left+Math.round(w*.78);
        const t=((sec*0.5+i*0.29)%1+1)%1;
        const px=Math.round(x1+(x2-x1)*t);
        ctx.globalAlpha=night?0.85:0.72;
        r(px,b.top-1,2,1,'#a9e9e9');
        ctx.globalAlpha=night?0.95:0.82;
        r(px,b.top-1,1,1,'#f2fbff');
        const idx=Math.floor(((sec*1.8+i)%4+4)%4);
        ctx.globalAlpha=night?0.68:0.5;
        r(mid-10+idx*5,b.top+6,2,1,'#f2fbff');
      }else if(form==='turbine'){
        const idx=Math.floor(((sec*2.2+i)%4+4)%4);
        ctx.globalAlpha=night?0.72:0.54;
        r(mid-10+idx*5,b.top+6,2,1,'#f2fbff');
      }

      // 4. Subtle interior window glow shifts on open offices at night.
      if(night&&b.open&&b.win){
        const pulse=0.5+0.5*Math.sin(sec*0.85+block.index*1.7+i*2.3);
        const tint=(block.index+i)%3===0?'#a9e9e9':'#f0d093';
        ctx.globalAlpha=0.07+pulse*0.12;
        if(b.win.kind==='round'){
          const rad=Math.max(2,Math.min(Math.floor(b.win.w/2)-1,Math.floor(b.win.h/2))-2);
          oval(b.win.x+Math.floor(b.win.w/2),b.win.y+Math.floor(b.win.h/2),rad,rad,tint);
        }else{
          r(b.win.x+1,b.win.y+1,b.win.w-2,Math.max(3,Math.floor(b.win.h*0.52)),tint);
        }
      }
    }

    // 5. Native-pixel landmark animations.
    if(mark){
      const {x,y}=mark;
      if(block.style==='workshops'){
        const cx=x, cy=y-18, rad=15, ang=sec*0.65;
        ctx.globalAlpha=1;
        oval(cx,cy,rad-2,rad-2,c.metalHi);
        oval(cx,cy,rad-4,rad-4,c.leafDark);
        for(let k=0;k<4;k++){
          const a=ang+k*Math.PI/4, ca=Math.cos(a), sa=Math.sin(a);
          ln(Math.round(cx-ca*(rad-3)),Math.round(cy-sa*(rad-3)),Math.round(cx+ca*(rad-3)),Math.round(cy+sa*(rad-3)),c.metalHi,1);
        }
        r(cx-2,cy-2,4,4,c.woodHi);
      }else if(block.style==='forges'){
        drawSmoke(x-10,y-32,block.index*0.31+0.15,16);
        const glow=0.5+0.5*Math.sin(sec*3.4);
        ctx.globalAlpha=(night?0.36:0.25)+glow*0.28;
        r(x-12,y-12,9,3,'#d9874c');
        ctx.globalAlpha=(night?0.45:0.30)+glow*0.32;
        r(x-10,y-12,5,2,'#f0c674');
        const sp=((sec*0.95)%1+1)%1;
        if(sp<0.65){
          ctx.globalAlpha=(1-sp/0.65)*0.82;
          r(x-8+Math.sin(sec*5.5)*2,y-13-sp*12,1,1,'#f0c674');
        }
      }else if(block.style==='dynamo'){
        const p=0.5+0.5*Math.sin(sec*2.8);
        ctx.globalAlpha=0.25+p*0.45;
        r(x-3,y-26,7,1,'#f2fbff');
        ctx.globalAlpha=0.35+p*0.55;
        r(x-2,y-38,5,1,'#f2fbff');
        const sp=((sec*0.7)%1+1)%1;
        if(sp<0.5){
          ctx.globalAlpha=(1-sp/0.5)*0.75;
          r(x+Math.round(Math.sin(sec*6)),y-39-sp*6,1,1,'#a9e9e9');
        }
      }else if(block.style==='signal'){
        const pulse=0.5+0.5*Math.sin(sec*2.6);
        ctx.globalAlpha=(night?0.55:0.42)+pulse*0.45;
        r(x-1,y-35,2,2,'#a9e9e9');
        if(pulse>0.45){
          ctx.globalAlpha=pulse;
          r(x-1,y-35,1,1,'#f2fbff');
        }
      }
    }
    ctx.restore();
  }

  window.CircuitBlockArt={
    draw(ctx,block,mode,overview=false){ctx.drawImage(layerFor(block,mode,overview,'all'),0,0);},
    drawLife,
    reveal(ctx,block,mode,pose){
      const weight=ctx.globalAlpha;
      if(pose.garden>0){
        ctx.globalAlpha=weight*pose.garden;
        ctx.drawImage(layerFor(block,mode,false,'garden'),0,0);
      }
      ctx.globalAlpha=weight;
      const ordered=block.buildings.map((b,i)=>({b,p:pose.offices[i]})).sort((a,b)=>a.b.foot-b.b.foot);
      for(const {b,p} of ordered)if(p>0){
        const layer=layerFor(block,mode,false,b.id);
        if(p>=1){ctx.drawImage(layer,0,0);continue;}
        const bottom=b.foot+11,top=b.foot-b.h-8;
        ctx.save();ctx.beginPath();
        const y=bottom-Math.ceil((bottom-top)*p);
        ctx.rect(0,y,W,bottom-y);ctx.clip();
        ctx.drawImage(layer,0,Math.round((1-p)*9));
        ctx.restore();
      }
    }
  };
})();
