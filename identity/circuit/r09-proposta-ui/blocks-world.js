// Composition only. The existing nucleus is still rendered by its own art modules.
(() => {
  const ground = { day:'#a9bfb1', night:'#2f504b' };
  const cache = new Map(), wide = new Map(), nucleus = new Map(), surface = new Map();
  const model = () => window.CircuitNetwork;
  const pixel = (ctx,x,y,w,h,color) => {ctx.fillStyle=color;ctx.fillRect(Math.round(x),Math.round(y),w,h);};
  function garden(ctx, mode) {
    const {layout:L,base,blocks} = model();
    if (!cache.has(mode)) {
      const sheet=document.createElement('canvas');sheet.width=L.width;sheet.height=L.height;
      const c=sheet.getContext('2d'), night=mode==='night';
      pixel(c,0,0,L.width,L.height,ground[mode]);
      const grass=night?'#355c52':'#9cb6a7', bright=night?'#476f5f':'#b3c9b8', shade=night?'#28443f':'#8fae9c';
      const used=(x,y)=>base.surfaces.some(s=>L.contains(s,x,y))||blocks.some(b=>L.contains(b.art,x,y));
      for(let y=9;y<L.height;y+=36)for(let x=14;x<L.width;x+=41){
        const n=((x*29+y*47)^(x*y))>>>0, xx=x+n%17, yy=y+n%13;
        if(used(xx,yy))continue;
        pixel(c,xx,yy,2+n%3,1,n%3?bright:shade);
        if(n%7===0){
          pixel(c,xx+2,yy+1,19,10,shade);pixel(c,xx+1,yy-3,17,10,grass);pixel(c,xx+3,yy-3,9,2,bright);
          pixel(c,xx+8,yy+6,3,7,shade);
        }
      }
      window.CircuitLandscapeArt.ground(c,mode);
      cache.set(mode,sheet);
    }
    ctx.drawImage(cache.get(mode),0,0);
  }
  function drawNucleus(ctx,mode,signal) {
    const key=mode+':'+signal;
    if(!nucleus.has(key)){
      const {art}=model().base.west, sheet=document.createElement('canvas');
      sheet.width=art.w;sheet.height=art.h;
      window.CircuitMap.draw(sheet.getContext('2d'),mode,0,signal);nucleus.set(key,sheet);
    }
    ctx.drawImage(nucleus.get(key),0,0);
  }
  function roadPatch(ctx,mode,target,event){
    const key=mode+':'+target.level;
    if(!surface.has(key)){
      const sheet=document.createElement('canvas'), a=event.patch,b=event.block.art;
      const x=Math.min(a.x,b.x),y=Math.min(a.y,b.y),w=Math.max(a.x+a.w,b.x+b.w)-x,h=Math.max(a.y+a.h,b.y+b.h)-y;
      sheet.width=w;sheet.height=h;
      const c=sheet.getContext('2d');c.translate(-x,-y);
      garden(c,mode);window.CircuitStreetArt.draw(c,mode,{x,y,w,h},target);
      surface.set(key,{sheet,x,y});
    }
    const {sheet,x,y}=surface.get(key);
    ctx.drawImage(sheet,x,y);
  }
  function drawTown(ctx,mode,signal='01',view=null,state) {
    const net=model(), active=net.at(state?.level??0);
    const event=state?.animating?net.growth[state.step-1]:null;
    const pose=event&&window.CircuitGrowth.sample(event,state.ms);
    garden(ctx,mode);
    window.CircuitStreetArt.draw(ctx,mode,view,active);
    if(event&&pose.stone>0){
      ctx.save();ctx.beginPath();
      for(const a of window.CircuitGrowth.roadMask(event,pose))ctx.rect(a.x,a.y,a.w,a.h);
      ctx.clip();roadPatch(ctx,mode,net.at(state.step),event);ctx.restore();
    }
    window.CircuitExtension.draw(ctx,mode,false);
    drawNucleus(ctx,mode,signal);
    for(const block of active.blocks){
      if(view && (block.ox>view.x+view.w+2||block.ox+block.width<view.x-2||block.oy>view.y+view.h+2||block.oy+block.height<view.y-2)) continue;
      ctx.save();
      ctx.translate(block.ox,block.oy);
      window.CircuitBlockArt.draw(ctx,block,mode);
      ctx.restore();
    }
    if(event){
      ctx.save();ctx.translate(event.block.ox,event.block.oy);
      window.CircuitBlockArt.reveal(ctx,event.block,mode,pose);
      ctx.restore();
    }
    window.CircuitLandscapeArt.overlay(ctx,mode,active.fixtures);
    if(event)window.CircuitGrowth.accent(ctx,event,pose,state.ms,mode,net.at(state.step));
  }
  function whole(mode,level) {
    const key=mode+':'+level;
    if(!wide.has(key)){
      const {layout}=model(), sheet=document.createElement('canvas');
      sheet.width=layout.width;sheet.height=layout.height;
      const c=sheet.getContext('2d');
      c.imageSmoothingEnabled=false;
      drawTown(c,mode,'01',null,{level});
      wide.set(key,sheet);
    }
    return wide.get(key);
  }
  function drawOverview(ctx,mode,state){
    if(state?.animating)drawTown(ctx,mode,'01',null,state);
    else ctx.drawImage(whole(mode,state?.level??0),0,0);
  }
  function mini(ctx,mode,view,player,state){
    const {layout:L}=model(), w=ctx.canvas.width,h=ctx.canvas.height, margin=4;
    const k=Math.min((w-margin*2)/L.width,(h-margin*2)/L.height);
    const x=(w-L.width*k)/2,y=(h-L.height*k)/2;
    pixel(ctx,0,0,w,h,mode==='day'?'#334d56':'#192f3b');
    ctx.imageSmoothingEnabled=false;
    ctx.save();ctx.translate(x,y);ctx.scale(k,k);
    drawOverview(ctx,mode,state);
    ctx.restore();
    if(state?.step && (state.animating||state.after<window.CircuitGrowth.tail)){
      const {block}=model().growth[state.step-1], pulse=state.animating?.74:1-state.after/window.CircuitGrowth.tail;
      ctx.save();ctx.globalAlpha=pulse;ctx.strokeStyle='#d5fff2';ctx.lineWidth=1;
      ctx.strokeRect(Math.round(x+block.ox*k)+.5,Math.round(y+block.oy*k)+.5,Math.round(block.width*k),Math.round(block.height*k));
      ctx.restore();
    }
    ctx.strokeStyle='#e6ffff';ctx.lineWidth=1.5;
    const left=Math.max(0,view.x),top=Math.max(0,view.y);
    ctx.strokeRect(Math.round(x+left*k)+.5,Math.round(y+top*k)+.5,
      Math.max(2,(Math.min(L.width,view.x+view.w)-left)*k),Math.max(2,(Math.min(L.height,view.y+view.h)-top)*k));
    pixel(ctx,x+player.x*k-3,y+player.y*k-3,7,7,'#18303e');
    pixel(ctx,x+player.x*k-1,y+player.y*k-1,3,3,'#a9e9e9');
    return {x,y,k};
  }
  window.CircuitBlockWorld={drawTown,drawOverview,mini};
})();
