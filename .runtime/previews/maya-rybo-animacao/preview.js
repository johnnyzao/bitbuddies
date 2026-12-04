(() => {
  const actions = [['idle','Repouso'],['walk','Caminhar'],['food','Receber comida'],['roll','Rebolar'],['bark','Ladrar'],['sit','Sentar'],['sleep','Dormir']];
  const labels = Object.fromEntries(actions);
  const rows = Object.fromEntries(actions.map(([key], i) => [key, i]));
  const state = { action:'idle', time:0, playing:true, speed:1, background:'day', previous:0 };
  const byId = id => document.getElementById(id);
  const source = name => { const i = new Image(); i.src=name; return i; };
  const pets = ['maya','rybo'].map(id => ({ id, atlas:source(`${id}.png`), reference:source(`${id}-source.png`), scene:byId(id), detail:byId(`${id}-detail`) }));
  const durations = () => window.petTimelines[state.action];
  const total = () => durations().reduce((sum, n) => sum+n, 0);
  function currentFrame(){ let t=state.time; const d=durations(); for(let i=0;i<d.length;i++){if(t<d[i])return i;t-=d[i]}return d.length-1; }
  function goFrame(offset){const d=durations(), next=(currentFrame()+offset+d.length)%d.length;state.time=d.slice(0,next).reduce((a,b)=>a+b,0);state.playing=false;sync();render();}
  function sync(){byId('play').textContent=state.playing?'Pausar':'Reproduzir';byId('seek').value=Math.floor(state.time/total()*1000);byId('phase').textContent=`${currentFrame()+1} / ${durations().length}`;}
  for(const [key,label] of actions){const button=document.createElement('button');button.textContent=label;button.setAttribute('aria-pressed',String(key===state.action));button.onclick=()=>{state.action=key;state.time=0;for(const b of byId('actions').children)b.setAttribute('aria-pressed',String(b===button));sync();render()};byId('actions').append(button)}
  byId('play').onclick=()=>{state.playing=!state.playing;sync()};byId('previous').onclick=()=>goFrame(-1);byId('next').onclick=()=>goFrame(1);byId('replay').onclick=()=>{state.time=0;state.playing=true;sync();render()};byId('speed').onchange=e=>state.speed=Number(e.target.value);byId('background').onchange=e=>{state.background=e.target.value;render()};byId('seek').oninput=e=>{state.time=Number(e.target.value)/1000*(total()-1);state.playing=false;sync();render()};
  function scene(ctx){const night=state.background==='night';ctx.fillStyle=night?'#293843':'#cfdee5';ctx.fillRect(0,0,320,160);ctx.fillStyle=night?'#25333d':'#e7e1d3';ctx.fillRect(0,53,320,107);ctx.fillStyle=night?'#39464d':'#c5b8a5';ctx.fillRect(0,118,320,42);ctx.strokeStyle=night?'#4a555b':'#d7caba';for(let i=-1;i<12;i++){ctx.beginPath();ctx.moveTo(i*34,118);ctx.lineTo(i*34-16,160);ctx.stroke()}ctx.fillStyle=night?'#566570':'#c1d1d1';ctx.fillRect(157,12,1,132)}
  function drawPerson(ctx, frame){ctx.fillStyle='#283843';ctx.fillRect(280,76,15,6);ctx.fillRect(278,81,18,14);ctx.fillStyle='#c9885d';ctx.fillRect(281,82,12,11);ctx.fillStyle='#576e83';ctx.fillRect(279,95,16,19);ctx.fillStyle='#293843';ctx.fillRect(280,114,6,12);ctx.fillRect(289,114,6,12);ctx.fillStyle='#576e83';ctx.fillRect(273,98,8,5);if(frame>=1&&frame<=5){ctx.fillRect(265,99,10,5);ctx.fillStyle='#c9885d';ctx.fillRect(261,99,5,4)}else{ctx.fillRect(275,103,5,9);ctx.fillStyle='#c9885d';ctx.fillRect(275,111,5,4)}}
  function render(){const frame=currentFrame();for(const pet of pets){const ctx=pet.scene.getContext('2d');ctx.imageSmoothingEnabled=false;scene(ctx);if(pet.reference.complete&&pet.reference.naturalWidth)ctx.drawImage(pet.reference,(pet.id==='maya'?2:4)*434,100,434,500,35,45,95,109);if(state.action==='food'){ctx.save();if(pet.id==='rybo'){ctx.translate(472,0);ctx.scale(-1,1)}drawPerson(ctx,frame);ctx.restore()}if(pet.atlas.complete&&pet.atlas.naturalWidth)ctx.drawImage(pet.atlas,frame*80,rows[state.action]*64,80,64,196,63,80,64);const d=pet.detail.getContext('2d');d.imageSmoothingEnabled=false;d.fillStyle=state.background==='night'?'#25333d':'#e7e1d3';d.fillRect(0,0,320,256);if(pet.atlas.complete&&pet.atlas.naturalWidth)d.drawImage(pet.atlas,frame*80,rows[state.action]*64,80,64,0,0,320,256)}sync()}
  for(const pet of pets){pet.atlas.onload=render;pet.reference.onload=render}
  function tick(now){if(state.previous&&state.playing)state.time=(state.time+(now-state.previous)*state.speed)%total();state.previous=now;render();requestAnimationFrame(tick)}
  document.title=`${labels.idle} · Maya e Rybo`;sync();requestAnimationFrame(tick);
})();
