import { describe, expect, it, vi } from 'vitest';
import { OfficeSlotRooms, deskSeatIndex, opaqueBounds, visibleTexture } from './office-scene-index';

describe('office scene index',()=>{
  it('indexes only present rooms, preserving scene order through a slot handover', () => {
    const first = { slot: 2, present: true, name: 'first' };
    const next = { slot: 2, present: true, name: 'next' };
    const closed = { slot: 4, present: false, name: 'closed' };
    const office = new OfficeSlotRooms<typeof first>();
    const visit = vi.fn();
    office.reconcile([closed, first, next], visit);
    expect(office.at(2)).toBe(first);
    expect(office.at(4)).toBeUndefined();
    expect(visit.mock.calls).toEqual([[first], [next]]);
    office.reconcile([{ ...first, present: false }, next], visit);
    expect(office.at(2)).toBe(next);
    office.reconcile([], visit);
    expect(office.at(2)).toBeUndefined();
  });

  it('finds the actual outline when extreme pixels are on different rows',()=>{
    const bytes=new Uint8ClampedArray(13*7*4);
    const pixel=(x:number,y:number,alpha:number)=>{bytes[(y*13+x)*4+3]=alpha;};
    pixel(0,0,16);
    pixel(10,2,17);
    pixel(2,3,121);
    pixel(7,5,252);
    expect(visibleTexture(bytes,13,7)).toEqual({x:2,y:2,w:9,h:4});
    expect(visibleTexture(new Uint8ClampedArray(bytes.length),13,7)).toEqual({x:0,y:0,w:13,h:7});
  });

  it('remeasures the same canvas when it is resized and tolerates unavailable pixels',()=>{
    const getImageData=vi.fn().mockImplementation(()=>{throw Error('No pixels');});
    const canvas={width:10,height:7,getContext:()=>({getImageData})};
    const probe=()=>opaqueBounds(canvas as unknown as HTMLCanvasElement);
    const first=probe();
    expect(probe()).toBe(first);
    expect(getImageData).toHaveBeenCalledTimes(1);
    canvas.width=12;
    expect(probe()).toEqual({x:0,y:0,w:12,h:7});
    expect(getImageData).toHaveBeenCalledTimes(2);
  });

  it('matches fore-to-aft desk seats independently of unrelated navigation spots',()=>{
    const spots=[{id:'door',tx:2},{id:'r',deskId:'first',tx:8},{id:'l',deskId:'first',tx:4},
      {id:'same',deskId:'first',tx:4},{id:'x',deskId:'second',tx:3}];
    const connections=deskSeatIndex(spots);
    expect([...connections].map(([desk,seats])=>[desk,seats.map(seat=>seat.id)])).toEqual([['first',['l','same','r']],['second',['x']]]);
    expect(spots.map(seat=>seat.id)).toEqual(['door','r','l','same','x']);
  });
});
