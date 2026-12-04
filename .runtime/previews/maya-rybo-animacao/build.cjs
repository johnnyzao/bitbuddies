/* Rebuild with build.ps1. Both rigs face right internally; the output retains
   each sheet's original facing. Control points are landmarks in the study crop. */
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const name = process.argv[2];
const maya = name === 'maya';
const source = fs.readFileSync(path.join(__dirname, name + '.rgba'));
const width = 46, height = 53, cellW = 80, cellH = 64;
const rig = maya ? {
  tail:[[12,195],[35,163],[62,131]], rump:[[62,152],[95,119],[111,182]],
  rear:[[64,206],[94,205],[66,226],[109,228]], chest:[[146,170],[180,186],[204,181]],
  fore:[[165,216],[193,212],[171,239],[211,239]],
  far:[[216,202],[242,201],[215,226],[256,224]],
  neck:[[146,118],[171,161],[213,169]],
  skull:[[172,89],[215,69],[268,75],[298,92],[318,109]],
  ear:[[144,120],[146,148],[179,166],[207,150]], nose:[[233,116],[276,109],[291,132],[266,145],[238,143]],
  jaw:[[248,151],[278,150],[291,145]]
} : {
  tail:[[83,64],[56,73],[46,100],[64,117]], rump:[[61,125],[91,126],[99,163]],
  rear:[[55,183],[77,179],[45,218],[88,218]],chest:[[161,163],[193,179],[232,164]],
  fore:[[180,200],[215,202],[177,224],[225,227]],
  far:[[250,191],[277,188],[253,215],[303,217]],
  neck:[[178,120],[201,152],[251,160]],
  skull:[[178,88],[210,67],[253,55],[291,63],[328,87]],
  ear:[[173,98],[170,119],[198,137],[221,125]],
  nose:[[240,107],[296,100],[304,130],[286,138],[263,138]],jaw:[[269,143],[288,145],[307,138]]
};
const points = [];
for(const [part, landmarks] of Object.entries(rig))
  for(const [x,y] of landmarks) points.push({x:x*width/360,y:y*height/270,part});
