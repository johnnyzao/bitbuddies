// One deterministic timeline. Only a settled demonstration event publishes a street.
(() => {
  'use strict';
  const duration=1500, tail=820;
  const clamp=(n,lo=0,hi=1)=>Math.max(lo,Math.min(hi,n));
  const ease=t=>t*t*(3-2*t);
  const part=(ms,start,end)=>clamp((ms-start)/(end-start));
  function sample(event,ms){
    const stone=part(ms,160,1030), spread=part(ms,400,905);
    return {
      stone:ease(stone), spread:ease(spread),
      signal:ease(part(ms,0,120))*(1-ease(part(ms,245,500))),
      head:ease(part(ms,145,250))*(1-ease(part(ms,910,1150))),
      garden:ease(part(ms,650,1260)),
      offices:event.fronts.map(start=>ease(part(ms,start,start+330))),
      settle:ease(part(ms,1130,1290))*(1-ease(part(ms,1310,duration))),
    };
  }
  function create({total,initial=0,onCommit=()=>{},canRewind=()=>true}){
    let level=initial, step=0, ms=0, playing=false, speed=1, after=tail;
    function setLevel(value){
      if(level===value)return;
      level=value;onCommit(level);
    }
    function update(value){
      ms=clamp(value,0,duration);
      if(ms===duration){
        const newArrival=level!==step;
        setLevel(step);playing=false;
        if(newArrival)after=0;
      }
    }
    return {
      state:()=>({level,step,ms,playing,speed,after,animating:step>level,
        canReplay:step>0&&(level<step||canRewind(step))}),
      begin(next){
        if(next!==level+1||next>total||step>level)return false;
        step=next;ms=0;after=tail;playing=true;return true;
      },
      seek(value,play=false){
        if(!step||!Number.isFinite(value))return false;
        if(value<duration&&level===step){
          if(!canRewind(step))return false;
          setLevel(step-1);
        }
        playing=play;after=tail;update(value);return true;
      },
      toggle(){if(!step||level===step)return false;playing=!playing;return true;},
      rate(value){if([.5,1,2].includes(value))speed=value;},
      tick(delta){
        if(step===level&&after<tail)after=Math.min(tail,after+delta);
        if(playing)update(ms+delta*speed);
      },
    };
  }
  // The straight extension advances east. The T extension first reaches the crossbar,
  // then opens its two arms from the centre while the side plots are being revealed.
  function roadMask(event,state){
    if(state.stone<=0)return [];
    if(state.stone>=1)return [event.patch,event.block.art];
    const {block,patch,port}=event;
    if(event.direction==='east'){
      const front=port.x+Math.round(state.stone*(block.ox+block.width-port.x));
      return [patch,block.art].map(a=>({...a,w:Math.min(a.w,front-a.x)})).filter(a=>a.w>0);
    }
    const front=port.y-Math.round(state.stone*(port.y-(block.oy+116)));
    const radius=38+Math.round(state.spread*(block.width/2-38));
    const stem={x:patch.x,y:Math.max(patch.y,front),w:patch.w,h:patch.y+patch.h-Math.max(patch.y,front)};
    const branches={x:port.x-radius,y:Math.max(block.oy,front),w:radius*2,h:block.oy+block.height-Math.max(block.oy,front)};
    return [stem,branches].filter(a=>a.h>0);
  }
  function accent(ctx,event,state,ms,theme,network){
    const {port,block}=event, east=event.direction==='east', night=theme==='night';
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
      const line=east?port.x+Math.round(state.stone*(block.ox+block.width-port.x)):
        port.y-Math.round(state.stone*(port.y-(block.oy+116)));
      const min=east?port.y-32:block.ox,max=east?block.oy+288:block.ox+block.width;
      const mask=roadMask(event,state);
      ctx.globalAlpha=alpha*state.head*.76;
      for(let pos=min;pos<max;pos+=3){
        const x=east?line-2:pos,y=east?pos:line+1;
        if(!network.layout.canStep(x,y)||!mask.some(a=>network.layout.contains(a,x,y)))continue;
        r(x,y,east?2:3,east?3:2,hue);
        if((pos+Math.round(ms/30))%7===0){
          ctx.globalAlpha=alpha*state.head*.36;
          r(x-(east?7:2),y-(east?3:-7),2,2,hue);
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
