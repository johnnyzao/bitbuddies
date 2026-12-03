export type VisiblePreview = { head: string; text: string; hiddenLines: number; collapsed: boolean };
type PreviewKind = 'command' | 'diff' | 'json' | 'text';
type Presentation = {
  linesHidden: (count: number) => string;
  collapse: string;
  diffClass: (line: string) => string;
};

let sequence=0;

/** Treat the supplied request entirely as text. The caller still owns permission and loading. */
export function permissionPreview(doc: Document, kind: PreviewKind, excerpt: VisiblePreview, surface: Presentation): HTMLElement {
  const box=doc.createElement('div');
  box.classList.add('ui-term__in',`ui-term__in--${kind}`);
  const body=doc.createElement('div');
  body.className='ui-term__pre';
  if(kind==='command') {
    const prompt=doc.createElement('span');
    prompt.className='ui-term__dollar';
    prompt.setAttribute('aria-hidden','true');
    prompt.textContent='$';
    box.append(prompt);
  }
  box.append(body);

  const contents=(text:string)=>{
    if(kind!=='diff') return doc.createTextNode(text);
    const fragment=doc.createDocumentFragment();
    for (const line of text.split('\n')) {
      const row=doc.createElement('span');
      row.classList.add('ui-term__dl',`is-${surface.diffClass(line)}`);
      row.textContent=line || ' ';
      fragment.append(row);
    }
    return fragment;
  };
  body.replaceChildren(contents(excerpt.head));
  if(!excerpt.collapsed) return box;

  body.id=`permission-preview-${++sequence}`;
  const control=doc.createElement('button');
  control.className='ui-term__more';
  control.type='button';
  control.setAttribute('aria-controls',body.id);
  const closed=surface.linesHidden(excerpt.hiddenLines);
  const show=(full:boolean)=>{
    body.replaceChildren(contents(full?excerpt.text:excerpt.head));
    control.textContent=full?surface.collapse:closed;
    control.setAttribute('aria-expanded',String(full));
  };
  control.setAttribute('aria-expanded','false');
  control.textContent=closed;
  control.onclick=()=>show(control.getAttribute('aria-expanded')!=='true');
  box.append(control);
  return box;
}