for(const [x,y] of [[-2,-2],[48,-2],[-2,55],[48,55]]) points.push({x,y,part:'margin'});
const actualCount = points.length;
points.push({x:-500,y:-500},{x:500,y:-500},{x:0,y:500});
function insideCircle(a,b,c,p) {
  const d=2*(a.x*(b.y-c.y)+b.x*(c.y-a.y)+c.x*(a.y-b.y));
  if(Math.abs(d)<1e-8) return false;
  const aa=a.x*a.x+a.y*a.y, bb=b.x*b.x+b.y*b.y, cc=c.x*c.x+c.y*c.y;
  const x=(aa*(b.y-c.y)+bb*(c.y-a.y)+cc*(a.y-b.y))/d;
  const y=(aa*(c.x-b.x)+bb*(a.x-c.x)+cc*(b.x-a.x))/d;
  return (p.x-x)**2+(p.y-y)**2 <= (a.x-x)**2+(a.y-y)**2+1e-7;
}
let triangles=[[actualCount,actualCount+1,actualCount+2]];
for(let i=0;i<actualCount;i++) {
  const edges=new Map();
  triangles=triangles.filter(t=>{
    if(!insideCircle(...t.map(j=>points[j]),points[i])) return true;
    for(let k=0;k<3;k++){
      const a=t[k],b=t[(k+1)%3],key=[Math.min(a,b),Math.max(a,b)].join(',');
      if(edges.has(key)) edges.delete(key); else edges.set(key,[a,b]);
    }
    return false;
  });
  for(const pair of edges.values()) triangles.push([...pair,i]);
}
triangles=triangles.filter(t=>t.every(j=>j<actualCount));
const atlasW=640, atlasH=448;
const atlas=Buffer.alloc(atlasW*atlasH*4);
const actions=['idle','walk','food','roll','bark','sit','sleep'];
const ground=maya?48:45;
const nativePoint=(x,y)=>[Math.floor(x*width/360),Math.floor(y*height/270)];
function transform(p,action,i) {
  const {x,y,part}=p;
  const head=['skull','ear','nose','jaw'].includes(part);
  const limb=['rear','fore','far'].includes(part);
  const hind=part==='rump'||part==='tail';
  const low=Math.min(1,Math.max(0,(y-33)/10));
  const phase=i*Math.PI/4;
  let dx=0,dy=0,angle=0;
  if(action==='walk'){
    const offsets={rear:0,fore:Math.PI,far:0.22};
    if(limb){
      const theta=phase+offsets[part];
      dx=(maya?3.4:4.7)*Math.cos(theta)*low;
      dy=-2.9*Math.max(0,Math.sin(theta))*low;
    } else {
      dy=-.85*Math.abs(Math.sin(phase));
      if(head) dx=.65*Math.sin(phase);
      if(part==='tail') dy+=1.75*Math.sin(phase-.65)*(1-x/15);
      if(part==='ear')dy+=1.15*Math.sin(phase-.85);
    }
  }
  if(action==='idle'){
    const breath=[0,-.8,-1,0][i];
    dy=limb?0:breath*(head?.75:1);
    if(part==='tail') dy+=[0,-1.7,-.5,1.3][i]*(1-x/16);
  }
  if(action==='food'||action==='bark'){
    const food=action==='food';
    const tilt=(food?[0,-.16,.19,.56,.47,.54,.24,0]:[0,.13,-.29,-.23,-.04,-.3,-.17,0])[i];
    const neckX=maya?22:26, neckY=maya?29:27;
    if(head||part==='neck'){
      const a=tilt*(head?1:.34);
      dx+=(x-neckX)*(Math.cos(a)-1)-(y-neckY)*Math.sin(a);
      dy+=(x-neckX)*Math.sin(a)+(y-neckY)*(Math.cos(a)-1);
      if(food){dy+=Math.max(0,tilt)*9;dx+=Math.max(0,tilt)*4}
      if(part==='jaw')dy+=(food?[0,0,1.5,0,1.7,0,1,0]:[0,0,2.7,2,0,2.5,1,0])[i];
      if(part==='ear')dy+=food?.4:([0,0,-1.5,.9,1,-1,.7,0][i]);
    }
    if(part==='tail')dy+=1.9*Math.sin(i*1.6)*(1-x/17);
  }
  if(action==='sit'||action==='sleep'||action==='roll'){
    const recline=(action==='sleep'?[0,.34,.68,1,1,1,1,1]:action==='sit'?[0,.28,.66,1,1,1,1,1]:[0,.5,1,1,1,1,.6,0])[i];
    if(hind){dy+=recline*7;dx+=recline*2}
    if(part==='rear'){dx+=recline*(2+low*4);dy+=recline*(1-low)*4}
    if(part==='tail'){dy+=recline*(maya?-2:1);dx+=recline*(maya?1:-1)}
    if(part==='chest'||part==='neck')dy+=recline*2;
    if(head){dx-=recline*2;dy+=recline*.5}
    if(action==='sit'&&part==='tail')dy+=([0,0,0,0,1,0,-1,0][i])*(1-x/17);
    if(action==='sleep'||action==='roll'){
      if(part==='chest'||part==='neck')dy+=recline*6;
      if(part==='fore'||part==='far'){dx+=recline*(low*5-1);dy+=recline*(1-low)*7}
      if(head){dy+=recline*(action==='sleep'?12:7);dx+=recline*3}
      if(part==='ear')dy+=recline*.7;
      if(action==='sleep'&&i>3&&(head||part==='chest'))dy+=[0,0,0,0,0,-.85,0,.4][i];
    }
    if(action==='roll'){
      angle=[0,-.14,-.82,-1.83,-3.04,-4.32,-5.65,-Math.PI*2][i];
      if(limb){dy-=recline*low*4;dx+=recline*(part==='rear'?2:-2)}
    }
  }
  let xx=x+dx,yy=y+dy;
  if(action==='roll'&&angle){
    const px=23,py=ground-10;
    const rx=xx-px,ry=yy-py;
    xx=px+rx*Math.cos(angle)-ry*Math.sin(angle);
    yy=py+rx*Math.sin(angle)+ry*Math.cos(angle);
  }
  return {x:(maya?xx:46-xx)+17,y:yy+57-ground};
}
function writePixel(frame,x,y,color){
  if(x>=0&&x<80&&y>=0&&y<64)frame.set(color,4*(x+y*80));
}
function straightLine(frame,x,y,length,color){
  for(let k=0;k<length;k++)writePixel(frame,x+k,y,color);
}
function getSkin(action,i){
  const skin=Buffer.from(source);
  const closed=(action==='sleep'&&i>=3)||(action==='idle'&&i===3);
  if(!closed) return skin;
  for(const [ex,ey] of (maya?[[230,118],[282,109]]:[[240,110],[299,103]])){
    const [x,y]=nativePoint(ex,ey);
    const color=skin.subarray(4*(x+(y-2)*width),4*(x+(y-2)*width)+4);
    for(let ty=y-1;ty<=y+1;ty++)for(let tx=x-1;tx<=x+1;tx++)
      skin.set(ty===y+1?[56,39,32,255]:color,4*(tx+ty*width));
  }
  return skin;
}
/* Redrawn supporting poses, in a 46 by 48 local grid. Each shape shares a
   palette with the study. Only the face is transferred from the approved art. */
