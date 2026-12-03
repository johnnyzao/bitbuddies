import { tr } from '../../../shared/i18n';
import { h } from './dom';
import { decodeMeetingBoard, GENERAL_SECTION_ID, initialMeetingBoard, meetingColors as colors, paperWidth, planeWidth as width, removeMeetingSection, type MeetingBoardState, type MeetingNote as Note, type MeetingSection } from './meeting-board-state';
import { safeLocalStorage } from './prefs';

const minimumHeight = 430;
const paperHeight = 127;
interface Point { x: number; y: number }

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const newId = () => crypto.randomUUID?.() ??
  Array.from(crypto.getRandomValues(new Uint32Array(4)), word => word.toString(16).padStart(8, '0')).join('');

export function connectMeetingNotes(dialog: HTMLDialogElement, mock: boolean) {
  const get = <E extends HTMLElement = HTMLElement>(selector: string) => dialog.querySelector<E>(selector)!;
  const viewport = get('.ui-meeting-board-viewport');
  const plane = get('.ui-meeting-board-plane');
  const extent = get('.ui-meeting-board-extent');
  const sections = get('.ui-meeting-sections');
  const sectionList = get('.ui-meeting-section-list');
  const sectionAdd = get<HTMLButtonElement>('[data-section-add]');
  const sectionForm = get<HTMLFormElement>('[data-section-form]');
  const sectionName = get<HTMLInputElement>('#meeting-section-name');
  const sectionDelete = get('[data-section-delete]');
  const sectionKeep = get<HTMLButtonElement>('[data-section-keep]');
  const editor = get('.ui-meeting-note-editor');
  const form = get<HTMLFormElement>('.ui-meeting-note-editor form');
  const title = get<HTMLInputElement>('#meeting-note-title');
  const text = get<HTMLTextAreaElement>('#meeting-note-text');
  const colorField = form.elements.namedItem('color') as RadioNodeList;
  const add = get<HTMLButtonElement>('[data-add]');
  const first = get<HTMLButtonElement>('[data-add-first]');
  const remove = get<HTMLButtonElement>('[data-remove]');
  const keep = get<HTMLButtonElement>('[data-keep]');
  const confirmation = get('.ui-meeting-delete-confirm');
  const status = get('.ui-meeting-status');
  const empty = get('.ui-meeting-board-empty');
  const count = get('[data-count]');
  const zoomOutput = get<HTMLOutputElement>('.ui-meeting-zoom');
  const storage = safeLocalStorage();
  const key = mock ? 'bitbuddies:meeting-board:mock' : 'bitbuddies:meeting-board';
  const initialName = tr("General");
  let localOnly = false;
  const read = () => {
    if (localOnly) return null;
    try {
      const value: unknown = JSON.parse(storage?.getItem(key) ?? 'null');
      return decodeMeetingBoard(value, initialName);
    } catch { /* The area is also available without storage. */ }
    return null;
  };
  let board = read() ?? initialMeetingBoard(initialName);
  let notes = board.sections.find(section => section.id === board.activeId)?.notes ?? [];
  let zoom = 1;
  let edited: Note | null = null;
  let editorTrigger: HTMLElement | null = null;
  let sectionToDelete: string | null = null;
  let sectionTrigger: HTMLElement | null = null;

  const contentHeight = () => Math.max(minimumHeight, ...notes.map(note => note.y + paperHeight + 22));
  function setZoom(value: number) {
    zoom = value;
    const height = contentHeight();
    plane.style.width = `${width}px`;
    plane.style.height = `${height}px`;
    plane.style.transform = `scale(${zoom})`;
    extent.style.width = `${width * zoom}px`;
    extent.style.height = `${height * zoom}px`;
    zoomOutput.value = `${Math.round(zoom * 100)}%`;
  }

  function fit() {
    const right = Math.max(1, ...notes.map(note => note.x + paperWidth + 22));
    const bottom = Math.max(1, ...notes.map(note => note.y + paperHeight + 22));
    setZoom(notes.length ? clamp(Math.min(viewport.clientWidth / right, viewport.clientHeight / bottom), .25, 1) : 1);
    viewport.scrollTo(0, 0);
  }

  function setBoard(next: MeetingBoardState) {
    board = next;
    notes = board.sections.find(section => section.id === board.activeId)?.notes ?? [];
  }

  function saveBoard(update: (current: MeetingBoardState) => MeetingBoardState, message = '') {
    setBoard(update(read() ?? board));
    status.textContent = message;
    try {
      if (!storage) throw new Error();
      storage.setItem(key, JSON.stringify(board));
    } catch {
      localOnly = true;
      status.textContent = tr("Change available for this session.");
    }
  }

  function save(update: (current: Note[]) => Note[], message: string) {
    const activeId = board.activeId;
    saveBoard(current => current.sections.some(section => section.id === activeId) ? {
      activeId,
      sections: current.sections.map(section => section.id === activeId ? { ...section, notes: update(section.notes) } : section),
    } : current, message);
    if (board.activeId === activeId) return true;
    refreshSections();
    status.textContent = tr("The section is no longer available.");
    return false;
  }

  function closeSectionAction(focus = true): boolean {
    if (sectionForm.hidden && sectionDelete.hidden) return false;
    sectionForm.hidden = true;
    sectionDelete.hidden = true;
    sectionToDelete = null;
    if (focus) (sectionTrigger?.isConnected ? sectionTrigger : sectionAdd).focus({ preventScroll: true });
    sectionTrigger = null;
    return true;
  }

  function startSection(trigger: HTMLElement) {
    closeSectionAction(false);
    sectionTrigger = trigger;
    sectionForm.reset();
    sectionName.setCustomValidity('');
    sectionForm.hidden = false;
    sectionName.focus();
  }

  function drawSections() {
    sectionList.replaceChildren(...board.sections.map(section => {
      const current = section.id === board.activeId;
      const select = h('button', { type: 'button', class: 'ui-meeting-section-select', text: section.name, title: section.name,
        attrs: { 'aria-current': current ? 'true' : undefined } });
      select.addEventListener('click', () => {
        if (section.id === board.activeId) return;
        closeSectionAction(false);
        saveBoard(state => state.sections.some(item => item.id === section.id) ? { ...state, activeId: section.id } : state);
        refreshSections(true);
      });
      const row = h('li', { attrs: { 'data-section-id': section.id } }, select);
      if (section.id === GENERAL_SECTION_ID) return row;
      const removeLabel = tr("Delete section {0}", [section.name]);
      const removeSection = h('button', { type: 'button', class: 'ui-meeting-section-remove', text: '×', title: removeLabel,
        attrs: { 'aria-label': removeLabel } });
      removeSection.addEventListener('click', () => {
        closeSectionAction(false);
        sectionToDelete = section.id;
        sectionTrigger = removeSection;
        get('[data-section-delete-title]').textContent = tr("Delete the section “{0}”?", [section.name]);
        sectionDelete.hidden = false;
        sectionKeep.focus();
      });
      row.append(removeSection);
      return row;
    }));
  }

  function refreshSections(focus = false) {
    zoom = 1;
    drawSections();
    draw();
    viewport.scrollTo(0, 0);
    if (focus) (sectionList.querySelector<HTMLElement>('[aria-current="true"]') ?? sectionAdd).focus();
  }

  function place(card: HTMLElement, { x, y }: Point) {
    card.style.left = `${x}px`;
    card.style.top = `${y}px`;
  }

  function gripFor(card: HTMLElement, initial: Note) {
    let position: Point = initial;
    let pointer: { id: number; x: number; y: number } | null = null;
    let destination: Point | null = null;
    const grip = h('button', { type: 'button', class: 'ui-meeting-note-grip', text: '⠿',
      attrs: { 'aria-label': tr("Move note {0} with the arrow keys", [initial.title]) } });
    const bounded = (x: number, y: number): Point => ({
      x: clamp(Math.round(x), 0, width - paperWidth - 7),
      y: clamp(Math.round(y), 0, contentHeight() - paperHeight - 7),
    });
    const move = (point: Point) => {
      if (point.x === position.x && point.y === position.y) return;
      position = point;
      if (!save(current => current.map(note => note.id === initial.id ? { ...note, ...point } : note), tr("Note moved."))) return;
      place(card, point);
      setZoom(zoom);
    };
    grip.addEventListener('pointerdown', event => {
      if (event.button !== 0 || pointer) return;
      grip.setPointerCapture(event.pointerId);
      pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
      card.classList.add('ui-meeting-dragging');
    });
    grip.addEventListener('pointermove', event => {
      if (pointer?.id !== event.pointerId) return;
      destination = bounded(position.x + (event.clientX - pointer.x) / zoom, position.y + (event.clientY - pointer.y) / zoom);
      place(card, destination);
    });
    grip.addEventListener('pointercancel', () => {
      destination = null;
      place(card, position);
    });
    grip.addEventListener('lostpointercapture', event => {
      if (pointer?.id !== event.pointerId) return;
      pointer = null;
      card.classList.remove('ui-meeting-dragging');
      if (destination) move(destination);
      destination = null;
    });
    const steps: Record<string, Point> = { ArrowLeft: { x: -16, y: 0 }, ArrowRight: { x: 16, y: 0 }, ArrowUp: { x: 0, y: -16 }, ArrowDown: { x: 0, y: 16 } };
    grip.addEventListener('keydown', event => {
      if (!Object.hasOwn(steps, event.key)) return;
      event.preventDefault();
      const delta = steps[event.key];
      move(bounded(position.x + delta.x, position.y + delta.y));
    });
    return grip;
  }

  function draw() {
    plane.replaceChildren(...notes.map(note => {
      const card = h('article', { class: 'ui-meeting-note-card', attrs: { 'data-paper': note.color, 'data-id': note.id } });
      const edit = h('button', { type: 'button', class: 'ui-meeting-note-open', attrs: { 'aria-label': tr("Open note {0}", [note.title]) } },
        h('strong', { text: note.title }), h('span', { text: note.text }));
      edit.addEventListener('click', () => openEditor(notes.find(item => item.id === note.id) ?? note, edit));
      place(card, note);
      card.append(edit, gripFor(card, note));
      return card;
    }));
    empty.hidden = notes.length !== 0;
    extent.hidden = notes.length === 0;
    count.textContent = notes.length === 1 ? tr("1 note") : tr("{0} notes", [notes.length]);
    setZoom(zoom);
  }

  function freePosition(current: Note[]): Point {
    const firstRow = Math.max(0, Math.floor(viewport.scrollTop / zoom / 153));
    for (let row = firstRow; ; row++) {
      const y = 24 + row * 153;
      for (const x of [22, 237, 452]) {
        if (current.every(note => Math.abs(note.x - x) >= paperWidth + 10 || Math.abs(note.y - y) >= paperHeight + 10)) return { x, y };
      }
    }
  }

  function openEditor(note: Note | null, trigger: HTMLElement) {
    if (editor.hidden) {
      closeSectionAction(false);
      edited = note;
      editorTrigger = trigger;
      form.reset();
      title.setCustomValidity('');
      title.value = note?.title ?? '';
      text.value = note?.text ?? '';
      colorField.value = note?.color ?? colors[notes.length % colors.length];
      get('#meeting-editor-title').textContent = note ? tr("Edit note") : tr("New note");
      get('[data-save]').textContent = note ? tr("Save note") : tr("Stick note");
      remove.hidden = !note;
      confirmation.hidden = true;
      editor.hidden = false;
      sections.inert = true;
      viewport.inert = true;
    }
    title.focus();
  }

  function closeEditor(focus = true): boolean {
    if (editor.hidden) return false;
    editor.hidden = true;
    sections.inert = false;
    viewport.inert = false;
    if (focus) (editorTrigger?.isConnected ? editorTrigger : add).focus({ preventScroll: true });
    editorTrigger = null;
    edited = null;
    return true;
  }

  add.addEventListener('click', () => openEditor(null, add));
  first.addEventListener('click', () => openEditor(null, first));
  sectionAdd.addEventListener('click', () => startSection(sectionAdd));
  get('[data-section-cancel]').addEventListener('click', () => closeSectionAction());
  sectionKeep.addEventListener('click', () => closeSectionAction());
  sectionName.addEventListener('input', () => sectionName.setCustomValidity(''));
  sectionForm.addEventListener('submit', event => {
    event.preventDefault();
    const name = sectionName.value.trim();
    if (!name) {
      sectionName.setCustomValidity(tr("Enter a name for the section."));
      sectionName.reportValidity();
      return;
    }
    const section: MeetingSection = { id: newId(), name, notes: [] };
    saveBoard(state => ({ sections: [...state.sections, section], activeId: section.id }), tr("Section created."));
    closeSectionAction(false);
    refreshSections(true);
  });
  get('[data-section-confirm]').addEventListener('click', () => {
    const id = sectionToDelete;
    if (!id || id === GENERAL_SECTION_ID) return;
    saveBoard(state => removeMeetingSection(state, id), tr("Section deleted."));
    closeSectionAction(false);
    refreshSections(true);
  });
  get('[data-cancel]').addEventListener('click', () => closeEditor());
  get('[data-fit]').addEventListener('click', fit);
  get('[data-reset-zoom]').addEventListener('click', () => setZoom(1));
  remove.addEventListener('click', () => {
    confirmation.hidden = false;
    keep.focus();
  });
  keep.addEventListener('click', () => {
    confirmation.hidden = true;
    remove.focus();
  });
  get('[data-remove-confirm]').addEventListener('click', () => {
    const id = edited?.id;
    if (!id) return;
    save(current => current.filter(note => note.id !== id), tr("Note removed."));
    closeEditor(false);
    draw();
    (notes.length ? add : first).focus();
  });
  title.addEventListener('input', () => title.setCustomValidity(''));
  form.addEventListener('submit', event => {
    event.preventDefault();
    const value = title.value.trim();
    if (!value) {
      title.setCustomValidity(tr("Enter a title for the note."));
      title.reportValidity();
      return;
    }
    const fields = { title: value, text: text.value.trim(), color: colors.find(color => color === colorField.value) ?? colors[0] };
    const old = edited;
    const id = old?.id ?? newId();
    save(current => {
      const previous = current.find(note => note.id === id);
      return previous ? current.map(note => note.id === id ? { ...note, ...fields } : note)
        : [...current, { id, ...fields, ...freePosition(current) }];
    }, old ? tr("Note saved.") : tr("Note added."));
    closeEditor(false);
    draw();
    plane.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"] .ui-meeting-note-open`)?.focus();
  });

  let pan: { id: number; x: number; y: number } | null = null;
  viewport.addEventListener('pointerdown', event => {
    if (event.pointerType !== 'mouse' || event.button !== 0 || (event.target as Element).closest('button, .ui-meeting-board-empty')) return;
    pan = { id: event.pointerId, x: event.clientX + viewport.scrollLeft, y: event.clientY + viewport.scrollTop };
    viewport.setPointerCapture(event.pointerId);
    viewport.classList.add('ui-meeting-panning');
  });
  viewport.addEventListener('pointermove', event => {
    if (pan?.id === event.pointerId) viewport.scrollTo(pan.x - event.clientX, pan.y - event.clientY);
  });
  viewport.addEventListener('lostpointercapture', () => {
    pan = null;
    viewport.classList.remove('ui-meeting-panning');
  });

  return {
    closeEditor: (focus = true) => closeEditor(focus) || closeSectionAction(focus),
    open() {
      setBoard(read() ?? board);
      status.textContent = '';
      refreshSections();
    },
  };
}
