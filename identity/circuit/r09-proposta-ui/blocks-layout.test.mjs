import assert from 'node:assert/strict';
import test from 'node:test';

globalThis.window = {};
await import('./layout.js');
await import('./environment-layout.js');
await import('./blocks-layout.js');
await import('./street-art.js');
const { base, layout, blocks, bridge, tile } = window.CircuitNetwork;
const {riverAt,overlook,fixtures}=window.CircuitLandscape;
const offsets = { n:[0,-1,'s'], s:[0,1,'n'], w:[-1,0,'e'], e:[1,0,'w'] };

test('the ten street blocks add 34 distinct addresses, without moving the four existing doors', () => {
  assert.equal(blocks.length,10);
  assert.ok(blocks.every(b=>b.doors.length===3||b.doors.length===4));
  assert.equal(layout.doors.length,38);
  assert.equal(new Set(layout.doors.map(d=>d.id)).size,38);
  assert.equal(new Set(blocks.flatMap(b=>b.buildings.map(l=>l.lot))).size,34);
  assert.deepEqual(layout.doors.slice(0,4),base.doors);
});

test('every external port has a reciprocal neighbour or the original bridge', () => {
  for(const block of blocks){
    for(const port of block.ports){
      if(block.id==='a'&&port==='w'){
        assert.equal(bridge.x+bridge.w,block.ox);
        assert.equal(bridge.y,block.oy+128);
        assert.equal(bridge.h,64);
        continue;
      }
      const [dx,dy,other]=offsets[port], found=blocks.find(b=>b.gx===block.gx+dx&&b.gy===block.gy+dy);
      assert.ok(found?.ports.includes(other),block.id+' '+port);
    }
  }
});

test('stone curbs follow the outer boundary and never close a reciprocal port', () => {
  const { boundaries, geometry } = window.CircuitStreetArt;
  const edges=boundaries(geometry(window.CircuitNetwork),layout.surfaces);
  const hasCurb=(horizontal,at,along)=>edges.some(e=>e.horizontal===horizontal&&e.at===at&&e.begin<=along&&along<e.end);
  for(const block of blocks)for(const port of block.ports) {
    const horizontal=port==='n'||port==='s';
    const at=horizontal?block.oy+(port==='s'?block.height:0):block.ox+(port==='e'?block.width:0);
    const start=horizontal?block.ox+160:block.oy+128;
    for(let i=0;i<64;i++)assert.equal(hasCurb(horizontal,at,start+i),false,block.id+' '+port+' '+i);
  }
  for(let y=bridge.y;y<bridge.y+bridge.h;y++)assert.equal(hasCurb(false,bridge.x,y),false);
  for(const x of [bridge.x-1,bridge.x,bridge.x+bridge.w]) {
    assert.equal(hasCurb(true,bridge.y,x),true,'north curb continues through the joint');
    assert.equal(hasCurb(true,bridge.y+bridge.h,x),true,'south curb continues through the joint');
  }
  assert.equal(hasCurb(true,base.south.floor.y,711),false,'the original lane from the nucleus stays open');
  assert.equal(hasCurb(true,base.south.floor.y+base.south.floor.h,448),false,'the river stair stays open');
});

test('Rui shares the avenue width while the nucleus and overlook use the same stone layer',()=>{
  assert.equal(base.south.floor.y,bridge.y);
  assert.equal(base.south.floor.h,bridge.h);
  const {geometry}=window.CircuitStreetArt;
  const paved=geometry(window.CircuitNetwork);
  const hasStone=(x,y)=>paved.some(a=>layout.contains(a,x,y));
  assert.equal(hasStone(397,236),true,'main forecourt');
  assert.equal(hasStone(397,300),true,'decorative forecourt continues beyond the collision grid');
  assert.equal(hasStone(712,354),true,'original vertical connection');
  assert.equal(hasStone(overlook.x,overlook.y),true,'overlook');
  assert.equal(hasStone(870,451),false,'no old top paving shoulder');
  assert.equal(hasStone(870,524),false,'no old bottom paving shoulder');
  assert.equal(hasStone(712,524),false,'vertical passage cannot protrude past Rui’s curb');
  const rui=base.south.doors[0];
  assert.equal(hasStone(rui.x,rui.y),true,'doorstep is still paved');
  assert.equal(layout.canStep(rui.x,rui.y),true,'doorstep is still walkable');
  assert.equal(hasStone(610,550),false,'garden stays open underneath Rui’s street');
});

test('all 38 doors are connected on the layout reference grid', () => {
  const toTile = (x,y)=>[Math.floor(x/tile),Math.floor(y/tile)];
  const key = (x,y)=>x+','+y;
  const first=toTile(layout.start.x,layout.start.y), queue=[first], seen=new Set([key(...first)]);
  for(const [x,y] of queue)for(const [dx,dy] of Object.values(offsets)){
    const nx=x+dx,ny=y+dy,id=key(nx,ny);
    if(!seen.has(id)&&layout.canStep((nx+.5)*tile,(ny+.5)*tile)){
      queue.push([nx,ny]);seen.add(id);
    }
  }
  for(const door of layout.doors)assert.ok(seen.has(key(...toTile(door.x,door.y))),door.id);
  assert.ok(seen.has(key(...toTile(overlook.x,overlook.y))),'river overlook connects to the old street');
  assert.equal(layout.canStep(882,580),false,'garden is separate from the walking grid');
});

test('the water stays outside the walkable grid and lamp posts stand off the paths',()=>{
  for(let x=tile/2;x<layout.width;x+=tile){
    const r=riverAt(x);
    for(let y=tile/2;y<layout.height;y+=tile){
      if(y>r.top+3&&y<r.bottom-3)assert.equal(layout.canStep(x,y),false,'water at '+x+','+y);
    }
  }
  for(const light of fixtures)assert.equal(layout.canStep(light.x,light.y),false,'lamp at '+light.x+','+light.y);
});

test('building feet coincide with a real route but facade interiors are not walkable', () => {
  for (const block of blocks) for (const b of block.buildings) {
    assert.ok(layout.canStep(block.ox+b.x,block.oy+b.y),b.id);
    assert.equal(layout.canStep(block.ox+b.x,block.oy+b.foot-12),false,b.id);
    const left=b.x-b.w/2,right=b.x+b.w/2,top=b.foot-b.h,bottom=b.foot;
    for (const path of block.paths) {
      assert.ok(left>=path.x+path.w||right<=path.x||top>=path.y+path.h||bottom<=path.y,
        'facade intersects a footpath: '+b.id);
    }
  }
});
