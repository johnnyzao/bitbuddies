// The approved Effort preview renderers, ported without changing their motion or artwork.
export type EffortFrame = { x: number; y: number; time: number; strength: number; pulse: number; lean: number; light: boolean };
type Context = CanvasRenderingContext2D;
type Point = [number, number];
type Stops = [number, string][];
type Ink = string | CanvasGradient | null;
type Lane = { a: number; b: number; tilt: number; cy: number };
type Packet = [number, number, number, number];

const ice = "#A9E9E9", white = "#F2FBFF", teal = "#57929C";
const slate = "#687EAA", ink = "#151C1F", steel = "#4B6071";
const tau = Math.PI * 2;
const { sin, cos } = Math;
const clamp = (value: number) => Math.max(0, Math.min(1, value));
const smooth = (value: number) => clamp(value) ** 2 * (3 - 2 * clamp(value));

function local(draw: (ctx: Context, time: number, pulse: number, lean: number, light: boolean) => void) {
  return (ctx: Context, { x, y, time, strength, pulse = 0, lean = 0, light }: EffortFrame) => {
    const opacity = clamp(strength);
    if (!opacity) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.globalAlpha *= opacity;
    const size = 0.62 + 0.38 * opacity;
    ctx.scale(size, size);
    ctx.lineJoin = "round";
    draw(ctx, time, clamp(pulse), Math.max(-40, Math.min(40, lean)), light);
    ctx.restore();
  };
}

function path(ctx: Context, points: Point[], fill?: Ink, stroke?: Ink, width = 1) {
  ctx.beginPath();
  ctx.moveTo(...points[0]);
  for (let i = 1; i < points.length; i++) ctx.lineTo(...points[i]);
  if (fill) {
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke();
  }
}

function disc(ctx: Context, x: number, y: number, radius: number, fill: Exclude<Ink, null>) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, tau);
  ctx.fillStyle = fill;
  ctx.fill();
}

function bloom(ctx: Context, x: number, y: number, rx: number, ry: number, stops: Stops) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(rx, ry);
  const color = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  for (const [offset, value] of stops) color.addColorStop(offset, value);
  ctx.fillStyle = color;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();
}

function tongue(ctx: Context, x: number, y: number, height: number, width: number, bend: number, curl: number, stops: Stops) {
  const tip = x + bend, top = y - height;
  const shoulder = x + bend * .58 + curl, waist = x + bend * .23 - curl * .24;
  ctx.beginPath();
  ctx.moveTo(x - width * .63, y);
  ctx.bezierCurveTo(waist - width * 1.52, y - height * .28, waist - width * .76, top + height * .52, shoulder - width * .57, top + height * .37);
  ctx.bezierCurveTo(shoulder - width * .38, top + height * .23, tip + curl * .16, top + height * .17, tip, top);
  ctx.bezierCurveTo(tip + width * .21, top + height * .15, shoulder + width * .76, top + height * .20, shoulder + width * .44, top + height * .39);
  ctx.bezierCurveTo(shoulder + width * .06, top + height * .60, waist + width * 1.19, y - height * .28, x + width * .53, y);
  ctx.quadraticCurveTo(x - width * .06, y + width * .43, x - width * .63, y);
  ctx.closePath();
  const color = ctx.createLinearGradient(tip, top, x, y);
  for (const [offset, value] of stops) color.addColorStop(offset, value);
  ctx.fillStyle = color;
  ctx.fill();
}

const outerFlame: Stops = [[0,"#687eaa08"],[.21,"#687eaa80"],[.56,"#57929cb5"],[.82,"#85b9c693"],[1,"#57929c00"]];
const innerFlame: Stops = [[0,"#a9e9e905"],[.23,"#8ac4ce69"],[.57,"#a9e9e9a1"],[.81,"#d1f6fcab"],[1,"#a9e9e90a"]];
const filament: Stops = [[0,"#a9e9e900"],[.38,"#a9e9e966"],[.70,"#f2fbff94"],[1,"#a9e9e91c"]];
const heart: Stops = [[0,"#a9e9e94d"],[.28,"#f2fbfff0"],[.60,white],[.82,white],[1,"#a9e9e933"]];
const air: Stops = [[0,"#57929c77"],[.35,"#687eaa4a"],[.72,"#687eaa24"],[1,"#687eaa00"]];
const vapor: Stops = [[0,"#a9e9e96b"],[.44,"#57929c39"],[1,"#57929c00"]];
const baseGlow: Stops = [[0,"#e0f9ffb8"],[.46,"#78b3bf63"],[1,"#57929c00"]];

