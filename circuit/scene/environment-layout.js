// Environment coordinates. Walking and decorative layers share these world anchors.
(() => {
  const river = [
    [-2480,878],[-1720,680],[-1090,664],[-685,744],[-346,780],
    [-64,746],[160,746],[342,790],[535,860],[720,1016],
    [920,1080],[1360,1085],[1770,1068],[2110,1060],[2530,1060],
    [2790,1106],[3100,1090],[3530,982],[3930,970],[4680,1088],
  ];
  function riverAt(x) {
    let i=0;
    while(i<river.length-2&&x>river[i+1][0])i++;
    const [xa,ya]=river[i],[xb,yb]=river[i+1];
    const t=Math.max(0,Math.min(1,(x-xa)/(xb-xa)));
    const center=ya+(yb-ya)*t;
    const radius=52+6*Math.sin(x/118)+4*Math.cos(x/62);
    return {center,top:center-radius,bottom:center+radius};
  }
  const walks = [{x:416,y:512,w:64,h:224},{x:416,y:704,w:160,h:48}];
  const junction = {x:880,y:456,w:16,h:64};
  const overlook = {id:'bank',title:'Miradouro do rio',pin:'Miradouro',label:'Margem do rio',x:528,y:728,kind:'meeting',section:'bank'};
  const bank = {id:'bank',title:'Margem do rio'};
  const fixtures = [
    [397,562],[397,634],[397,693],[484,764],[566,757],[854,536],
    [902,535],[918,449],[1046,534],[1107,450],
  ].map(([x,y],i)=>({x,y,headY:y-20,phase:(i*83%550)/1000}));
  function blockFixtures(blocks) {
    const result=[];
    for (const b of blocks) {
      const candidates=[[22,201],[355,201],[147,91],[236,225],[24,296],[353,306]];
      let n=0;
      for (const [x,y] of candidates) {
        const path=b.paths.some(p=>x>=p.x-3&&x<p.x+p.w+3&&y>=p.y-3&&y<p.y+p.h+3);
        const building=b.buildings.some(d=>Math.abs(x-d.x)<d.w/2+7&&y>d.foot-d.h-3&&y-20<d.foot+8);
        if(path||building)continue;
        result.push({x:b.ox+x,y:b.oy+y,headY:b.oy+y-20,phase:((b.index*101+n*137)%535)/1000});
        if(++n===3)break;
      }
    }
    return result;
  }
  window.CircuitLandscape={river,riverAt,walks,fixtures,blockFixtures,junction,overlook,bank};
})();