function poseFrame(action, index, skin, frame) {
  const d = maya ? {
    ink:[44,34,32], back:[53,46,46], shade:[74,59,54], fur:[238,217,194],
    light:[251,238,222], patch:[53,45,46], mid:[180,149,130], paw:[194,144,133]
  } : {
    ink:[84,53,35],back:[241,220,192],shade:[216,179,141],fur:[247,229,206],
    light:[255,244,226],patch:[192,125,63],mid:[190,150,115],paw:[196,139,123]
  };
  const rgba=c=>[...c,255];
  const plot=(x,y,c)=>{
    x=Math.round(x); y=Math.round(y);
    writePixel(frame,(maya?x:45-x)+17,y+11,rgba(c));
  };
  function line(a,b,c) {
    const n=Math.max(Math.abs(a[0]-b[0]),Math.abs(a[1]-b[1]));
    for(let i=0;i<=n;i++){const f=n?i/n:0;plot(a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f,c)}
  }
  function poly(points,c,outline=true) {
    const ys=points.map(v=>v[1]),xs=points.map(v=>v[0]);
    for(let y=Math.min(...ys);y<=Math.max(...ys);y++)
      for(let x=Math.min(...xs);x<=Math.max(...xs);x++){
        let inside=false;
        for(let i=0,j=points.length-1;i<points.length;j=i++){
          const [a,b]=points[i],[e,f]=points[j];
          if((b>y+.5)!==(f>y+.5)&&x+.5<(e-a)*(y+.5-b)/(f-b)+a)inside=!inside;
        }
        if(inside)plot(x,y,c);
      }
    if(outline)for(let i=0;i<points.length;i++)line(points[i],points[(i+1)%points.length],d.ink);
  }
  function face(targetX,targetY,angle,scale=1) {
    const boundary=maya?[[140,117],[156,90],[207,65],[245,59],[290,73],[315,94],[329,108],[329,140],[299,151],[270,157],[247,156],[213,155],[191,169],[159,161],[142,150]]:
       [[167,92],[190,68],[232,53],[279,47],[312,61],[334,70],[351,92],[347,109],[325,119],[309,143],[280,151],[249,148],[218,133],[196,140],[174,130]];
    const native=boundary.map(v=>[v[0]*46/360,v[1]*53/270]);
    const cx=maya?30:33,cy=maya?23:20;
    for(let yy=0;yy<50;yy++)for(let xx=0;xx<47;xx++){
      const tx=(xx-targetX)/scale,ty=(yy-targetY)/scale;
      const sx=cx+tx*Math.cos(angle)+ty*Math.sin(angle),sy=cy-tx*Math.sin(angle)+ty*Math.cos(angle);
      let inside=false;
      for(let i=0,j=native.length-1;i<native.length;j=i++){
        const [a,b]=native[i],[e,f]=native[j];
        if((b>sy)!==(f>sy)&&sx<(e-a)*(sy-b)/(f-b)+a)inside=!inside;
      }
      if(!inside)continue;
      const at=(Math.floor(sx)+Math.floor(sy)*46)*4;
      if(skin[at+3])plot(xx,yy,[skin[at],skin[at+1],skin[at+2]]);
    }
  }
  const paw=(x,y,fur=d.fur)=>{
    poly([[x,y-2],[x+2,y-2],[x+4,y],[x+4,y+1],[x-1,y+1],[x-1,y]],fur);
    plot(x+2,y,d.mid);
  };
  const tail=(x,y,raised)=>{
    if(raised) {
      poly([[x+2,y],[x-1,y-2],[x-5,y-3],[x-6,y-6],[x-6,y-9],[x-4,y-8],[x-2,y-5],[x+3,y-3]],d.back);
      line([x-5,y-7],[x-4,y-6],d.light);
    }else{
      poly([[x+2,y-3],[x-2,y-2],[x-6,y],[x-9,y],[x-8,y+2],[x-4,y+2],[x+3,y]],d.back);
      line([x-8,y+1],[x-6,y+1],d.light);
    }
  };
  if(action==='sit'){
    const bob=index===5?-1:0;
    tail(12,42,!maya);
    poly([[10,42],[10,36],[14,33],[18,30],[20,25+bob],[25,23+bob],[32,25+bob],[32,31],[30,35],[29,43],[25,44],[23,40],[19,44],[13,45]],d.back);
    poly([[25,29],[30,28],[32,30],[30,35],[29,43],[26,43],[26,35]],d.fur,false);
    poly([[12,38],[15,35],[19,36],[22,40],[20,43],[16,45],[11,44]],d.shade,false);
    if(!maya)poly([[13,35],[16,32],[17,30],[20,29],[22,31],[21,35],[17,37],[14,38]],d.patch,false);
    poly([[23,33],[26,34],[26,43],[28,44],[27,45],[22,45],[22,42]],d.fur);
    paw(27,44);paw(17,44,d.fur);face(29,21+bob,-.13);
  } else {
    const back=action==='roll'&&[3,4,5].includes(index);
    const side=action==='roll'&&[2,6].includes(index);
    if(back){
      const rock=index===3?-1:index===5?1:0;
      tail(12,41,!maya);
      // Far paws behind the back, near paws foreshortened over the belly.
      poly([[14,36],[12,32+rock],[12,29+rock],[14,28+rock],[16,30],[17,35]],d.shade);
      poly([[26,35],[25,29-rock],[26,26-rock],[29,26-rock],[29,29],[29,35]],d.fur);
      poly([[9,41],[10,37],[13,34],[19,33],[23,32],[29,33],[32,36],[34,40],[31,44],[24,45],[17,45],[12,44]],d.back);
      poly([[13,39],[16,36],[21,35],[26,35],[29,37],[29,41],[26,43],[17,43],[14,42]],d.fur,false);
      poly([[13,43],[15,39],[14,36],[12,34],[10,34],[9,36],[12,39],[11,42]],d.fur);
      poly([[25,42],[25,37],[23,34],[23,31],[25,30],[28,32],[29,36],[28,40]],d.fur);
      line([24,32],[26,33],d.paw);plot(11,35,d.paw);
      face(33,38+rock,index===4?.98:.64,.84);
    } else {
      const breathing=action==='sleep'&&index===5?-1:0;
      tail(11,41,!maya&&side);
      poly([[7,42],[8,37],[11,33+breathing],[16,32+breathing],[21,33+breathing],[25,33],[29,36],[31,41],[29,44],[23,45],[13,45],[9,44]],d.back);
      poly([[9,42],[11,38],[14,37],[18,38],[20,41],[18,44],[12,44]],d.shade,false);
      if(!maya)poly([[10,36],[13,34+breathing],[18,34+breathing],[21,36],[19,37],[16,37],[14,39],[11,38]],d.patch,false);
      poly([[17,41],[20,40],[25,41],[30,40],[30,43],[24,45],[18,44]],d.fur,false);
      paw(15,44,d.fur);
      poly([[25,40],[29,40],[31,42],[36,42],[38,44],[36,45],[27,45],[24,43]],d.fur);
      line([33,44],[35,44],d.mid);
      if(side){
        face(31,35,index===2?.35:.49,.89);
        paw(22,39);
      } else face(32,34+breathing,.27,.93);
    }
  }
}