const flame = local((ctx, time, pulse, lean, light) => {
  const gust = sin(time * 7.4) * .68 + sin(time * 4.3 + .8) * .32;
  bloom(ctx, lean * .24, -13, 43, 41, air);
  bloom(ctx, lean * .36 + gust * 2, -22, 30, 37, vapor);
  bloom(ctx, lean * .10, -3, 21 + pulse * 4, 20, baseGlow);
  for (let i = 0; i < 17; i++) {
    const outer = i < 8, fine = i > 13;
    const lane = outer ? i / 7 * 2 - 1 : (i - 8) / 8 * 2 - 1;
    const phase = i * 2.26 + time * (8.2 + i % 5 * .97);
    const eddy = sin(time * 6.9 + i * .63);
    const wobble = .88 + .13 * sin(phase) + .11 * sin(phase * .79 + 1);
    const height = (23 + (1 - Math.abs(lane)) * (outer ? 35 : 23) + pulse * 8) * wobble;
    const x = lane * (outer ? 12 : 8) + eddy * 1.9;
    const y = 4 + sin(phase * .74) * 1.8 - i % 3 * 1.8 - Math.abs(lane) * 2.5;
    const bend = lean * (.42 + i % 6 * .10) + lane * (outer ? 10 : 6) + sin(phase * .67) * 5 + gust * 2;
    const curl = eddy * 5 + sin(phase + .86) * (outer ? 6 : 4);
    const width = (fine ? 2.1 : outer ? 7.1 : 4.65) * (1 + eddy * .15);
    ctx.globalCompositeOperation = outer || light ? "source-over" : "screen";
    tongue(ctx, x, y, height, width, bend, curl, outer ? outerFlame : fine ? filament : innerFlame);
  }
  ctx.globalCompositeOperation = "source-over";
  const quiver = sin(time * 13.8) + sin(time * 9.6 + 1);
  tongue(ctx, 0, 6, 28 + quiver * 2 + pulse * 3, 6.7, lean * .18 + 1 + quiver, -2.25 + .8 * quiver, heart);

  // Independent lifetimes and launch angles keep the ember trail continuous even when scrubbing time.
  for (let i = 0; i < 33; i++) {
    const seed = i * 2.39996, life = .45 + .40 * (.5 + .5 * sin(seed * 1.73));
    const u = (time / life + i * .618034) % 1;
    const drift = sin(seed * 1.41), hot = .5 + .5 * sin(seed * 3.12 + 1);
    const spread = 8 * sin(seed) + drift * (7 + hot * 8) * u + 2.6 * sin(seed + time * 8 - u * 4) * u;
    const x = spread + lean * u * (.42 + hot * .48);
    const travel = 34 + hot * 18 + pulse * 6;
    const y = -6 - 8 * hot - travel * u * (.89 + .11 * u);
    const alpha = sin(Math.PI * u) * (.42 + hot * .55);
    const size = (.68 + hot * .83) * (1 - .42 * u);
    ctx.save();
    ctx.globalAlpha *= alpha;
    if (hot > .67) {
      ctx.lineCap = "round";
      path(ctx, [[x - (lean * .05 + drift * 1.2), y + 3 + 2 * hot], [x, y]], null, light ? teal : "#a9e9e978", size);
    }
    disc(ctx, x, y, size, light ? teal : hot > .67 ? white : ice);
    if (light && hot > .67) disc(ctx, x, y, size * .5, white);
    ctx.restore();
  }
});

