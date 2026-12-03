import assert from 'node:assert/strict';
import test from 'node:test';

globalThis.window={};
for(const name of ['layout','environment-layout','blocks-layout','street-art','growth'])await import('./'+name+'.js');
const net=window.CircuitNetwork, motion=window.CircuitGrowth;
const {contains}=net.layout;

test('one growth clock exposes a signal, advancing stone, then individually timed facades',()=>{
  for(const event of net.growth){
    const poses=[0,125,430,810,1240,1500].map(t=>motion.sample(event,t));
    assert.equal(poses[0].stone,0);
    assert.ok(poses[1].signal>.9);
    assert.ok(poses[2].stone>0&&poses[2].stone<1);
    assert.ok(poses[2].offices.every(p=>p===0));
    assert.ok(poses[3].offices.some(p=>p>0)&&poses[3].offices.some(p=>p===0));
    assert.ok(poses.at(-1).offices.every(p=>p===1));
  }
});

test('road grows east from the attachment or north and outward through the junction',()=>{
  const [street,junction]=net.growth;
  const covers=(e,t,x,y)=>motion.roadMask(e,motion.sample(e,t)).some(a=>contains(a,x,y));
  assert.equal(covers(street,120,street.port.x,street.port.y),false);
  assert.equal(covers(street,475,street.port.x+20,street.port.y),true);
  assert.equal(covers(street,475,street.block.ox+270,street.port.y),false);
  assert.equal(covers(junction,475,junction.port.x,junction.port.y-20),true);
  assert.equal(covers(junction,475,junction.block.ox+72,junction.block.oy+156),false);
  assert.equal(covers(junction,1050,junction.block.ox+72,junction.block.oy+156),true);
});

test('building publishes once at 1.5 s, and pause, rate, seek and replay are deterministic',()=>{
  const changes=[], growth=motion.create({total:2,onCommit:level=>changes.push(level)});
  assert.equal(growth.begin(2),false);
  assert.equal(growth.begin(1),true);
  growth.tick(500);growth.toggle();growth.tick(500);
  assert.equal(growth.state().ms,500);
  assert.equal(growth.state().level,0);
  growth.seek(1100);growth.rate(2);growth.toggle();
  growth.tick(199);assert.equal(growth.state().level,0);
  growth.tick(1);growth.tick(100);assert.deepEqual(changes,[1]);
  assert.equal(growth.seek(400),true);assert.deepEqual(changes,[1,0]);
  assert.equal(growth.state().animating,true);
  assert.equal(growth.seek(motion.duration),true);
  assert.equal(growth.begin(2),true);growth.seek(motion.duration);
  assert.deepEqual(changes,[1,0,1,2]);
});

test('a live avatar or route can veto rewinding a published troço',()=>{
  const growth=motion.create({total:2,canRewind:()=>false});
  growth.begin(1);growth.tick(motion.duration);
  assert.equal(growth.state().canReplay,false);
  assert.equal(growth.seek(0,true),false);
  assert.equal(growth.state().ms,motion.duration);
  assert.equal(growth.state().level,1);
});

test('all seven new facades can render in each theme while building and when complete',async()=>{
  const drawing=()=>({globalAlpha:1, beginPath(){},clip(){},drawImage(){},fillRect(){},rect(){},restore(){},save(){}});
  globalThis.document={createElement:()=>({getContext:drawing})};
  await import('./blocks-art.js');
  for(const event of net.growth)for(const mode of ['day','night']){
    const ctx=drawing();
    window.CircuitBlockArt.reveal(ctx,event.block,mode,motion.sample(event,1010));
    window.CircuitBlockArt.reveal(ctx,event.block,mode,motion.sample(event,1500));
    window.CircuitBlockArt.draw(ctx,event.block,mode);
  }
});

test('expansion only adds connected tiles, with 38 then 41 then 45 reachable doors',()=>{
  const center=(x,y)=>[(x+.5)*net.tile,(y+.5)*net.tile];
  for(let level=0;level<=2;level++){
    const {layout,blocks,fixtures}=net.at(level);
    const start=[Math.floor(layout.start.x/net.tile),Math.floor(layout.start.y/net.tile)], key=(x,y)=>x+','+y;
    const seen=new Set([key(...start)]), queue=[start];
    for(const [x,y] of queue)for(const [dx,dy] of [[-1,0],[1,0],[0,-1],[0,1]]){
      const nx=x+dx,ny=y+dy,id=key(nx,ny);
      if(seen.has(id)||!layout.canStep(...center(nx,ny)))continue;
      seen.add(id);queue.push([nx,ny]);
    }
    assert.equal(layout.doors.length,[38,41,45][level]);
    assert.equal(blocks.length,10+level);
    for(const d of layout.doors)assert.ok(seen.has(key(Math.floor(d.x/net.tile),Math.floor(d.y/net.tile))),d.id);
    for(const f of fixtures)assert.equal(layout.canStep(f.x,f.y),false,'lamp outside the walkable grid');
    for(let i=level;i<2;i++)for(const d of net.growth[i].block.doors)assert.equal(layout.canStep(d.x,d.y),false);
    if(level)for(const a of net.at(level-1).layout.surfaces)assert.ok(layout.surfaces.some(s=>
      s.x===a.x&&s.y===a.y&&s.w===a.w&&s.h===a.h));
  }
});
