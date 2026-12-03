import { describe, expect, it, vi } from 'vitest';
import { ComposerFieldBinding, composerKey, fitComposer } from './composer-field';

describe('composer field',()=>{
  it('switches drafts by identity and capability without resetting an unchanged editor',()=>{
    const binding=new ComposerFieldBinding();
    expect([binding.switchTo('',false),binding.switchTo('',false),binding.switchTo('a|false',true),
      binding.switchTo('a|false',true),binding.switchTo('a|false',false),binding.switchTo('b',false)])
      .toEqual([true,false,true,false,true,true]);
  });

  it('distinguishes escape, send and multiline entry including IME',()=>{
    const action=(key:string,overrides:Partial<KeyboardEvent>={})=>composerKey({key,shiftKey:false,altKey:false,ctrlKey:false,metaKey:false,isComposing:false,...overrides});
    expect(action('Enter')).toEqual({action:'submit',isolate:true});
    expect(action('Enter',{isComposing:true})).toEqual({action:'input',isolate:true});
    expect(action('Enter',{shiftKey:true})).toEqual({action:'input',isolate:true});
    expect(action('f',{ctrlKey:true})).toEqual({action:'input',isolate:false});
    expect(action('Escape',{metaKey:true})).toEqual({action:'escape',isolate:true});
  });

  it('leaves a hidden field alone and measures a visible field from its natural size',()=>{
    const removeProperty=vi.fn();
    const field={isConnected:true,offsetParent:null,style:{removeProperty,height:'66px'},offsetHeight:55,clientHeight:53,scrollHeight:99};
    fitComposer(field as unknown as HTMLTextAreaElement);
    expect(removeProperty).not.toHaveBeenCalled();
    fitComposer({...field,offsetParent:{}} as unknown as HTMLTextAreaElement);
    expect(removeProperty).toHaveBeenCalledWith('height');
    expect(field.style.height).toBe('101px');
  });
});
