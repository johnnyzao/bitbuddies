import assert from 'node:assert/strict';
import test from 'node:test';
globalThis.window={};
await import('./environment-layout.js');
await import('./ambience.js');
const A=window.CircuitAmbience,L=window.CircuitLandscape;

test('ambient time can pause, rewind, replay, and change speed',()=>{
  const c=A.clock();
  assert.equal(c.tick(500),500);
  assert.equal(c.toggle(),false);
  assert.equal(c.tick(1000),500);
  assert.equal(c.seek(2.5),2500);
  assert.equal(c.seek(0.5),500);
  c.rate(.5);c.toggle();
  assert.equal(c.tick(1000),1000);
  c.rate(2);assert.equal(c.tick(900),2800);
  c.replay();assert.deepEqual(c.state(),{ms:0,rate:2,playing:true});
  assert.equal(c.tick((A.period+100)/2),100);
});

test('a seeded flock reproduces positions and poses at a rewind or complete loop',()=>{
  const a=A.birdsAt(1600),b=A.birdsAt(9800);
  assert.notDeepEqual(a,b);
  assert.notEqual(a[0].x,b[0].x);
  assert.ok(new Set(Array.from({length:30},(_,i)=>A.birdsAt(i*1300)[0].frame)).size>3);
  assert.deepEqual(A.birdsAt(1600+A.period),a);
  assert.deepEqual(A.birdsAt(1600),a);
});

test('river trails drift downstream and never leave the banks',()=>{
  const a=A.ripplesAt(1500,2464),b=A.ripplesAt(1800,2464);
  assert.ok(a.filter((p,i)=>b[i].x>p.x).length>95);
  assert.deepEqual(A.ripplesAt(1500+A.period,2464),a);
  for(const p of [...a,...b]){
    const bank=L.riverAt(p.x);
    assert.ok(p.y>bank.top&&p.y<bank.bottom);
  }
});

test('street lights start dark and the phase offset staggers their response',()=>{
  for(const phase of [0,.15,.4,.55]){
    assert.equal(A.lampAmount(0,phase),0);
    assert.equal(A.lampAmount(1,phase),1);
  }
  assert.ok(A.lampAmount(.6,0)>A.lampAmount(.6,.4));
  assert.equal(A.lampAmount(.6,.55),0);
});
