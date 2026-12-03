export class ComposerFieldBinding {
  #draft = '';
  #available = false;
  #initialized = false;

  switchTo(draft: string, available: boolean): boolean {
    if (this.#initialized && draft===this.#draft && available===this.#available) return false;
    this.#initialized=true;
    this.#draft=draft;
    this.#available=available;
    return true;
  }
}

type Key = Pick<KeyboardEvent,'key'|'ctrlKey'|'metaKey'|'shiftKey'|'altKey'|'isComposing'>;

export function enterSends(key: Pick<Key,'key'|'shiftKey'|'altKey'|'isComposing'>): boolean {
  return key.key==='Enter'&&!key.isComposing&&!key.shiftKey&&!key.altKey;
}

/** Global office shortcuts should not run during text entry. Send still goes through the outbox. */
export function composerKey(key: Key): { action:'escape'|'submit'|'input'; isolate:boolean } {
  if(key.key==='Escape') return {action:'escape',isolate:true};
  const action=enterSends(key) ? 'submit' : 'input';
  return {action,isolate:!key.ctrlKey&&!key.metaKey};
}

/** CSS supplies the maximum size. Read the border box only after clearing the previous height. */
export function fitComposer(field: HTMLTextAreaElement): void {
  if(!field.isConnected||!field.offsetParent)return;
  const style=field.style;
  style.removeProperty('height');
  const border=field.offsetHeight-field.clientHeight;
  style.height=`${field.scrollHeight+border}px`;
}