function drawFrame(action,i){
  const vertices=points.slice(0,actualCount).map(p=>transform(p,action,i));
  const skin=getSkin(action,i), frame=Buffer.alloc(cellW*cellH*4);
  for(const tri of triangles){
    const [a,b,c]=tri.map(k=>vertices[k]);
    const [s,t,u]=tri.map(k=>points[k]);
    const den=(b.y-c.y)*(a.x-c.x)+(c.x-b.x)*(a.y-c.y);
    if(Math.abs(den)<1e-7)continue;
    for(let y=Math.max(0,Math.floor(Math.min(a.y,b.y,c.y)));y<Math.min(cellH,Math.ceil(Math.max(a.y,b.y,c.y)));y++){
      for(let x=Math.max(0,Math.floor(Math.min(a.x,b.x,c.x)));x<Math.min(cellW,Math.ceil(Math.max(a.x,b.x,c.x)));x++){
        const w=((b.y-c.y)*(x+.5-c.x)+(c.x-b.x)*(y+.5-c.y))/den;
        const v=((c.y-a.y)*(x+.5-c.x)+(a.x-c.x)*(y+.5-c.y))/den;
        if(w<-.00001||v<-.00001||w+v>1.00001)continue;
        const sx=Math.floor(w*s.x+v*t.x+(1-w-v)*u.x);
        const sy=Math.floor(w*s.y+v*t.y+(1-w-v)*u.y);
        if(sx<0||sx>=width||sy<0||sy>=height)continue;
        const at=4*(sx+sy*width);
        if(skin[at+3])writePixel(frame,x,y,skin.subarray(at,at+4));
      }
    }
  }
  if(action==='roll'){
    let bottom=0;
    for(let y=0;y<64;y++)for(let x=0;x<80;x++)if(frame[(x+y*80)*4+3])bottom=y;
    const delta=56-bottom, original=Buffer.from(frame);
    frame.fill(0);
    for(let y=0;y<64;y++)if(y+delta>=0&&y+delta<64)
      original.copy(frame,(y+delta)*320,y*320,(y+1)*320);
  }
  if ((action==='sit' && i>=3) || (action==='sleep' && i>=3) || (action==='roll' && i>=2 && i<=6)) {
    frame.fill(0);
    poseFrame(action,i,skin,frame);
  }
  if(action==='bark' && [2,3,5,6].includes(i)){
    const pos=transform({x:(maya?270:291)*width/360,y:(maya?145:137)*height/270,part:'jaw'},action,i);
    const x=Math.round(pos.x),y=Math.round(pos.y),dir=maya?1:-1;
    for(let k=-2;k<=2;k++)writePixel(frame,x+k*dir,y-(k>0?1:0),[65,35,34,255]);
    for(let k=-1;k<=1;k++)writePixel(frame,x+k*dir,y+1,[117,59,57,255]);
    writePixel(frame,x,y+1,[216,143,131,255]);
  }
  if(action==='food'&&i<4){
    const x=(maya?[66,63,59,57]:[11,14,17,18])[i];
    const y=[31,33,38,44][i]+(maya?0:1);
    straightLine(frame,x,y,3,[91,54,34,255]);
    straightLine(frame,x-1,y-1,4,[189,122,58,255]);
    straightLine(frame,x,y-2,2,[244,187,101,255]);
  }
  return frame;
}
for(const [row,action] of actions.entries()){
  for(let i=0;i<(row===0?4:8);i++){
    const frame=drawFrame(action,i);
    for(let y=0;y<64;y++)frame.copy(atlas,4*(i*80+(row*64+y)*atlasW),y*320,(y+1)*320);
  }
}
function chunk(type,data){
  const label=Buffer.from(type),size=Buffer.alloc(4),crc=Buffer.alloc(4);
  size.writeUInt32BE(data.length);
  let hash=0xffffffff;
  for(const v of Buffer.concat([label,data])){
    hash^=v;
    for(let i=0;i<8;i++)hash=(hash>>>1)^((hash&1)?0xedb88320:0);
  }
  crc.writeUInt32BE((hash^0xffffffff)>>>0);
  return Buffer.concat([size,label,data,crc]);
}
const header=Buffer.alloc(13);
header.writeUInt32BE(atlasW);header.writeUInt32BE(atlasH,4);header[8]=8;header[9]=6;
const raw=Buffer.alloc((atlasW*4+1)*atlasH);
for(let y=0;y<atlasH;y++)atlas.copy(raw,y*(atlasW*4+1)+1,y*atlasW*4,(y+1)*atlasW*4);
fs.writeFileSync(path.join(__dirname,name+'.png'),Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',zlib.deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]));
