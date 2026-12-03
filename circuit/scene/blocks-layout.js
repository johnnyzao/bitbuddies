// In this study, one lot is one address. Building appearance is independent of the ports.
(() => {
  const W = 384, H = 320, X = 896, Y = 8, TILE = 16;
  const rect = (x, y, w, h) => ({x, y, w, h});
  const shapes = {
    n: rect(160,0,64,160), s: rect(160,160,64,160),
    w: rect(0,128,192,64), e: rect(192,128,192,64),
  };
  const join = rect(160,128,64,64);
  const rear = [rect(160,184,64,108),rect(40,256,304,48)];
  const four = [[72,128],[304,128],[76,256],[304,256]];
  const line = [[72,128],[192,128],[312,128]];
  const specs = [
    { id:'a', title:'Via dos Arcos', type:'Rua', style:'arches', gx:0,gy:1,p:'we', lots:line, owners:['Nina','Teo','Eva'] },
    { id:'b', title:'Cruzamento da Central', type:'Cruzamento', style:'central', gx:1,gy:1,p:'nwes', lots:four, extra:rear, owners:['Leonor','Alex','Milo','Iva'] },
    { id:'c', title:'Pátio das Oficinas', type:'Pátio', style:'workshops', gx:0,gy:0,p:'e', lots:line, extra:[rect(34,128,160,64),rect(34,176,112,40)], owners:['Rita','Luan','Bia'] },
    { id:'d', title:'Entroncamento do Depósito', type:'Entroncamento', style:'depot', gx:1,gy:0,p:'wes', lots:four, extra:rear, owners:['Isa','Mateus','Lina','Tó'] },
    { id:'e', title:'Curva do Estaleiro', type:'Curva', style:'dock', gx:2,gy:0,p:'ws', lots:[[68,128],[177,128],[301,256]], extra:[rect(192,256,152,48)], owners:['Olívia','Eli','Nuno'] },
    { id:'f', title:'Cruzamento dos Ramais', type:'Cruzamento', style:'rails', gx:2,gy:1,p:'nwes', lots:[[70,128],[309,128],[70,240],[309,240]], extra:[rect(34,240,320,48)], owners:['Lara','Íris','Caio','Vic'] },
    { id:'g', title:'Pátio das Bobinas', type:'Pátio', style:'coils', gx:3,gy:1,p:'w', lots:line, extra:[rect(192,128,162,64),rect(249,183,105,43)], owners:['Mara','Zé','Ada'] },
    { id:'h', title:'Curva da Estufa', type:'Curva', style:'greenhouse', gx:2,gy:2,p:'nw', lots:[[72,128],[306,128],[72,248]], extra:[rect(192,128,160,64),rect(160,188,64,108),rect(38,248,172,48)], owners:['Dinis','Yara','Leo'] },
    { id:'i', title:'Entroncamento do Cais', type:'Entroncamento', style:'platform', gx:1,gy:2,p:'nwe', lots:four, extra:rear, owners:['Ana','Raul','Mar','Nico'] },
    { id:'j', title:'Pátio do Sinal', type:'Pátio', style:'signal', gx:0,gy:2,p:'e', lots:[[72,128],[298,128],[83,248]], extra:[rect(35,128,182,64),rect(160,188,57,108),rect(40,248,168,48)], owners:['Vera','Zoe','Lino'] },
    { id:'k', title:'Rua das Forjas', type:'Rua', style:'workshops', gx:4,gy:1,p:'w', lots:[[70,128],[304,128],[232,248]],
      extra:[rect(160,128,189,64),rect(116,187,52,101),rect(164,248,112,40)], reserved:[rect(154,0,76,128)], owners:['Cora','Tomé','Mina'] },
    { id:'l', title:'Entroncamento do Dínamo', type:'Entroncamento', style:'platform', gx:4,gy:0,p:'s', lots:four,
      extra:[rect(32,128,320,64),rect(35,256,130,48),rect(219,256,132,48)], owners:['Simão','Flora','Gil','Nara'] },
  ];
  const rel = (a, x, y) => rect(a.x+x,a.y+y,a.w,a.h);
  const base = window.CircuitLayout;
  const landscape=window.CircuitLandscape;
  const blocks = specs.map((spec, index) => {
    const ox = X + spec.gx * W, oy = Y + spec.gy * H;
    const ports = [...spec.p];
    const paths = [join, ...ports.map(p => shapes[p]), ...(spec.extra ?? [])];
    const buildings = spec.lots.map(([x, foot], i) => {
      const owner = spec.owners[i];
      const open = i === 0 || (index*3+i)%5 !== 0;
      return {
        id:spec.id+(i+1), lot:spec.id.toUpperCase()+'-'+(i+1), owner, open,
        x, y:foot+8, foot, w:84 + ((index+i*2)%4)*5,
        h:Math.min(60+((index*3+i)%4)*8,foot>192 ? foot-194 : Infinity), look:(index+i*3)%10,
      };
    });
    const doors = buildings.map(b => ({
      id:b.id, title:'Oficina de '+b.owner, pin:b.owner+' · '+(b.open?'Aberto':'Fechado'), label:b.lot,
      x:ox+b.x, y:oy+b.y, kind:b.open?'open':'closed', section:spec.id, owner:b.owner,
      front:rect(ox+b.x-21,oy+b.foot-43,42,45), foot:oy+b.foot,
      roof:{x:ox+b.x,y:oy+b.foot-b.h},
      building:rect(ox+b.x-b.w/2,oy+b.foot-b.h,b.w,b.h),
    }));
    return {...spec, index, width:W, height:H, ox, oy, art:rect(ox,oy,W,H), paths, ports, buildings, doors};
  });
  const bridge = landscape.junction;
  const initialBlocks = 4;
  // Keep the 38 live addresses in ledger order. The R09 study's K/L blocks are not live lots.
  const liveBlocks = blocks.slice(0, 10);
  const directions = ['east', 'east', 'east', 'south', 'south', 'west'];
  const growth = liveBlocks.slice(initialBlocks).map((block, i) => {
    const direction = directions[i], { ox, oy } = block;
    const east = direction === 'east', west = direction === 'west', horizontal = east || west;
    const port = horizontal ? { x: east ? ox : ox + W, y: oy + 160 } : { x: ox + 192, y: oy };
    const patch = horizontal ? rect(port.x - 6, port.y - 38, 12, 76) : rect(port.x - 38, port.y - 6, 76, 12);
    const progress = (x, y) => east ? (x - port.x) / W : west ? (port.x - x) / W : (y - port.y) / H;
    const fronts = block.buildings.map(b => 510 + Math.round(535 * progress(ox + b.x, oy + b.y)));
    return { block, direction, port, patch, fronts };
  });
  const contains = base.contains;
  const attached = (x,y) => contains(bridge,x,y);
  const models=Array.from({ length: growth.length + 1 }, (_, level)=>{
    const active=liveBlocks.slice(0,initialBlocks+level);
    const segments = active.flatMap(b => b.paths.map(path=>rel(path,b.ox,b.oy)));
    const doors=[...base.doors,...active.flatMap(b=>b.doors)];
    const surfaces=[...base.surfaces,bridge,...segments,...landscape.walks];
    const blockAt=(x,y)=>active.find(b=>contains(b.art,x,y));
    const zone=({x,y})=>blockAt(x,y)??(landscape.walks.some(span=>contains(span,x,y))&&y>=576 ? landscape.bank :
      attached(x,y)?base.passage:base.zone({x,y}));
    const layout={...base,doors,sections:[...base.sections,...active],
      places:[...base.places,landscape.overlook,...active.flatMap(b=>b.doors)],
      width:Math.max(base.width,...active.map(b=>b.ox+b.width))+32,
      height:1168,surfaces,zone,
      canStep:(x,y)=>surfaces.some(span=>contains(span,x,y))};
    return {layout,base,blocks:active,bridge,blockAt,level,fixtures:[...landscape.fixtures,...landscape.blockFixtures(active)],tile:TILE};
  });
  const levels = new Map(growth.flatMap(({ block }, index) => block.doors.map(({ id }) => [id, index + 1])));
  // Every frame carries the persistent address ledger, not just currently connected players.
  const levelFor = addresses => Math.max(0, ...Array.from(addresses, id => levels.get(id) ?? 0));
  window.CircuitNetwork = {...models[0], all:models.at(-1), growth, levelFor, at:level=>models[level]};
})();
