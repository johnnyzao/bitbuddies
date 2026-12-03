// Composition only. The existing nucleus is still rendered by its own art modules.
(() => {
  const terrain = new Map(), terrainViews = new Map(), wide = new Map(), surface = new Map(), miniBg = new Map();
  const tileW = 512, tileH = 384, terrainLimit = 72;
  const miniPalette = {
    day: {
      frame: '#334d56', grass: '#a9bfb1', bank: '#91aa91',
      waterEdge: '#77aaa0', water: '#548f92', waterDeep: '#4b8689',
      curb: '#8fa69d', street: '#becac8',
      buildingShadow: '#42595a', building: '#919d98', roof: '#748d87', roofHi: '#b6b9a9',
    },
    night: {
      frame: '#192f3b', grass: '#2f504b', bank: '#3d5a4f',
      waterEdge: '#416e6d', water: '#305964', waterDeep: '#2a525c',
      curb: '#375353', street: '#495c66',
      buildingShadow: '#1d323a', building: '#53646a', roof: '#526c69', roofHi: '#71817d',
    },
  };
  const model = () => window.CircuitNetwork;
  const pixel = (ctx,x,y,w,h,color) => {ctx.fillStyle=color;ctx.fillRect(Math.round(x),Math.round(y),w,h);};
  function garden(ctx,mode,view) {
    const left=Math.floor(view.x/tileW)*tileW, top=Math.floor(view.y/tileH)*tileH;
    const right=Math.ceil((view.x+view.w)/tileW)*tileW, bottom=Math.ceil((view.y+view.h)/tileH)*tileH;
    const viewKey=[mode,left,top,right,bottom].join(':');
    let panorama=terrainViews.get(viewKey);
    if(panorama)terrainViews.delete(viewKey);
    else{
      // Join at native resolution so fractional camera zoom cannot leave seams between tiles.
      panorama=document.createElement('canvas');
      panorama.width=right-left;panorama.height=bottom-top;
      paintTerrain(panorama.getContext('2d'),mode,left,top,right,bottom);
    }
    terrainViews.set(viewKey,panorama);
    while(terrainViews.size>8)terrainViews.delete(terrainViews.keys().next().value);
    ctx.drawImage(panorama,left,top);
  }
  function paintTerrain(ctx,mode,left,top,right,bottom) {
    for(let y=top;y<bottom;y+=tileH)for(let x=left;x<right;x+=tileW){
      const key=mode+':'+x+':'+y;
      let sheet=terrain.get(key);
      if(sheet)terrain.delete(key);
      else{
        sheet=document.createElement('canvas');sheet.width=tileW;sheet.height=tileH;
        const c=sheet.getContext('2d');c.translate(-x,-y);
        window.CircuitLandscapeArt.ground(c,mode,{x,y,w:tileW,h:tileH});
      }
      terrain.set(key,sheet);
      ctx.drawImage(sheet,x-left,y-top);
    }
    while(terrain.size>terrainLimit)terrain.delete(terrain.keys().next().value);
  }
  function roadPatch(ctx,mode,target,event){
    const key=mode+':'+target.level;
    if(!surface.has(key)){
      const sheet=document.createElement('canvas'), a=event.patch,b=event.block.art;
      const x=Math.min(a.x,b.x),y=Math.min(a.y,b.y),w=Math.max(a.x+a.w,b.x+b.w)-x,h=Math.max(a.y+a.h,b.y+b.h)-y;
      sheet.width=w;sheet.height=h;
      const c=sheet.getContext('2d');c.translate(-x,-y);
      garden(c,mode,{x,y,w,h});window.CircuitStreetArt.draw(c,mode,{x,y,w,h},target);
      surface.set(key,{sheet,x,y});
    }
    const {sheet,x,y}=surface.get(key);
    ctx.drawImage(sheet,x,y);
  }
  function drawTown(ctx,mode,signal,view,state) {
    garden(ctx,mode,view);
    town(ctx,mode,signal,view,state);
  }
  function town(ctx,mode,signal,view,state) {
    const net=model(), active=net.at(state?.level??0);
    const event=state?.animating?net.growth[state.step-1]:null;
    const pose=event&&window.CircuitGrowth.sample(event,state.ms);
    window.CircuitStreetArt.draw(ctx,mode,view,active);
    if(event&&pose.stone>0){
      ctx.save();ctx.beginPath();
      for(const a of window.CircuitGrowth.roadMask(event,pose))ctx.rect(a.x,a.y,a.w,a.h);
      ctx.clip();roadPatch(ctx,mode,net.at(state.step),event);ctx.restore();
    }
    window.CircuitExtension.draw(ctx,mode,false);
    window.CircuitMap.draw(ctx,mode,0,signal);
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
      const {layout}=model().at(level), sheet=document.createElement('canvas');
      const {westBleed}=window.CircuitMap;
      sheet.width=layout.width+westBleed;sheet.height=layout.height;
      const c=sheet.getContext('2d');
      c.imageSmoothingEnabled=false;
      c.translate(westBleed,0);
      town(c,mode,'01',null,{level});
      wide.set(key,sheet);
    }
    return wide.get(key);
  }
  function drawOverview(ctx,mode,state,view){
    garden(ctx,mode,view);
    if(state?.animating)town(ctx,mode,'01',view,state);
    else ctx.drawImage(whole(mode,state?.level??0),-window.CircuitMap.westBleed,0);
  }
  function miniBackground(mode, level, w, h) {
    const key = [mode, level, w, h].join(':');
    const cached = miniBg.get(key);
    if (cached) return cached;
    const network = model().at(level), L = network.layout, margin = 4;
    const k = Math.min((w - margin * 2) / L.width, (h - margin * 2) / L.height);
    const x = (w - L.width * k) / 2, y = (h - L.height * k) / 2;
    const pal = miniPalette[mode] ?? miniPalette.day;
    const sheet = document.createElement('canvas');
    sheet.width = w; sheet.height = h;
    const c = sheet.getContext('2d');
    c.imageSmoothingEnabled = false;
    pixel(c, 0, 0, w, h, pal.frame);
    const mapX = Math.round(x), mapY = Math.round(y);
    const mapW = Math.round(L.width * k), mapH = Math.round(L.height * k);
    c.save();
    c.beginPath(); c.rect(mapX, mapY, mapW, mapH); c.clip();
    pixel(c, mapX, mapY, mapW, mapH, pal.grass);
    if (window.CircuitLandscape?.riverAt) {
      for (let px = 0; px < mapW; px++) {
        const r = window.CircuitLandscape.riverAt(px / k);
        const rx = mapX + px;
        const bankTop = Math.round(y + (r.top - 10) * k), bankBot = Math.round(y + (r.bottom + 10) * k);
        const edgeTop = Math.round(y + r.top * k), edgeBot = Math.round(y + r.bottom * k);
        const waterTop = Math.round(y + (r.top + 8) * k), waterBot = Math.round(y + (r.bottom - 8) * k);
        const deepTop = Math.round(y + (r.top + 22) * k), deepBot = Math.round(y + (r.bottom - 22) * k);
        if (bankBot > bankTop) { c.fillStyle = pal.bank; c.fillRect(rx, bankTop, 1, bankBot - bankTop); }
        if (edgeBot > edgeTop) { c.fillStyle = pal.waterEdge; c.fillRect(rx, edgeTop, 1, edgeBot - edgeTop); }
        if (waterBot > waterTop) { c.fillStyle = pal.water; c.fillRect(rx, waterTop, 1, waterBot - waterTop); }
        if (deepBot > deepTop) { c.fillStyle = pal.waterDeep; c.fillRect(rx, deepTop, 1, deepBot - deepTop); }
      }
    }
    const surfaces = window.CircuitStreetArt?.geometry ? window.CircuitStreetArt.geometry(network) : L.surfaces;
    c.fillStyle = pal.curb;
    for (const s of surfaces) {
      c.fillRect(Math.floor(x + s.x * k) - 1, Math.floor(y + s.y * k) - 1,
        Math.max(2, Math.ceil(s.w * k) + 2), Math.max(2, Math.ceil(s.h * k) + 2));
    }
    c.fillStyle = pal.street;
    for (const s of surfaces) {
      c.fillRect(Math.round(x + s.x * k), Math.round(y + s.y * k),
        Math.max(1, Math.round(s.w * k)), Math.max(1, Math.round(s.h * k)));
    }
    for (const door of L.doors) {
      const b = door.building;
      if (!b) continue;
      const bx = Math.round(x + b.x * k), by = Math.round(y + b.y * k);
      const bw = Math.max(3, Math.round(b.w * k)), bh = Math.max(3, Math.round(b.h * k));
      pixel(c, bx, by + bh, bw, 1, pal.buildingShadow);
      pixel(c, bx, by, bw, bh, pal.building);
      pixel(c, bx, by, bw, Math.max(1, Math.round(bh * .45)), pal.roof);
      pixel(c, bx, by, bw, 1, pal.roofHi);
    }
    c.restore();
    const entry = { sheet, x, y, k };
    miniBg.set(key, entry);
    while (miniBg.size > 16) miniBg.delete(miniBg.keys().next().value);
    return entry;
  }
  function mini(ctx,mode,view,player,state){
    const level = state?.animating ? state.step : state?.level ?? 0;
    const {layout:L} = model().at(level), w = ctx.canvas.width, h = ctx.canvas.height;
    const {sheet, x, y, k} = miniBackground(mode, level, w, h);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(sheet, 0, 0);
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
