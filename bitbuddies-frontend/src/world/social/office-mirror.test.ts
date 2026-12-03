import { describe, expect, it } from 'vitest';
import { mirrorBeat, type MirrorMember } from './office-mirror';

const lip={id:'lip',held:'lipstick'}, other={id:'plain',held:'none'}, away={id:'away',held:'lipstick'};

function fixture(...random: number[]) {
  const cues: unknown[][]=[];
  return {
    cues, draws:random,
    rng:()=>{const value=random.shift();if(value===undefined)throw Error('Unexpected random draw');return value;},
    port:{
      actor:(member:MirrorMember)=>member===away ? undefined : member.id,
      duo:(name:string)=>cues.push(['turn',name]),
      glance:(member:MirrorMember,emoji:string)=>cues.push(['glance',member.id,emoji]),
      farewell:(member:MirrorMember,name:string,lipstick:boolean)=>cues.push(['finish',member.id,name,lipstick]),
    },
  };
}

describe('mirror beat',()=>{
  it('advances the shared turn and spends randomness on the next beat only',()=>{
    const { port,cues,rng,draws }=fixture(.48);
    expect(mirrorBeat({members:[lip,other],until:4000,step:3,rng},120,port)).toEqual({kind:'next',nextAt:3200,step:4});
    expect(cues).toEqual([['turn','plain']]);
    expect(draws).toEqual([]);
  });

  it('allows a solo glance without advancing the shared turn',()=>{
    const { port,cues,rng }=fixture(.1,.2,.9);
    expect(mirrorBeat({members:[lip],until:3500,step:5,rng},0,port)).toEqual({kind:'next',nextAt:2700,step:5});
    expect(cues).toEqual([['glance','lip','✨']]);
  });

  it('closes on the boundary and only draws a lipstick cue for someone still present',()=>{
    const { port,cues,rng,draws }=fixture(.24);
    expect(mirrorBeat({members:[],until:2600,step:0,rng},2700,port)).toEqual({kind:'waiting'});
    expect(mirrorBeat({members:[lip,away,other],until:2600,step:0,rng},2600,port)).toEqual({kind:'closing',until:4200});
    expect(cues).toEqual([['finish','lip','lip',true],['finish','plain','plain',false]]);
    expect(draws).toEqual([]);
  });
});