function facetShade(ctx: Context, from: Point, to: Point, stops: Stops) {
  const shade = ctx.createLinearGradient(...from, ...to);
  for (const [stop, color] of stops) shade.addColorStop(stop, color);
  return shade;
}

function between(a: Point, b: Point, t: number): Point {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

function star(ctx: Context, x: number, y: number, radius: number, axis: number, color: string) {
  path(ctx, [[x,y-radius],[x+axis,y-axis],[x+radius*.70,y],[x+axis,y+axis],
    [x,y+radius],[x-axis,y+axis],[x-radius*.70,y],[x-axis,y-axis]],color);
}

const crystal = local((ctx, time, pulse, lean, light) => {
  const edge = light ? steel : "#354957";
  function prism(rootX: number, rootY: number, tipX: number, tipY: number, width: number, phase: number, back: boolean) {
    const sway = sin(time * 1.65 + phase);
    const root: Point = [rootX, rootY], tip: Point = [tipX + lean * .18 + sway * .8,tipY - pulse * 3 - sway * 1.3];
    const length = Math.hypot(tip[0] - rootX, tip[1] - rootY);
    const nx = (rootY - tip[1]) / length, ny = (tip[0] - rootX) / length;
    function facePoint(t: number, across: number): Point {
      const [x,y] = between(root,tip,t);
      return [x + nx * width * across,y + ny * width * across];
    }
    const left = facePoint(.30,-1), right = facePoint(.24,.91), ridge = facePoint(.35,.15);
    const leftCap = facePoint(.71,-.54), rightCap = facePoint(.69,.61);
    path(ctx,[root,left,leftCap,tip,rightCap,right],facetShade(ctx,tip,root,
      [[0,ice],[.38,back ? teal : slate],[.78,steel],[1,ink]]),edge,1);
    path(ctx,[tip,rightCap,right,ridge],facetShade(ctx,tip,root,
      [[0,white],[.23,ice],[.54,back ? teal : "#89c7cf"],[.78,slate],[1,steel]]));
    path(ctx,[tip,leftCap,ridge],back ? "#698c9b" : "#83adbc");
    path(ctx,[leftCap,left,ridge],back ? steel : "#647c9e");
    path(ctx,[left,root,ridge],back ? "#3d5868" : "#587d8c");
    path(ctx,[root,ridge,right],back ? slate : teal);
    path(ctx,[leftCap,tip,rightCap],null,back ? "#9dc1c6" : ice,.9);
    path(ctx,[root,ridge,tip],null,back ? "#afd3dc" : white,.85);
    path(ctx,[left,ridge,right],null,"#b8e4e6a8",.65);
    const scan = (time * .45 + phase * .19) % 1;
    const t = smooth(scan), fade = sin(Math.PI * scan) ** 2;
    ctx.save();
    ctx.globalAlpha *= fade * (back ? .46 : .88);
    const start = between(ridge,tip,t), end = between(right,tip,t);
    path(ctx,[start,end,between(right,tip,clamp(t+.14)),between(ridge,tip,clamp(t+.06))],white);
    ctx.restore();
    return tip;
  }
  // Back faces are shorter and blue in shadow. The front prism catches the same moving light.
  prism(-2,3,-15,-36,4.7,.3,true);
  prism(2,2,12,-32,4.8,1.9,true);
  prism(-6,4,-25,-16,4.4,2.7,true);
  prism(6,4,26,-18,4.3,.8,true);
  prism(-5,4,-21,-31,6.1,1.3,false);
  prism(5,5,21,-26,5.8,2.5,false);
  const tip = prism(0,6,-2,-46,8.6,1.7,false);
  for (let i = 0; i < 10; i++) {
    const side = i % 2 ? 1 : -1, seed = i * 2.39996;
    const u = (time * (.48 + .12 * cos(seed)) + i * .618034) % 1;
    const x = side * (6 + i % 3 * 3 + u * (11 + i % 4 * 3)) + lean * u * .22;
    const y = -14 - i % 4 * 3 - (28 + 9 * sin(seed)) * u + 2.6 * sin(tau * u + seed);
    const r = 1.1 + (i % 3) * .66;
    ctx.save();
    ctx.globalAlpha *= sin(Math.PI * u) ** .68;
    ctx.translate(x,y);
    ctx.rotate(side * (.22 + .92 * u + .25 * sin(seed + time * 1.7)));
    path(ctx,[[0,-r*1.65],[r,.12*r],[0,r*1.38],[-r,0]],slate,light ? steel : teal,.64);
    path(ctx,[[0,-r*1.65],[r,.12*r],[0,r*1.38]],ice);
    ctx.restore();
  }
  ctx.save();
  ctx.globalAlpha *= .12 + .88 * (.5 + .5 * cos(time * 2.8)) ** 6;
  star(ctx,tip[0],tip[1]+1.5,5.6,.65,light ? teal : ice);
  star(ctx,tip[0],tip[1]+1.5,3.8,.46,white);
  ctx.restore();
});

const plasma = local((ctx, time, pulse, lean, light) => {
  const beat = (time * .89) % 1;
  const wave = clamp(1 - Math.abs(beat - .28) / .20);
  const charge = Math.max(wave * wave,pulse);
  const drift = lean * .29;
  const tremor = sin(time * 10.1) * .85 + sin(time * 6.7) * .75;
  const main: Point[] = [[0,0],[-4,-11],[4,-19],[-2,-21],[10+drift*.44,-33],[5+drift*.62,-35],[15+drift+2*tremor,-52-pulse*4]];
  const left: Point[] = [main[1],[-12,-15],[-11+tremor,-21],[-20,-21],[-25+drift*.44,-32]];
  const right: Point[] = [main[2],[14,-22],[17+tremor,-29],[23,-27],[29+drift*.38,-38]];
  const crown: Point[] = [main[4],[5+drift*.4,-39],[8+drift*.7,-44],[4+drift*.6,-49]];
  const spur: Point[] = [left[3],[-24,-20],[-27+tremor,-24],[-32,-25]];
  const corona: Stops = [[0,"#a9e9e98a"],[.28,"#57929c70"],[.67,"#687eaa34"],[1,"#687eaa00"]];
  bloom(ctx,drift*.34,-23,18+3*charge,31,corona);
  function sample(line: Point[], u: number): Point {
    const cursor = clamp(u) * (line.length-1);
    const n = Math.min(line.length-2,Math.floor(cursor));
    return between(line[n],line[n+1],cursor-n);
  }
  function wire(line: Point[], extent: number, thickness: number, hot: boolean) {
    const end = clamp(extent)*(line.length-1);
    const points = line.slice(0,Math.floor(end)+1);
    if (end % 1) points.push(sample(line,extent));
    const halo = light ? "#57929c40" : "#79bbc84f";
    path(ctx,points,null,halo,thickness*3.2);
    path(ctx,points,null,light ? steel : teal,thickness*1.76);
    path(ctx,points,null,hot ? ice : (light ? "#82b5c3" : "#b5d7e4"),thickness);
    if (hot) path(ctx,points,null,white,thickness*.44);
  }
  // A decaying second channel runs behind the live discharge.
  const recoil = (time * .89 + .58) % 1;
  const ghost = main.map(([x,y],i): Point => [x - sin(i*.58)*6*recoil,y + sin(i*1.1)*2.8*recoil]);
  ctx.save();
  ctx.globalAlpha *= (1-recoil) * .65;
  wire(ghost,.76 + .2*(1-recoil),1.25,false);
  ctx.restore();
  wire(spur,.56 + .4*(.5+.5*cos(time*4)),.58,false);
  wire(crown,.60 + .38*(.5+.5*sin(time*4.4)),.78,false);
  wire(left,.83+.17*charge,1.3,false);
  wire(right,.72+.26*(.5+.5*cos(time*4.25)),1.18,false);
  wire(main,.96+.04*charge,2.55,true);
  const routes = [main,left,right,crown];
  for (let i=0; i<16; i++) {
    const line = routes[i%4], u=(time*(.90+(i%3)*.17) + i*.381966)%1;
    const [x,y] = sample(line,u*.92);
    ctx.save();
    ctx.globalAlpha *= sin(Math.PI*u) * (.58+.40*charge);
    if (i<4) {
      const a = sample(line,Math.max(0,u*.92-.09));
      path(ctx,[a,[x,y]],null,white,i ? 1.15 : 1.75);
      disc(ctx,x,y,i ? 1.02 : 1.42,white);
    } else {
      const side = i%2 ? 1 : -1;
      const kick = sin(Math.PI*u)*(3+(i%3)*2.3);
      disc(ctx,x+side*kick,y-kick*.69,.77+(i%3)*.18,light ? steel : ice);
    }
    ctx.restore();
  }
  // Two small field arcs frame the electrode and leave the bolt-shaped cutout clear.
  for (let i=0;i<2;i++) {
    const start = time*(i ? -.9 : 1.18) + i*2.7;
    ctx.beginPath();
    ctx.ellipse(0,-1,12.4+i*2.6,7.8+i*1.2,-.26,start,start+1.55);
    ctx.strokeStyle = light ? teal : "#89c1d0";
    ctx.lineWidth = i ? .85 : 1.35;
    ctx.stroke();
  }
  disc(ctx,0,0,9.1,light ? steel : teal);
  const metal=facetShade(ctx,[-4,-8],[4,7],[[0,white],[.23,ice],[.58,slate],[1,steel]]);
  disc(ctx,0,-.4,7.65,metal);
  disc(ctx,.2,-.15,5.75,ink);
  path(ctx,[[2.9,-6.1],[-3.6,.9],[-.65,.9],[-2,5.8],[3.85,-1.45],[.8,-1.45]],ice);
  path(ctx,[[2.3,-4.7],[-2.2,.25],[.1,.25]],null,white,1);
});

const orbit = local((ctx, time, pulse, lean, light) => {
  const tilt = -.39 + lean * .004 + sin(time*.61)*.05;
  const eq = {a:32+pulse*2,b:9.8,tilt,cy:-3};
  const outer = {a:eq.a+4,b:11.2,tilt,cy:-3};
  const polar = {a:34,b:13,tilt:tilt-.71,cy:-4};
  const rim = light ? steel : teal;
  function position(lane: Lane, a: number): Point {
    const px=lane.a*cos(a), py=lane.b*sin(a), c=cos(lane.tilt), s=sin(lane.tilt);
    return [px*c-py*s,px*s+py*c+lane.cy];
  }
  function arc(lane: Lane, start: number, end: number, color: string, width: number) {
    const nodes=[];
    const count=Math.max(3,Math.ceil(Math.abs(end-start)*9));
    for (let i=0;i<=count;i++) nodes.push(position(lane,start+(end-start)*i/count));
    path(ctx,nodes,null,color,width);
  }
  function satellites(front: boolean) {
    for (let i=0;i<5;i++) {
      const lane=i===0||i===3 ? polar : i===2 ? outer : eq;
      const a=time*(lane===polar ? .86 : 1.31)+i*2.35;
      if ((sin(a)>=0)!==front) continue;
      const [x,y]=position(lane,a), depth=.90+.19*sin(a);
      const size=(i===0 ? 2.85 : i===1 ? 3.25 : 1.7)*depth;
      for (let j=0;j<3;j++) {
        const start=a-.86+j*.24;
        arc(lane,start,start+.24,j===2 ? (front ? ice : teal) : j===1 ? "#83adba9c" : "#687eaa50",.75+j*.40);
      }
      disc(ctx,x,y,size,light ? steel : "#497887");
      disc(ctx,x-.23*size,y-.25*size,.72*size,front ? ice : "#93b5c7");
      disc(ctx,x-.40*size,y-.43*size,.31*size,white);
    }
  }
  const atmosphere: Stops = [[0,"#a9e9e95c"],[.58,"#57929c40"],[.80,"#687eaa29"],[1,"#687eaa00"]];
  bloom(ctx,-1,-4,25,24,atmosphere);
  arc(polar,Math.PI,tau,"#687eaa7a",.95);
  arc(polar,3.54,4.74,light ? teal : "#89b2c2",1.24);
  arc(outer,Math.PI,tau,"#687eaa99",1.06);
  arc(eq,Math.PI,tau,rim,2.4);
  arc(eq,3.34,5.67,ice,.85);
  satellites(false);
  const r=14.9+pulse*.6;
  disc(ctx,0,-3,r+.85,rim);
  const surface=ctx.createRadialGradient(-5.3,-10.7,.3,2,-1,r+2);
  surface.addColorStop(0,"#d1edf1");
  surface.addColorStop(.21,"#93b7c8");
  surface.addColorStop(.48,slate);
  surface.addColorStop(.79,"#334956");
  surface.addColorStop(1,ink);
  disc(ctx,0,-3,r,surface);
  ctx.save();
  ctx.beginPath(); ctx.arc(0,-3,r-.3,0,tau); ctx.clip();
  ctx.translate(0,-3); ctx.rotate(-.29);
  for (let i=0;i<4;i++) {
    const y=-9+i*5.2, drift=sin(time*.73+i)*2.1;
    ctx.beginPath();
    ctx.moveTo(-18,y);
    ctx.bezierCurveTo(-7,y+4,3+drift,y-3,18,y+1);
    ctx.bezierCurveTo(8+drift,y-1,-3,y+6,-18,y+2.2);
    ctx.closePath();
    ctx.fillStyle=i%2 ? "#a3d8e05c" : "#35465674";
    ctx.fill();
  }
  ctx.restore();
  ctx.beginPath(); ctx.arc(0,-3,r-.6,3.32,5.13); ctx.strokeStyle=ice; ctx.lineWidth=1.35; ctx.stroke();
  arc(polar,.25,1.14,"#85aabd86",.8);
  arc(polar,2.15,Math.PI,light ? teal : "#81a6b68f",.85);
  arc(outer,0,Math.PI,light ? "#607d94a6" : "#7896b89c",1.23);
  arc(eq,0,Math.PI,light ? steel : "#466976",4.0);
  arc(eq,.04,3.0,teal,2.8);
  arc(eq,.16,2.81,ice,1.25);
  for (let i=0;i<15;i++) {
    const a=(time*.29+i*2.39996)%tau;
    if (sin(a)<0) continue;
    const [x,y]=position(outer,a);
    disc(ctx,x,y,.68+i%3*.13,i%3 ? (light ? steel : slate) : ice);
  }
  satellites(true);
});

const glyphs = [["111","101","101","101","111"],["010","110","010","010","111"]];
function glyph(ctx: Context, bit: number, x: number, y: number, step: number, color: string) {
  ctx.fillStyle = color;
  glyphs[bit].forEach((row, i) => {
    for (let j = 0; j < 3; j++) if (row[j] === "1") ctx.fillRect(x + j*step, y + i*step, step, step);
  });
}

const bits = local((ctx, time, pulse, lean, light) => {
  const clock=time*.46;
  const snap=(n: number)=>Math.round(n);
  const edge=light ? steel : teal;
  // The packet travels up one stepped bus, unpacks at its crest, and returns on the inner bus.
  const packets: Packet[] = [[-1,27,43,0],[1,24,49,.46],[-1,14,54,.71],[1,32,31,.18]];
  function trace(packet: Packet, u: number): Point {
    const [side,spread,height]=packet;
    const lift=sin(Math.PI*u);
    const lane=spread*(1-.63*smooth((u-.48)/.45));
    return [2*Math.round((side*(5+lane*lift)+lean*.15*lift)/2),
      2*Math.round((-4-(height+pulse*3)*lift)/2)];
  }
  function pixels(bit: number, x: number, y: number, step: number, scatter: number, side: number, seed: number, color: string) {
    ctx.fillStyle=color;
    glyphs[bit].forEach((row,r)=>{
      for(let c=0;c<3;c++) {
        if(row[c]!=="1") continue;
        const vx=(c-1)*3.1+side*(1.3+1.6*sin(seed+r*2.1));
        const vy=(r-2)*1.6+cos(c*2.7+seed)*2.8;
        ctx.fillRect(x+c*step+snap(vx*scatter),y+r*step+snap(vy*scatter),step,step);
      }
    });
  }
  for (let i=0;i<packets.length;i++) {
    const packet=packets[i], side=packet[0], u=(clock+packet[3])%1;
    const [x,y]=trace(packet,u), pair=i<2;
    const step=pair ? 1.42 : 1.22;
    const spread=smooth((u-.47)/.10)*(1-smooth((u-.61)/.14));
    ctx.save();
    ctx.globalAlpha*=smooth(u/.10)*smooth((1-u)/.12);
    // The trail samples earlier positions on the packet's actual lane.
    for(let j=7;j>=1;j--) {
      const [tx,ty]=trace(packet,Math.max(0,u-j*.018));
      const [nx,ny]=trace(packet,Math.max(0,u-(j-1)*.018));
      ctx.fillStyle=j>4 ? (light ? "#607d9659" : "#7c99b25e") : (light ? "#527e8fab" : "#85b8c5a6");
      const w=Math.min(5,Math.abs(nx-tx)+1.4);
      ctx.fillRect(Math.min(tx,nx),ty,w,j<3 ? 1.55 : 1);
      if(j<5 && Math.abs(ny-ty)>1) ctx.fillRect(nx,Math.min(ty,ny),1.25,Math.min(3,Math.abs(ty-ny)));
    }
    const left=x-(pair ? 5 : 2), top=y-3;
    const color=light ? "#3d6171" : ice;
    pixels(i%2,left,top,step,spread*1.6,side,i,color);
    if(pair) pixels((i+1)%2,left+4*step,top,step,spread*1.6,-side,i+4,light ? "#526d88" : white);
    if(pair) {
      ctx.fillStyle=light ? teal : slate;
      ctx.fillRect(left-3,top+1,1.3,3);
      ctx.fillRect(left-3,top,2.4,1);
      ctx.fillRect(left+7*step+1,top+5.6,1.3,2);
    }
    ctx.restore();
  }

  // The seal has stepped corners, conductive fingers and one bright edge on the glass.
  const frame: Point[] = [[-9,-10],[9,-10],[9,-8],[12,-8],[12,7],[9,7],[9,9],[-9,9],[-9,7],[-12,7],[-12,-8],[-9,-8]];
  for (const side of [-1,1]) {
    for(let pin=0;pin<3;pin++) {
      const p=(clock*1.8+pin*.26+(side>0 ? .43 : 0))%1;
      ctx.fillStyle=edge;
      const y=-6+pin*5, x=side<0 ? -16 : 12;
      ctx.fillRect(x,y,4,2);
      ctx.fillStyle=p>.68 ? ice : slate;
      ctx.fillRect(side<0 ? x : x+2.5,y,1.5,1.15);
    }
  }
  path(ctx,frame,facetShade(ctx,[-5,-10],[6,9],[[0,ice],[.22,teal],[.57,steel],[1,slate]]),edge,1);
  ctx.fillStyle=ink;
  ctx.fillRect(-9,-7,18,14);
  ctx.fillStyle="#2a3c48";
  ctx.fillRect(-8,-6,16,5);
  glyph(ctx,0,-7,-5,2,ice);
  glyph(ctx,1,1,-5,2,white);
  ctx.fillStyle=white;
  ctx.fillRect(-8,-9,6,1);
  const latch=(clock*2)%1;
  ctx.fillStyle=light ? steel : teal;
  ctx.fillRect(-5,9,10,2);
  ctx.fillStyle=ice;
  ctx.fillRect(-5+Math.floor(latch*4)*2,9,2,1.4);
});


export const effortEffects = { flame, crystal, plasma, orbit, bits };
