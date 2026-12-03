import { describe, expect, it, vi } from 'vitest';
import { DrawerSubject, drawerTransition } from './drawer-subject';

describe('drawer subject and route', () => {
  it('distinguishes a live report from the last local snapshot after the subject leaves', () => {
    const selected = new DrawerSubject<{ id:string; state:string }>();
    const fresh = {id:'a',state:'running'};
    expect(selected.select('a')).toBe(true);
    expect(selected.read(() => fresh)).toEqual({current:fresh,report:fresh});
    expect(selected.select('a')).toBe(false);
    expect(selected.read(() => undefined)).toEqual({current:undefined,report:fresh});
    expect(selected.report).toBe(fresh);
  });

  it('rejects a delayed snapshot for a different subject', () => {
    const selected = new DrawerSubject<{ id:string }>();
    selected.select('a');
    selected.read(() => ({id:'a'}));
    selected.select('b');
    expect(selected.read(() => ({id:'a'}))).toEqual({current:undefined,report:undefined});
    expect(selected.report).toBeNull();
    const find=vi.fn(() => ({id:'b'}));
    expect(selected.read(find).current?.id).toBe('b');
    expect(find).toHaveBeenCalledWith('b');
  });

  it('only replaces the view when an agent, room, or closed drawer changes kind', () => {
    const first = {type:'agent',id:'a'} as const, second = {type:'agent',id:'b'} as const;
    expect(drawerTransition(null,null)).toBe('unchanged');
    expect(drawerTransition(first,{...first})).toBe('unchanged');
    expect(drawerTransition(first,second)).toBe('update-subject');
    expect(drawerTransition(first,{type:'room',id:'a'})).toBe('replace-view');
    expect(drawerTransition(first,null)).toBe('replace-view');
    expect(drawerTransition(null,first)).toBe('replace-view');
  });
});
