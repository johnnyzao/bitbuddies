// One foundry-stone surface across the nucleus, riverside path and modular blocks.
(() => {
  'use strict';
  const palettes = {
    day: {
      field:'#becac8', cool:'#b9c7c5', clear:'#c3cfca', sand:'#c4cdc2',
      joint:'#a5b7b3', soft:'#b1c0b9', bevel:'#cfd8ce', chip:'#9caeaa',
      skirt:'#8fa69d', shadow:'#7a968c', curb:'#b2c2b9', curbTop:'#d4dacf',
      iron:'#536e70', metal:'#789190', rivet:'#a9bbb0', weed:'#829b83', soil:'#9ca18a'
    },
    night: {
      field:'#495c66', cool:'#455962', clear:'#4e636b', sand:'#536568',
      joint:'#394e55', soft:'#43585f', bevel:'#5d7277', chip:'#3b5055',
      skirt:'#375353', shadow:'#294842', curb:'#4e6766', curbTop:'#687e79',
      iron:'#273f48', metal:'#46616a', rivet:'#768e8b', weed:'#506c58', soil:'#535b50'
    },
  };
  const cache = new Map();
  const contains = (surfaces, x, y) => surfaces.some(a=>x>=a.x&&x<a.x+a.w&&y>=a.y&&y<a.y+a.h);
  const axes = (surfaces,k,s) => [...new Set(surfaces.flatMap(a=>[a[k],a[k]+a[s]]))].sort((a,b)=>a-b);
  function boundaries(surfaces, connected=[]) {
    const spans=[...surfaces,...connected],xs=axes(spans,'x','w'),ys=axes(spans,'y','h'),edges=[];
    function scan(across,along,horizontal) {
      for(const at of across) {
        let run;
        for(let i=0;i<along.length-1;i++){
          const begin=along[i],end=along[i+1],sample=(begin+end)/2;
          const solid = offset => horizontal?contains(surfaces,sample,at+offset):contains(surfaces,at+offset,sample);
          const before=solid(-1),after=solid(0),out=before===after?0:before?1:-1;
          if(!out){run=null;continue;}
          const next=at+(out===1?0:-1);
          if(horizontal?contains(connected,sample,next):contains(connected,next,sample)){run=null;continue;}
          if(run?.out===out)run.end=end;
          else{run={horizontal,at,begin,end,out};edges.push(run);}
        }
      }
    }
    scan(ys,xs,true);scan(xs,ys,false);
    return edges;
  }
  function geometry({base,bridge,blocks,links=[]}, landscape=window.CircuitLandscape) {
    return [...base.west.forecourt,...base.passage.legs,base.south.floor,...base.south.doors.map(d=>d.walk),
      ...landscape.walks,bridge,...links,...blocks.flatMap(b=>b.paths.map(a=>({...a,x:a.x+b.ox,y:a.y+b.oy})))];
  }
  function hash(x,y){
    let n=Math.imul(x+131,1597334677)^Math.imul(y+71,3812015801);
    n=Math.imul(n^(n>>>16),73244475);
    return (n^(n>>>16))>>>0;
  }
  function compose(ctx,mode,network) {
    const c=palettes[mode], surfaces=geometry(network), edges=boundaries(surfaces,network.layout.surfaces);
    const bounds={
      left:Math.min(...surfaces.map(a=>a.x)),right:Math.max(...surfaces.map(a=>a.x+a.w)),
      top:Math.min(...surfaces.map(a=>a.y)),bottom:Math.max(...surfaces.map(a=>a.y+a.h)),
    };
    const r=(x,y,w,h,color)=>{if(w>0&&h>0){ctx.fillStyle=color;ctx.fillRect(x,y,w,h);}};
    const strip=(e,offset,size,start=e.begin,stop=e.end,color=c.curb)=>{
      const location=e.out===1?e.at+offset:e.at-offset-size;
      if(e.horizontal)r(start,location,stop-start,size,color);
      else r(location,start,size,stop-start,color);
    };
    for(const e of edges) {
      strip(e,3,e.horizontal&&e.out===1?2:1,undefined,undefined,c.shadow);
      strip(e,2,1,undefined,undefined,c.skirt);
      strip(e,0,2);
    }
    ctx.save();ctx.beginPath();
    for(const a of surfaces)ctx.rect(a.x,a.y,a.w,a.h);
    ctx.clip();r(bounds.left,bounds.top,bounds.right-bounds.left,bounds.bottom-bounds.top,c.field);
    const tones=[c.field,c.field,c.field,c.field,c.cool,c.clear,c.sand];
    const heights=[12,15,16,19,15,18,14,16,18];
    for(let y=8,row=0;y<bounds.bottom;row++){
      const h=heights[row%heights.length];
      if(y+h>=bounds.top) {
        for(let x=bounds.left-52+(row*23%53),col=0;x<bounds.right;col++){
          const seed=hash(col,row),w=33+seed%23;
          r(x+1,y+1,w-1,h-1,tones[(seed>>>8)%tones.length]);
          r(x,y,w,1,seed%8===0?c.joint:c.soft);
          r(x,y+1,1,h-1,seed%6===0?c.joint:c.soft);
          if(seed%4!==0)r(x+1,y+1,w-(3+(seed>>>11)%11),1,c.bevel);
          if(seed%5===0){
            const dx=7+(seed>>>16)%(w-14),q=y+3+(seed>>>21)%(h-5);
            r(x+dx,q,3+seed%4,1,c.soft);r(x+dx+2,q+1,2,1,c.bevel);
          }
          if(seed%17===0){
            r(x+3,y+h-3,6,1,c.soft);r(x+8,y+h-4,2,1,c.chip);
            r(x+9,y+h-5,3,1,c.soft);
          }
          x+=w;
        }
      }
      y+=h;
    }
    for(const e of edges) {
      strip(e,-3,3);
      strip(e,-3,1,undefined,undefined,c.curbTop);
      for(let pos=e.begin+5;pos<e.end-2;pos+=18){
        strip(e,-3,3,pos,pos+1,c.skirt);
        const n=hash(pos,e.at);
        if(n%7===0)strip(e,-4,1,pos+2,Math.min(e.end,pos+8),c.chip);
      }
    }
    // Grates and a few old repair stones mark each side without intruding on entrances.
    for(const e of edges) {
      if(!e.horizontal||e.end-e.begin<72)continue;
      const step=e.out===1?108:143;
      for(let x=e.begin+20+hash(e.begin,e.at)%24;x<e.end-27;x+=step) {
        const y=e.at-(e.out===1?11:-6);
        if(!contains(surfaces,x+13,y+4))continue;
        if(network.layout.doors.some(d=>Math.abs(d.x-x-8)<32&&Math.abs((d.foot??d.y)-y)<14))continue;
        r(x-1,y-1,17,7,c.chip);r(x,y,15,5,c.iron);r(x,y,15,1,c.metal);
        for(let i=2;i<14;i+=3)r(x+i,y+2,1,2,c.rivet);
      }
    }
    // The old two-bit plate sits flush. Slabs and curb remain continuous through the joint.
    const {x:jx,y:jy,w:jw,h:jh}=network.bridge,mx=jx+(jw>>1),my=jy+(jh>>1);
    r(mx-18,my-6,36,13,c.chip);r(mx-17,my-5,34,11,c.curb);
    r(mx-16,my-5,32,1,c.curbTop);r(mx-16,my+5,32,1,c.skirt);
    for(const x of [mx-14,mx+13])for(const y of [my-3,my+3])r(x,y,1,1,c.iron);
    const digits=['01110 11000','11011 01000','10001 01000','11011 01000','01110 11100'];
    digits.forEach((row,y)=>[...row].forEach((on,x)=>{if(on==='1')r(mx-11+2*x,my-4+2*y,2,1,c.iron);}));
    ctx.restore();
    // Small clumps in exposed joints make the curb look laid into the garden.
    for(const e of edges) {
      if(!e.horizontal||e.out!==1)continue;
      for(let x=e.begin+11;x<e.end-10;x+=21){
        const n=hash(x,e.at);if(n%5!==0||contains(surfaces,x,e.at+4))continue;
        r(x-2,e.at+3,7,2,c.soil);r(x,e.at+1,1,4,c.weed);
        r(x-2,e.at+2,1,2,c.weed);r(x+2,e.at+1,1,3,c.weed);
      }
    }
  }
  function draw(ctx,mode,view,network=window.CircuitNetwork) {
    const key=mode+':'+network.level;
    if(!cache.has(key)){
      const tile=document.createElement('canvas');
      tile.width=network.layout.width;tile.height=network.layout.height;
      compose(tile.getContext('2d'),mode,network);cache.set(key,tile);
    }
    const layer=cache.get(key);
    if(!view){ctx.drawImage(layer,0,0);return;}
    const x=Math.max(0,Math.floor(view.x)-1),y=Math.max(0,Math.floor(view.y)-1);
    const w=Math.min(layer.width,Math.ceil(view.x+view.w)+1)-x,h=Math.min(layer.height,Math.ceil(view.y+view.h)+1)-y;
    if(w>0&&h>0)ctx.drawImage(layer,x,y,w,h,x,y,w,h);
  }
  window.CircuitStreetArt={draw,boundaries,geometry};
})();
