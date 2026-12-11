import type { CharacterFrameRequest } from '../api';
import type { PixelBuf } from '../core/pixbuf';
import type { Action } from './office-human-motion';
import { BACK, FRONT, SIDE } from './human-workwear';

export const SALAZAR_PARTS = {
  skin: '#7b8890', top: '#505f6c', topAccent: '#a9e9e9', bottom: '#546470', shoes: '#34424e',
  bottomStyle: 'pants', accessory: 'none',
} as const;

const ink='#1c232d', visorDark='#252b36', body='#35404c', side='#45515d', rim='#65717d';
const glass='#201821', glassLight='#392734', red='#ff6c5e', faded='#d04b48', visorIce='#a9e9e9';
const letters=['1001.101.10.10','1101.101.10.10','1011.101.10.10','1001.111.11.11'];

/** The approved R03 visor on the office character grid. */
export function paintSalazarHead(b: PixelBuf, req: CharacterFrameRequest, a: Action) {
  const x = 5 + a.lean + a.headX, y = 3 + a.torsoY + a.nod;
  const near = a.view === 'side', back = a.view === 'up';
  const glowing = (req.pose === 'raise_hand' || req.pose === 'talk' || req.pose === 'cheer') && a.frame % 2 === 1;
  const muted = req.pose === 'stand' && req.expression === 'blink';
  const l = near ? x-1 : x-2;
  const w = near ? 14 : 16;
  b.stamp(near ? ['.hhhhhhhhhhhh.','hbbbbbbbbbbbbd','hbbbbbbbbbbbbd'] : ['.hhhhhhhhhhhhhh.','hbbbbbbbbbbbbbbd','hbbbbbbbbbbbbbbd'], l, y+1, {h:rim,b:body,d:visorDark});
  b.rect(l,y+4,w,7,body);
  b.rect(l+1,y+11,w-2,2,visorDark);
  b.rect(l+2,y+13,w-4,1,ink);
  b.vline(l,y+4,y+10,side);
  b.vline(l+w-1,y+5,y+10,visorDark);

  if(back){
    b.rect(l+2,y+4,12,6,side);
    for(let i=3;i<13;i+=2)b.vline(l+i,y+5,y+8,visorDark);
    b.set(l+12,y+11,glowing?visorIce:rim);
  }else if(near){
    b.rect(l+1,y+4,5,6,glass);
    b.vline(l+2,y+5,y+8,muted?faded:red);
    b.set(l+4,y+6,faded);
    b.rect(l+8,y+5,4,4,visorDark);
    b.hline(l+8,l+10,y+5,rim);
    b.hline(l+8,l+10,y+7,side);
  }else{
    b.rect(l+1,y+4,14,7,glass);
    b.hline(l+2,l+13,y+4,glassLight);
    letters.forEach((row,dy)=>[...row].forEach((value,ix)=>{if(value==='1')b.set(l+1+ix,y+5+dy,muted?faded:red);}));
    b.hline(l+3,l+12,y+10,glassLight);
    b.set(l+12,y+11,glowing?visorIce:faded);
  }

  // Fit the bent antenna to the normal head hook without changing the foot anchor.
  const ax = l + (near ? 9 : 8);
  const bend = Math.max(y-2,1);
  b.line(ax,y+1,ax,bend+2,side);
  b.line(ax,bend+2,ax-2,bend+1,rim);
  b.hline(ax-2,ax,bend,rim);
  b.set(ax+1,bend+1,side);
  b.set(ax+2,bend+2,glowing?visorIce:rim);
  if(glowing&&bend>1)b.set(ax+3,bend-1,visorIce);
}

const dark='#25303a', mid='#4b5964', cool='#566978', light='#85939b', ice='#a9e9e9', socket='#2f3944';
const fill={l:cool,h:light,t:mid,d:dark,s:dark,S:socket,a:mid,A:cool,c:socket};


/** Use the original torso mask, then paint metal planes and ports on its opaque cells. */
export function paintSalazarTrunk(b:PixelBuf, req:CharacterFrameRequest, a:Action) {
  const side=a.view==='side', back=a.view==='up', x=(side?9:7)+a.lean, y=17+a.torsoY;
  const cut=(side?SIDE:back?BACK:FRONT)[req.appearance.topStyle];
  b.stamp(cut,x,y,fill);
  const dot=(u:number,v:number,c:string)=>{if(cut[v]?.[u]&&cut[v][u]!=='.')b.set(x+u,y+v,c);};
  const row=(v:number, a:number,z:number,c:string)=>{for(let u=a;u<=z;u++)dot(u,v,c);};
  const signal=req.pose==='raise_hand'||req.pose==='talk';
  if(side){
    row(1,1,4,light);row(2,1,2,cool);row(3,0,1,dark);dot(1,3,signal?ice:cool);
    row(4,2,4,mid);row(5,1,5,socket);dot(2,5,light);row(6,1,3,cool);
  }else if(back){
    row(1,1,8,cool);row(2,2,7,dark);row(5,2,7,light);
    for(let i=3;i<=6;i++){dot(i,3,i%2?socket:cool);dot(i,4,i%2?socket:cool);}
    row(6,2,7,socket);dot(7,4,signal?ice:light);
  }else{
    row(1,1,8,light);row(2,2,7,cool);row(3,2,7,dark);row(4,2,7,dark);
    dot(3,3,ice);dot(4,3,signal?ice:'#79aab0');dot(3,4,'#598089');dot(4,4,'#7197a0');
    dot(6,3,light);dot(6,4,socket);row(5,1,8,cool);row(6,2,7,socket);dot(4,6,mid);dot(5,6,mid);
  }
}

type Arm = { shoulderX:number; shoulderY:number; elbowX:number; elbowY:number; handX:number; handY:number; far:boolean };
export function paintSalazarArm(b:PixelBuf,a:Arm) {
  // The factory still places and shapes these limbs. Only repaint their existing cells.
  const set=(x:number,y:number,color:string)=>{if(b.alpha(x,y)===255)b.set(x,y,color);};
  set(a.shoulderX,a.shoulderY,a.far?cool:light);
  set(a.shoulderX,a.shoulderY+1,mid);
  set(a.elbowX,a.elbowY,dark);
  set(a.elbowX-1,a.elbowY,cool);
  set(a.handX,a.handY,light);
  set(a.handX+1,a.handY,dark);
  set(a.handX,a.handY+1,socket);
  set(a.handX+1,a.handY+1,light);
}

type Leg = { kneeX:number; kneeY:number; toe:number; footY:number; far:boolean };
export function paintSalazarLeg(b:PixelBuf,a:Leg){
  const set=(x:number,y:number,color:string)=>{if(b.alpha(x,y)===255)b.set(x,y,color);};
  set(a.kneeX,a.kneeY-2,a.far?cool:light);
  set(a.kneeX,a.kneeY-1,dark);
  set(a.kneeX,a.kneeY,cool);
  set(a.toe+1,a.footY-1,light);
  set(a.toe+2,a.footY-1,a.far?mid:cool);
  set(a.toe+2,a.footY,socket);
}
