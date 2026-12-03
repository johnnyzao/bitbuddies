// One deterministic loop for water and wildlife. The office daylight cycle drives lighting separately.
(() => {
  const PERIOD=36000, TAU=Math.PI*2;
  const wrap=(v,m)=>((v%m)+m)%m;
  const unit=x=>Math.min(1,Math.max(0,x));
  const smooth=x=>{const t=unit(x);return t*t*(3-2*t);};
  const inView=(p,v,margin=0)=>!v||p.x>=v.x-margin&&p.x<=v.x+v.w+margin&&p.y>=v.y-margin&&p.y<=v.y+v.h+margin;
  function clock() {
    let ms=0, rate=1, playing=true;
    return {
      tick(delta){if(playing&&Number.isFinite(delta))ms=wrap(ms+Math.max(0,delta)*rate,PERIOD);return ms;},
      seek(seconds){if(Number.isFinite(seconds))ms=Math.min(PERIOD-1,Math.max(0,seconds*1000));return ms;},
      rate(value){if(Number.isFinite(value))rate=Math.min(2,Math.max(.25,value));},
      toggle(){playing=!playing;return playing;},
      replay(){ms=0;playing=true;},
      state(){return {ms,rate,playing};},
    };
  }
  const fishbone = Array.from({length:105},(_,i)=>({
    seed:(i*12347+42427)%11881,lane:((i*71)%103+19)/143, width:13+(i*137)%37,
    speed:1+i%3, bias:Math.sin(i*1.93)*1.61,
  }));
  const flights = [
    {cx:485,cy:755,rx:149,ry:54,phase:.86,turn:1,offset:50},
    {cx:527,cy:770,rx:164,ry:61,phase:1.04,turn:1,offset:130},
    {cx:431,cy:768,rx:175,ry:57,phase:1.26,turn:1,offset:220},
    {cx:1490,cy:1021,rx:435,ry:55,phase:-1.55,turn:1,offset:70},
    {cx:2130,cy:1019,rx:266,ry:69,phase:.64,turn:-1,offset:150},
    {cx:-232,cy:734,rx:228,ry:62,phase:2.05,turn:-1,offset:340},
  ];
  function birdsAt(time) {
    const t=wrap(time,PERIOD)/PERIOD;
    return flights.map((route,i)=>{
      const m=(t*TAU)*route.turn+route.phase;
      const flap=Math.floor(wrap(time+route.offset,720)/120);
      const glide=Math.sin(m*2.7+i*.82)>.1;
      const banking=Math.abs(Math.sin(m))<.32;
      return{
        x:route.cx+Math.cos(m)*route.rx,
        y:route.cy+Math.sin(m)*route.ry+Math.sin(m*3+i)*8+(glide?0:Math.sin(flap*TAU/6)),
        dir:Math.sin(m)*route.turn<=0?1:-1,
        frame:glide?2:flap, banking,
      };
    });
  }
  function ripplesAt(time,left,right) {
    const span=2560, t=wrap(time,PERIOD)/PERIOD;
    const river=window.CircuitLandscape;
    const phases=fishbone.map(f=>wrap(f.seed+t*span*f.speed,span));
    const ripples=[];
    for(let section=Math.floor(left/span);section<=Math.floor(right/span);section++){
      for(const [i,f] of fishbone.entries()){
        const x=section*span+phases[i];
        if(x<left||x>right)continue;
        const p=river.riverAt(x),pct=f.lane+Math.sin(t*TAU*f.speed+f.bias)*.017;
        ripples.push({x,y:p.top+(p.bottom-p.top)*pct,width:f.width,pct,bright:f.seed%4===0});
      }
    }
    return ripples;
  }
  const lampAmount=(night,phase)=>smooth((night-.29-phase*.65)/.35);
  const pixel=(ctx,x,y,w,h,color)=>{ctx.fillStyle=color;ctx.fillRect(Math.round(x),Math.round(y),w,h);};
  let clip, clipLeft, clipRight;
  function waterMask(left,right) {
    left=Math.floor(left/256)*256;right=Math.ceil(right/256)*256;
    if(clip&&left===clipLeft&&right===clipRight)return clip;
    const river=window.CircuitLandscape;
    clipLeft=left;clipRight=right;clip=new Path2D();clip.moveTo(left,river.riverAt(left).top);
    for(let x=left;x<=right;x+=4)clip.lineTo(x,Math.round(river.riverAt(x).top));
    for(let x=right;x>=left;x-=4)clip.lineTo(x,Math.round(river.riverAt(x).bottom));
    clip.closePath();return clip;
  }
  function water(ctx,{time,night,view,overview}) {
    const left=view.x-55,right=view.x+view.w+55;
    const river=window.CircuitLandscape;
    const span=river.river.filter(([x])=>x>left&&x<right).map(([x])=>river.riverAt(x).center);
    span.push(river.riverAt(left).center,river.riverAt(right).center);
    if(view.y>Math.max(...span)+64||view.y+view.h<Math.min(...span)-64)return;
    ctx.save();ctx.clip(waterMask(left,right));
    const bright=night>.54?'#98cdc0':'#e2efe2', muted=night>.54?'#64aea5':'#abd4c7';
    const weight=night>.54?.42:.57;
    for(const f of ripplesAt(time,left,right)) {
      if(!inView(f,view,55)||overview&&!f.bright&&f.width<34)continue;
      ctx.globalAlpha=f.bright?weight:.31;
      const step=overview?7:4;
      for(let j=0;j<f.width;j+=step){
        const x=f.x+j,p=river.riverAt(x),y=p.top+(p.bottom-p.top)*f.pct+Math.sin(j*.14)*1.25;
        const end=(j<=step||j+step>=f.width)?1:overview?3:f.bright?2:1;
        pixel(ctx,x,y,step-1,end,f.bright?bright:muted);
      }
    }
    ctx.restore();
  }
  function lights(ctx,{night,view,overview,fixtures=window.CircuitLandscape.fixtures}) {
    if(night<=0)return;
    ctx.save();
    const color='#f4d28a';
    for(const p of fixtures){
      const amp=lampAmount(night,p.phase);
      if(!amp||!inView(p,view,70))continue;
      if(overview) {
        ctx.globalAlpha=amp*.21;pixel(ctx,p.x-8,p.headY-5,17,13,color);
        ctx.globalAlpha=amp;pixel(ctx,p.x-2,p.headY-1,5,4,'#ffe7a9');
        continue;
      }
      // Discrete rings keep the bloom on the pixel grid, with the brightest point on the lens.
      for(let row=-17;row<=39;row+=3) {
        const scale=Math.max(0,1-((row-12)/32)**2);
        const r=Math.round(32*Math.sqrt(scale));
        if(!r)continue;
        ctx.globalAlpha=amp*.075;pixel(ctx,p.x-r,p.headY+row,2*r+1,3,color);
        ctx.globalAlpha=amp*.082;pixel(ctx,p.x-r*.66,p.headY+row,r*1.32+1,3,color);
        if(row>=0&&row<=20){ctx.globalAlpha=amp*.12;pixel(ctx,p.x-r*.38,p.headY+row,r*.76+1,3,color);}
      }
      ctx.globalAlpha=amp;pixel(ctx,p.x-3,p.headY-1,7,3,'#fff0bb');
      pixel(ctx,p.x-1,p.headY-1,3,2,'#fff9dd');
    }
    ctx.restore();
  }
  const drawWing=(ctx,x,y,steps,base,tip,mirror) => {
    let a=steps[0];
    for(let i=1;i<steps.length;i++){
      const b=steps[i], n=Math.max(Math.abs(a[0]-b[0]),Math.abs(a[1]-b[1]));
      for(let j=0;j<=n;j++) {
        const u=n?j/n:0,dx=(a[0]+(b[0]-a[0])*u)*mirror,dy=a[1]+(b[1]-a[1])*u;
        pixel(ctx,x+dx,y+dy,i===steps.length-1?1:2,i===steps.length-1?1:2,i===steps.length-1?tip:base);
      }
      a=b;
    }
  };
  // Belly anchor at (0,0). Reuse it through six key poses, then mirror consistently.
  const wings=[
    [[0,0],[-3,-3],[-5,-6],[-7,-8]],
    [[0,0],[-3,-2],[-7,-4],[-11,-6]],
    [[0,0],[-4,-2],[-8,-2],[-12,-1]],
    [[0,0],[-4,1],[-8,2],[-12,4]],
    [[0,0],[-4,3],[-6,6],[-9,7]],
    [[0,0],[-3,1],[-7,2],[-10,1]],
  ];
  function birds(ctx,{time,night,view,overview}) {
    ctx.save();
    ctx.globalAlpha=1-night*.47;
    const body=night>.54?'#aabdc7':'#f0f3e8', edge=night>.54?'#263c4b':'#303f49', wing=night>.54?'#829fad':'#c3d4d7';
    for(const b of birdsAt(time)) {
      if(!inView(b,view,25))continue;
      if(overview){
        pixel(ctx,b.x-6,b.y,12,2,edge);pixel(ctx,b.x-4,b.y-1,8,2,body);pixel(ctx,b.x-1,b.y+1,3,1,body);continue;
      }
      const k=b.dir, far=wings[b.frame].map(([x,y])=>[Math.round(x*.62),Math.round(y*.8)-2]);
      drawWing(ctx,b.x+2*k,b.y-1,far,wing,edge,-k);
      drawWing(ctx,b.x,b.y,wings[b.frame],body,edge,k);
      pixel(ctx,b.x-3,b.y,7,3,edge);pixel(ctx,b.x-2,b.y,5,2,body);
      pixel(ctx,b.x+3*k-1,b.y-1,3,2,body);
      pixel(ctx,b.x+5*k,b.y,1,1,'#c89e74');
      if(!b.banking)pixel(ctx,b.x-5*k-1,b.y+1,3,1,wing);
    }
    ctx.restore();
  }
  window.CircuitAmbience={clock,water,lights,birds,birdsAt,ripplesAt,lampAmount,period:PERIOD};
})();
