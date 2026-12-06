// R09 reveal timeline, driven by authoritative office assignments in the live street.
(() => {
  'use strict';
  const duration=1500, tail=820;
  const clamp=(n,lo=0,hi=1)=>Math.max(lo,Math.min(hi,n));
  const ease=t=>t*t*(3-2*t);
  const part=(ms,start,end)=>clamp((ms-start)/(end-start));
  function sample(event,ms){
    const stone=part(ms,160,1030);
    return {
      stone:ease(stone),
      signal:ease(part(ms,0,120))*(1-ease(part(ms,245,500))),
      head:ease(part(ms,145,250))*(1-ease(part(ms,910,1150))),
      garden:ease(part(ms,650,1260)),
      offices:event.fronts.map(start=>ease(part(ms,start,start+330))),
      settle:ease(part(ms,1130,1290))*(1-ease(part(ms,1310,duration))),
    };
  }
  function create() {
    let level = 0, target = 0, ms = 0, after = tail;
    return {
      sync(next, animate) {
        target = next;
        if (!animate || next < level) { level = next; ms = 0; after = tail; }
      },
      state() {
        const animating = target > level;
        return { level, step: animating ? level + 1 : after < tail ? level : 0, ms, after, animating };
      },
      tick(delta) {
        if (target > level) {
          ms += delta;
          if (ms >= duration) { level++; ms = 0; after = 0; }
        } else after = Math.min(tail, after + delta);
      },
    };
  }
  function leadingEdge(event, stone) {
    const { block, port, direction } = event;
    if (direction === 'east') return port.x + Math.round(block.width * stone);
    if (direction === 'west') return port.x - Math.round(block.width * stone);
    if (direction === 'north') return port.y - Math.round(block.height * stone);
    return port.y + Math.round(block.height * stone);
  }
  function roadMask(event, state) {
    if (state.stone <= 0) return [];
    const { direction, block, patch } = event;
    const edge = leadingEdge(event, state.stone);
    return [patch, block.art].map(a => {
      if (direction === 'east') return { ...a, w: Math.min(a.w, edge - a.x) };
      if (direction === 'west') {
        const x = Math.max(a.x, edge);
        return { ...a, x, w: a.x + a.w - x };
      }
      if (direction === 'north') {
        const y = Math.max(a.y, edge);
        return { ...a, y, h: a.y + a.h - y };
      }
      return { ...a, h: Math.min(a.h, edge - a.y) };
    }).filter(a => a.w > 0 && a.h > 0);
  }
  function accent(ctx,event,state,ms,theme,network){
    const {port,block,direction}=event, horizontal=direction==='east'||direction==='west', night=theme==='night';
    const r=(x,y,w,h,color)=>{ctx.fillStyle=color;ctx.fillRect(Math.round(x),Math.round(y),w,h);};
    ctx.save();
    const alpha=ctx.globalAlpha;
    if(state.signal>0){
      const halo=12+Math.round(11*state.signal);
      ctx.globalAlpha=alpha*state.signal*.72;
      r(port.x-13,port.y-9,24,18,'#263f45');
      r(port.x-10,port.y-6,18,12,night?'#f2d794':'#a9e9e9');
      r(port.x-8,port.y-4,14,8,'#31535a');
      r(port.x-5,port.y-2,3,4,'#a9e9e9');r(port.x+1,port.y-2,3,4,'#a9e9e9');
      ctx.globalAlpha=alpha*state.signal*.48;
      for(const sign of [-1,1]){
        r(port.x+sign*halo-2,port.y-4,3,8,night?'#e4c990':'#659c97');
        r(port.x-6,port.y+sign*(halo-6),12,2,night?'#e4c990':'#659c97');
      }
    }
    if(state.head>0&&state.stone>0){
      const hue=night?'#dbc287':'#e6f4df';
      const line=leadingEdge(event,state.stone);
      const min=horizontal?block.oy:block.ox,max=horizontal?block.oy+block.height:block.ox+block.width;
      const mask=roadMask(event,state);
      ctx.globalAlpha=alpha*state.head*.76;
      for(let pos=min;pos<max;pos+=3){
        const x=horizontal?line+(direction==='west'?1:-2):pos,y=horizontal?pos:line+(direction==='north'?1:-2);
        if(!network.layout.canStep(x,y)||!mask.some(a=>network.layout.contains(a,x,y)))continue;
        r(x,y,horizontal?2:3,horizontal?3:2,hue);
        if((pos+Math.round(ms/30))%7===0){
          ctx.globalAlpha=alpha*state.head*.36;
          r(x+(horizontal?(direction==='west'?7:-7):-2),y+(horizontal?-3:(direction==='north'?7:-7)),2,2,hue);
          ctx.globalAlpha=alpha*state.head*.76;
        }
      }
    }
    if(state.settle>0){
      ctx.globalAlpha=alpha*state.settle*.54;
      const hue=night?'#edca85':'#8bd2cc';
      r(port.x-4,port.y-1,8,2,hue);r(port.x-1,port.y-4,2,8,hue);
    }
    ctx.restore();
  }
  window.CircuitGrowth={duration,tail,create,sample,roadMask,accent};
})();
