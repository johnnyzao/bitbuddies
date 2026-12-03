import { describe, expect, it, vi } from 'vitest';
import type { Sprite } from '../../art/api';
import type { WallVis } from './scene';
import { officeWallDisplay, wallAssembly } from './office-wall-layer';

const item = (kind: WallVis['kind'], variant?: string): WallVis => ({
  id:'fixture',kind,variant,seed:65,cx:110,baseY:78,areaId:'meeting',order:0,on:'face',
});
const sprite: Sprite = {
  canvas:{} as HTMLCanvasElement, ax:16, ay:8,
  rects:{
    face:{x:1,y:2,w:9,h:8},
    glass:{x:2,y:3,w:17,h:9},
    screen:{x:4,y:5,w:25,h:11},
    board:{x:4,y:9,w:24,h:12},
    tv:{x:3,y:4,w:23,h:15},
  },
};

describe('office mounting and displays', () => {
  it('uses the room light and lift position only for their own props', () => {
    expect(wallAssembly(item('light_switch','old'),{light:false,lift:3})).toEqual({variant:'off',position:0});
    expect(wallAssembly(item('light_switch'),{light:true,lift:1})).toEqual({variant:'on',position:0});
    expect(wallAssembly(item('elevator','gold'),{light:true,lift:4})).toEqual({variant:'gold',position:4});
    expect(wallAssembly(item('window','wood'),{light:false,lift:4})).toEqual({variant:'wood',position:0});
  });

  it('routes each projection to translated wall pixels and fetches only relevant data', () => {
    const show = vi.fn(() => null), review = vi.fn(() => undefined);
    expect(officeWallDisplay(item('clock'),sprite,110,-12,0,show,review)).toEqual({kind:'clock',region:{x:111,y:-10,w:9,h:8}});
    expect(officeWallDisplay(item('mirror'),sprite,110,-12,0,show,review)).toEqual({kind:'mirror',region:{x:112,y:-9,w:17,h:9}});
    expect(officeWallDisplay(item('whiteboard'),sprite,110,-12,0,show,review)).toEqual({kind:'board',region:{x:114,y:-3,w:24,h:12}});
    expect(officeWallDisplay(item('tv'),{...sprite,rects:{}},110,-12,0,show,review)).toBeUndefined();
    expect(show).not.toHaveBeenCalled();
    expect(review).not.toHaveBeenCalled();
  });

  it('cycles the idle TV and gives the current group authority over its programme', () => {
    const idle = ['browser','idle','chat','code'];
    for (let i=0; i<10; i++) {
      expect(officeWallDisplay(item('tv'),sprite,3,7,9000*i,()=>null,()=>undefined)).toMatchObject({kind:'screen',mode:idle[i % 4],seed:65});
    }
    expect(officeWallDisplay(item('tv'),sprite,3,7,0,()=>({mode:'game',seed:655}),()=>undefined)).toMatchObject({kind:'screen',mode:'game',seed:655});
  });

  it('uses attachment projection when no scene is playing or there is no TV zone', () => {
    const physical = item('whiteboard','projection');
    const programme = {programme:'wave',startedAt:51} as const;
    expect(officeWallDisplay(physical,sprite,5,7,610,()=>null,()=>programme)).toEqual({
      kind:'reviewTv',programme,region:{x:8,y:11,w:23,h:15},
    });
    expect(officeWallDisplay(physical,sprite,5,7,610,()=>null,()=>undefined)).toEqual({
      kind:'review',region:{x:9,y:12,w:25,h:11},
    });
    expect(officeWallDisplay(physical,{...sprite,rects:{screen:sprite.rects?.screen}},5,7,610,()=>null,()=>programme)).toMatchObject({kind:'review'});
  });
});
