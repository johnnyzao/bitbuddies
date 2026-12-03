// Static terrain, stonework and unlit fixtures. The animation layer owns light and motion.
(() => {
  'use strict';
  const land=()=>window.CircuitLandscape;
  const p={
    day:{
      grass:'#a9bfb1',grassHi:'#b2c5b4',glade:'#a4bca7',gladeHi:'#b4c8b3',
      bank:'#91aa91',meadow:'#9eb69b',sage:'#8ca88b',leaf:'#708e76',leafHi:'#94a983',
      leafDark:'#506e60',trunk:'#6a6655',willow:'#789781',flower:'#d4ceaa',berry:'#ad8979',soil:'#8d8a71',
      silt:'#b7ac8e',gravel:'#c3bea3',cliff:'#8d9989',stone:'#929e91',stoneHi:'#bac2ab',
      deep:'#4b8689',water:'#548f92',waterMid:'#619b98',shoal:'#77aaa0',edge:'#8eb7a7',
      glint:'#a4c9ba',reflection:'#477d76',foam:'#c3d6c1',slab:'#becac8',slabHi:'#d1d8ce',
      joint:'#aabbb5',curb:'#92a69f',pale:'#cdcbb8',inlay:'#af9e7d',deck:'#b9bdad',rim:'#8b9890',
      iron:'#42595a',metal:'#647a75',metalHi:'#8b9b8c',wood:'#93795e',woodHi:'#b39a75',glass:'#9aa9a2'
    },
    night:{
      grass:'#2f504b',grassHi:'#3d5d53',glade:'#34564e',gladeHi:'#3a5b52',
      bank:'#3d5a4f',meadow:'#39594e',sage:'#446454',leaf:'#4b6b58',leafHi:'#687e66',
      leafDark:'#28463f',trunk:'#464b41',willow:'#527161',flower:'#89937a',berry:'#795f59',soil:'#4b5148',
      silt:'#616859',gravel:'#77806d',cliff:'#475b55',stone:'#50645c',stoneHi:'#758475',
      deep:'#2a525c',water:'#305964',waterMid:'#39646a',shoal:'#416e6d',edge:'#537e75',
      glint:'#678c83',reflection:'#284d50',foam:'#8dafa0',slab:'#495c66',slabHi:'#657978',
      joint:'#40565c',curb:'#364d50',pale:'#6d746a',inlay:'#8b8067',deck:'#596962',rim:'#455b57',
      iron:'#263b3e',metal:'#40585b',metalHi:'#667b74',wood:'#665748',woodHi:'#8c775c',glass:'#5a696a'
    }
  };
  function ink(ctx){
    function r(x,y,w,h,color){if(w<=0||h<=0)return;ctx.fillStyle=color;ctx.fillRect(Math.round(x),Math.round(y),Math.round(w),Math.round(h));}
    function line(x,y,X,Y,color,n=1){
      const step=Math.max(1,Math.abs(X-x),Math.abs(Y-y));
      for(let i=0;i<=step;i++)r(x+(X-x)*i/step,y+(Y-y)*i/step,n,n,color);
    }
    function oval(cx,cy,rx,ry,color){
      for(let dy=-ry;dy<ry;dy++){
        const w=Math.max(1,Math.round(rx*Math.sqrt(Math.max(0,1-((dy+.5)/ry)**2))));
        r(cx-w,cy+dy,w*2,1,color);
      }
    }
    return {r,line,oval};
  }
  function noise(x,y){
    let n=Math.imul(x+7937,1597334677)^Math.imul(y+71,3812015801);
    n=Math.imul(n^(n>>>16),2246822507);
    return (n^(n>>>13))>>>0;
  }
  const cells=(from,to,size,reach=0)=>[Math.floor((from-reach)/size),Math.ceil((to+reach)/size)];
  function turf(g,c,area){
    const {x,y,w,h}=area;
    const {layout,base}=window.CircuitNetwork.all;
    g.r(x,y,w,h,c.grass);
    const [left,right]=cells(x,x+w,41,28),[top,bottom]=cells(y,y+h,36,26);
    for(let row=top;row<bottom;row++)for(let col=left;col<right;col++){
      const a=14+col*41,b=9+row*36,n=noise(col,row);
      const xx=a+n%17,yy=b+(n>>>8)%13;
      if(base.surfaces.some(s=>layout.contains(s,xx,yy)))continue;
      g.r(xx,yy,2+n%3,1,n%3?c.grassHi:c.bank);
      if(n%7===0){
        g.r(xx+2,yy+1,19,10,c.bank);g.r(xx+1,yy-3,17,10,c.glade);
        g.r(xx+3,yy-3,9,2,c.grassHi);g.r(xx+8,yy+6,3,7,c.bank);
      }
    }
  }
  function reed(g,c,x,y,seed){
    const {r,line}=g;
    for(let i=0;i<5;i++){
      const xx=x-5+i*3, h=5+noise(seed,i)%11, lean=noise(i,seed)%7-3;
      line(xx,y,xx+lean,y-h,c.leafDark,1);
      line(xx+1,y-1,xx+lean+3,y-h+3,c.leaf,1);
      if(i%3===0)r(xx+lean-1,y-h-2,2,4,c.soil);
    }
  }
  function rock(g,c,x,y,width){
    const {r,oval}=g,rad=Math.floor(width/2);
    oval(x+1,y+1,rad+1,2,c.cliff);oval(x,y-1,rad,Math.max(3,Math.floor(rad/2)),c.stone);
    r(x-rad+2,y-3,Math.max(2,rad),2,c.stoneHi);
  }
  function tree(g,c,x,y,kind){
    const {r,oval,line}=g;
    const seed=noise(x,y), taper=seed%7,lift=seed%9,cy=y-28-lift;
    oval(x+5,y,16-taper,4,c.bank);r(x-2,cy,4,y-cy+1,c.trunk);
    line(x,y-9,x-8,cy,c.trunk,2);line(x+1,y-13,x+9,cy-2,c.trunk,2);
    const foliage=kind===1?c.willow:c.leaf;
    if(kind===2){
      for(let j=0;j<20;j++){
        const half=Math.min(11,2+Math.floor(j*.48));
        r(x-half,cy-24+2*j,half*2,2,c.leafDark);
        r(x-half,cy-24+2*j,Math.max(2,half+1),2,j%6<2?c.leafHi:foliage);
      }
    }else{
      oval(x,cy,21-taper,15,c.leafDark);
      for(const [dx,dy,rx,ry] of [[-11,4,11,8],[9,3,13,9],[-1,-5,13,12],[-10,-4,9,8],[10,-5,9,7]]){
        const xx=x+dx,yy=cy+dy;
        oval(xx,yy,rx,ry,c.leafDark);oval(xx-1,yy-3,rx-1,ry-2,foliage);
      }
      for(const [dx,dy,len] of [[-16,-7,7],[-6,-15,6],[-1,-13,5],[6,-8,6],[-11,1,5],[10,-2,4]]){
        r(x+dx,cy+dy,len,2,c.leafHi);r(x+dx-2,cy+dy+2,3,1,c.leafHi);
      }
      if(kind===1)for(let i=0;i<9;i++){
        const xx=x-17+i*4, len=5+noise(seed,i)%10;
        r(xx,cy+3,3,len,c.willow);r(xx+3,cy+5,1,len-1,c.leafDark);
      }
    }
  }
  function gravelGarden(g,c,x,y,seed){
    const {r,oval}=g;
    oval(x,y,38,12,c.meadow);oval(x-15,y,20,7,c.sage);
    for(let j=0;j<8;j++){
      const xx=x-30+(noise(j,seed)%60),yy=y-6+(noise(seed,j)%14);
      if(j%3===0)rock(g,c,xx,yy,7+j);
      else{
        oval(xx,yy,5,4,c.leafDark);oval(xx-1,yy-2,4,3,c.leaf);
        r(xx-2,yy-5,3,2,j%2?c.flower:c.berry);
      }
    }
  }
  function river(g,c,{x:left,w}){
    const {r,oval}=g;
    const right=left+w;
    // Bank depth varies independently on either shore. Water never extends beyond riverAt.
    for(let x=left;x<right;x++){
      const {top,bottom}=land().riverAt(x), a=Math.ceil(top),b=Math.floor(bottom);
      const upland=12+Math.round(4*Math.sin(x/47)+3*Math.sin(x/18));
      const strand=8+Math.round(5*Math.sin(x/78)+2*Math.cos(x/27));
      const shelf=8+Math.round(5*Math.cos(x/87)+2*Math.sin(x/31));
      r(x,a-upland-7,1,upland+7,c.meadow);r(x,a-upland,1,upland,c.bank);
      r(x,a-Math.max(2,strand-3),1,Math.max(2,strand-3),c.silt);
      r(x,a-2,1,2,c.gravel);r(x,a,1,b-a+1,c.water);
      r(x,a,1,shelf+4,c.waterMid);r(x,a,1,Math.max(2,shelf-2),c.shoal);r(x,a,1,2,c.edge);
      const channel=Math.round((a+b)*.5+6*Math.sin(x/143)+4*Math.sin(x/51));
      const swale=Math.max(0,Math.round(10*Math.sin(x/81)+7*Math.cos(x/39)+5));
      if(swale>1)r(x,channel-swale,1,2*swale,c.deep);
      const south=6+Math.round(3*Math.sin(x/68));
      r(x,b-south,1,south+1,c.waterMid);r(x,b-3,1,4,c.shoal);
      r(x,b+1,1,3,c.cliff);r(x,b+4,1,strand+3,c.silt);
      r(x,b+strand+6,1,upland,c.meadow);
    }
    // A few long contours follow the current; small facets sit primarily by the shore.
    const [contourStart,contourEnd]=cells(left,right,22,44);
    for(let i=contourStart;i<contourEnd;i++){
      const x=i*22+noise(i,73)%13;
      const seed=noise(x,73), a=land().riverAt(x), fraction=.13+(seed%67)/100;
      const y=Math.round(a.top+(a.bottom-a.top)*fraction), w=7+(seed>>>9)%25;
      r(x,y,w,1,fraction<.4?c.glint:c.waterMid);
      if(seed%4===0){r(x+3,y+1,Math.max(3,w-7),1,c.waterMid);r(x+w+3,y-2,5,1,c.glint);}
    }
    // Narrow, staggered ribbons describe current inside the wider, quiet channel.
    const [currentStart,currentEnd]=cells(left,right,57,38);
    for(let i=currentStart;i<currentEnd;i++){
      const x=i*57+noise(i,7)%30;
      const a=land().riverAt(x),v=noise(x,9), yy=Math.round(a.top+(.27+(v%40)/100)*(a.bottom-a.top));
      const len=8+v%15, light=v%3?c.waterMid:c.glint;
      r(x,yy,len,1,light);r(x+len,yy+1,7,1,light);
      r(x+8,yy+4,Math.max(3,len-6),1,c.waterMid);r(x-6,yy+2,4,1,c.waterMid);
    }
    const [bankStart,bankEnd]=cells(left,right,28,30);
    for(let i=bankStart;i<bankEnd;i++){
      const x=i*28+noise(i,34)%18;
      const seed=noise(x,34),a=land().riverAt(x),north=seed%3!==0;
      const edge=north?Math.ceil(a.top):Math.floor(a.bottom), sign=north?-1:1;
      if(seed%4===0){
        oval(x,edge-sign*3,9,2,c.reflection);rock(g,c,x,edge-1,13);
        r(x+4,edge+3,9,1,c.foam);rock(g,c,x+11,edge+sign*3,6);
      }else if(seed%3===0)reed(g,c,x,edge+sign*3,seed%991);
      else{r(x,edge+sign*4,4,1,c.cliff);r(x+5,edge+sign*6,2,1,c.gravel);}
    }
  }
  function coastGarden(g,c,{x:left,w}){
    const {r,oval,line}=g, layout=land();
    const outsideWalk=(x,y)=>!layout.walks.some(w=>x>w.x-37&&x<w.x+w.w+37&&y>w.y-9&&y<w.y+w.h+47);
    const outsideBlocks=(x,y)=>!(window.CircuitNetwork?.all.blocks??[]).some(b=>x>b.ox-28&&x<b.ox+b.width+28&&y>b.oy&&y<b.oy+b.height+48);
    const [start,end]=cells(left,left+w,76,52);
    for(let i=start;i<end;i++){
      const x=i*76+noise(i,145)%47;
      const variant=noise(i,158);
      const a=layout.riverAt(x), south=variant%3===1;
      const y=Math.round(south?a.bottom+31+variant%33:a.top-18-variant%26);
      if(outsideWalk(x,y)&&outsideBlocks(x,y)){
        if(variant%4===1)tree(g,c,x,y,variant%3);
        else if(variant%4===3)gravelGarden(g,c,x,y,i);
        else{
          oval(x,y,20,6,c.meadow);
          for(let k=0;k<4;k++)reed(g,c,x-12+k*7,y+(k%2)*2,i+k);
        }
      }
    }
    // Groups of trees leave open lawns between the buildings, garden and floodplain.
    for(const [x,y,n] of [[657,154,2],[778,184,3],[809,279,2],[643,351,1],[786,346,2],[43,621,3],[223,663,2],[567,648,3],[660,723,4],[119,889,3],[414,957,4],[656,1059,3],[2093,112,3],[2181,211,4],[2282,783,3],[2128,884,2]]){
      for(let i=0;i<n;i++){
        const xx=x+i*28,yy=y+(i%2)*11;
        if(outsideWalk(xx,yy)&&outsideBlocks(xx,yy))tree(g,c,xx,yy,(i+x)%3);
      }
    }
    for(const [x,y] of [[720,169],[790,254],[848,339],[332,630],[379,682],[514,686],[586,724],[619,763],[245,650],[721,803],[808,838],[2281,216],[2186,782]]){
      if(outsideWalk(x,y)&&outsideBlocks(x,y))gravelGarden(g,c,x,y,x);
    }
    // The old mooring timbers sit in the shallows below the lookout.
    for(const xx of [521,539,555]){
      const edge=Math.ceil(layout.riverAt(xx).top),yy=edge+7;
      r(xx+1,yy+1,3,5,c.reflection);r(xx-1,yy-11,4,12,c.wood);r(xx-1,yy-11,4,2,c.woodHi);
      r(xx+2,yy-8,1,8,c.trunk);r(xx-4,yy+2,4,1,c.foam);r(xx+3,yy+3,6,1,c.glint);
    }
    for(let xx=472;xx<=550;xx+=13){
      const yy=Math.ceil(layout.riverAt(xx).top)-13;
      if(outsideWalk(xx,yy)){rock(g,c,xx,yy,6+xx%4);if(xx%2===0)reed(g,c,xx+4,yy-2,xx);}
    }
    // A low bench and planted apron flank the overlook, behind the visitor.
    for(const x of [515,544]){r(x,691,2,10,c.iron);line(x+1,696,x+4,700,c.iron);}
    r(511,684,39,3,c.woodHi);r(511,688,39,3,c.wood);r(510,694,41,3,c.woodHi);
  }
  function fringe(g,c,area,aboveWater){
    const {x,y,w,h}=area;
    const net=window.CircuitNetwork.all;
    const overlaps=(r,x,y,side,up,down)=>x+side>r.x&&x-side<r.x+r.w&&y+down>r.y&&y-up<r.y+r.h;
    const reserved=[...net.base.sections.map(s=>s.art),...net.layout.surfaces,
      ...net.layout.doors.map(d=>d.building)];
    const isFringe=(x,y)=>x<4||x>1635||y<0||y>1150;
    const roomFor=(x,y,side,up,down)=>!reserved.some(r=>overlaps(r,x,y,side,up,down));
    const [left,right]=cells(x,x+w,224,193),[top,bottom]=cells(y,y+h,162,150);
    const groves=[];
    for(let row=top;row<bottom;row++)for(let col=left;col<right;col++){
      const n=noise(col,row),cx=col*224+36+n%146,cy=row*162+22+(n>>>10)%118;
      if(!isFringe(cx,cy)||!roomFor(cx,cy,32,28,25))continue;
      const {top:bankTop,bottom:bankBottom}=land().riverAt(cx);
      if(cy>bankTop-46&&cy<bankBottom+43)continue;
      if(!aboveWater){
        const rx=52+(n>>>8)%36,ry=18+(n>>>18)%18;
        const skew=(n%2?1:-1);
        g.oval(cx,cy,rx,ry,c.glade);
        g.oval(cx+skew*29,cy+10,rx-18,ry-9,c.glade);
        g.oval(cx-skew*17,cy-5,rx-28,ry-11,c.gladeHi);
        if(n%4===0)g.oval(cx+skew*51,cy+18,31,9,c.glade);
        continue;
      }
      if(n%5===0){
        if(roomFor(cx,cy,42,18,14))groves.push({x:cx,y:cy,seed:n,kind:'rocks'});
        continue;
      }
      for(let j=0;j<2+(n>>>19)%4;j++){
        const s=noise(n,j),xx=cx+(s%122)-58,yy=cy+(s>>>10)%44-22;
        const {top,bottom}=land().riverAt(xx);
        if(yy>top-21&&yy<bottom+64||!roomFor(xx,yy,25,57,4))continue;
        if(groves.some(p=>Math.abs(p.x-xx)<17&&Math.abs(p.y-yy)<20))continue;
        groves.push({x:xx,y:yy,seed:s,kind:'tree'});
      }
    }
    // The local order is anchored in world coordinates, even when a canopy crosses a tile.
    groves.sort((a,b)=>a.y-b.y||a.x-b.x);
    for(const {x,y,seed,kind} of groves){
      if(kind==='tree')tree(g,c,x,y,seed%3);
      else gravelGarden(g,c,x,y,seed);
    }
  }
  function riverMeadow(g,c){
    // Keep an open middle to frame the town. These clumps sit in the gaps
    // between the existing river and all reserved roads and building footprints.
    for(const [x,y,kind] of [
      [-27,195,1],[-45,210,0],[-58,289,2],[-32,307,2],
      [1748,309,1],[1766,317,0],[2108,224,1],[2139,235,2],
      [2096,703,2],[2122,717,0],[2155,721,1],[2079,755,2],
      [1942,929,2],[1972,944,1],[2004,952,0],[2028,932,1],
    ])tree(g,c,x,y,kind);
    for(const [x,y] of [[-25,280],[1731,330],[1667,636],[2106,809],[2148,834],[1685,984],[1830,984]]) {
      gravelGarden(g,c,x,y,x+y);
    }
    // Small low rushes, clustered only on the floodplain near the water.
    for(const [x,y] of [[1747,995],[1782,997],[1866,991],[1910,983],[2058,984],[2080,978],[2105,991]]){
      g.oval(x,y+1,19,5,c.glade);
      reed(g,c,x-5,y,x);reed(g,c,x+7,y+3,x+y);
    }
  }
  function ground(ctx,mode,area){
    const c=p[mode],g=ink(ctx);
    turf(g,c,area);
    fringe(g,c,area,false);
    river(g,c,area);
    fringe(g,c,area,true);
    coastGarden(g,c,area);
    riverMeadow(g,c);
  }
  const stamps=new Map();
  function stamp(key,w,h,paint){
    if(!stamps.has(key)){
      const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
      paint(ink(canvas.getContext('2d')));stamps.set(key,canvas);
    }
    return stamps.get(key);
  }
  function overlay(ctx,mode,fixtures=land().fixtures){
    const c=p[mode];
    const {r}=ink(ctx);
    for(const x of [492,518,544,571]){
      r(x,752,3,4,c.iron);r(x,752,3,1,c.metalHi);
    }
    r(490,753,86,2,c.woodHi);
    const pole=stamp('post'+mode,17,30,({r,line})=>{
      r(7,25,5,2,c.curb);r(8,7,2,18,c.iron);r(9,8,1,16,c.metal);
      r(6,24,6,2,c.metal);r(7,22,4,2,c.iron);
      r(5,3,7,2,c.iron);r(6,5,5,4,c.glass);r(5,8,7,2,c.iron);
      r(8,5,1,3,c.metal);line(9,2,8,1,c.iron);
    });
    for(const f of fixtures)ctx.drawImage(pole,f.x-8,f.headY-6);
  }
  window.CircuitLandscapeArt={ground,overlay};
})();
