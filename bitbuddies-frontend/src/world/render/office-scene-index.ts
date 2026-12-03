export type TextureBox = {x:number;y:number;w:number;h:number};

/** Index the same frame's visible rooms while their surfaces are reconciled. */
export class OfficeSlotRooms<T extends { slot: number; present: boolean }> {
  private readonly rooms = new Map<number, T>();

  reconcile(rooms: Iterable<T>, visit: (room: T) => void): void {
    this.rooms.clear();
    for (const room of rooms) {
      if (!room.present) continue;
      // When arrivals overlap, preserve the first present room in scene order.
      if (!this.rooms.has(room.slot)) this.rooms.set(room.slot, room);
      visit(room);
    }
  }

  at(slot: number): T | undefined { return this.rooms.get(slot); }
}

/** Probe row edges only. Transparent and unavailable images keep their natural size. */
export function visibleTexture(bytes: ArrayLike<number>, w: number, h: number): TextureBox {
  let left=w, right=0, first=-1, last=-1;
  for (let row=0; row<h; row++) {
    const alpha=(col:number)=>bytes[(row*w+col)*4+3]>16;
    let start=0;
    while (start<w&&!alpha(start)) start++;
    if (start===w) continue;
    if (first===-1) first=row;
    last=row;
    left=Math.min(left,start);
    for (let edge=w-1; edge>=Math.max(start,right); edge--) {
      if (alpha(edge)) { right=edge; break; }
    }
  }
  return first===-1 ? {x:0,y:0,w,h} : {x:left,y:first,w:right-left+1,h:last-first+1};
}

const boxes=new WeakMap<HTMLCanvasElement,{width:number;height:number;bounds:TextureBox}>();
export function opaqueBounds(canvas: HTMLCanvasElement): TextureBox {
  const {width,height}=canvas;
  const prior=boxes.get(canvas);
  if(prior?.width===width&&prior.height===height) return prior.bounds;
  let bounds={x:0,y:0,w:width,h:height};
  if(width>0&&height>0) {
    try {
      const sample=canvas.getContext('2d')?.getImageData(0,0,width,height);
      if(sample) bounds=visibleTexture(sample.data,width,height);
    } catch { /* Cross-origin canvas or unavailable pixels. */ }
  }
  boxes.set(canvas,{width,height,bounds});
  return bounds;
}

export function deskSeatIndex<S extends {deskId?: string;tx:number}>(spots: readonly S[]): ReadonlyMap<string,readonly S[]> {
  const result=new Map<string,S[]>();
  for(const seat of spots) {
    if(!seat.deskId) continue;
    const registered=result.get(seat.deskId);
    if(registered) registered.push(seat);
    else result.set(seat.deskId,[seat]);
  }
  for(const crew of result.values()) crew.sort((a,b)=>a.tx-b.tx);
  return result;
}
