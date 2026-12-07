import { tr } from '../../../shared/i18n';
import type { Rect } from '../art/api';
import type { OfficeSurfaceWorld } from '../world';
import { brandMark } from './brand';
import { h } from './dom';
import { connectMeetingNotes } from './meeting-notes';
import { mountOfficeSurface } from './office-surface-launch';
import { WALL_PANEL_OPEN_MS as APPROACH_MS, WALL_PANEL_CLOSE_MS as RETURN_MS, WALL_PANEL_EASING, wallPanelFrames } from './wall-panel-motion';
import './meeting-board.css';

function template(): string {
  return `
    <div class="ui-meeting-board-veil" aria-hidden="true"></div>
    <div class="ui-meeting-board">
      <header class="ui-meeting-board-head">
        <div>
          <h2 id="meeting-board-title">${tr("Planning room")}</h2>
          <p data-count></p>
        </div>
        <div class="ui-meeting-board-actions">
          <div class="ui-meeting-board-tools">
            <button type="button" class="ui-meeting-primary" data-add>＋ ${tr("New note")}</button>
            <button type="button" data-fit>${tr("Fit notes")}</button>
            <button type="button" data-reset-zoom aria-label="${tr("Reset zoom to 100%")}">100%</button>
          </div>
          <button type="button" class="ui-meeting-close" autofocus>← ${tr("Back to the room")}</button>
        </div>
      </header>
      <div class="ui-meeting-board-workspace">
        <aside class="ui-meeting-sections" aria-label="${tr("Board sections")}">
          <div class="ui-meeting-sections-heading">
            <h3>${tr("Sections")}</h3>
            <button type="button" data-section-add>＋ ${tr("New section")}</button>
          </div>
          <ul class="ui-meeting-section-list"></ul>
          <form class="ui-meeting-section-action" data-section-form hidden>
            <label for="meeting-section-name">${tr("Section name")}</label>
            <input id="meeting-section-name" name="name" maxlength="48" required>
            <div class="ui-meeting-editor-actions">
              <button type="submit" class="ui-meeting-primary">${tr("Create section")}</button>
              <button type="button" data-section-cancel>${tr("Cancel")}</button>
            </div>
          </form>
          <div class="ui-meeting-section-action" data-section-delete hidden>
            <p data-section-delete-title></p>
            <p>${tr("The notes in this section will also be deleted.")}</p>
            <div class="ui-meeting-editor-actions">
              <button type="button" class="ui-meeting-danger" data-section-confirm>${tr("Delete section")}</button>
              <button type="button" data-section-keep>${tr("Cancel")}</button>
            </div>
          </div>
        </aside>
        <div class="ui-meeting-board-viewport" role="region" aria-label="${tr("Sticky note area")}" tabindex="0">
          <div class="ui-meeting-board-extent"><div class="ui-meeting-board-plane"></div></div>
          <div class="ui-meeting-board-empty" hidden>
            ${brandMark(32).outerHTML}
            <p>${tr("There are no notes yet.")}</p>
            <button type="button" class="ui-meeting-primary" data-add-first>${tr("Create your first note")}</button>
          </div>
        </div>
        <section class="ui-meeting-note-editor" aria-labelledby="meeting-editor-title" hidden>
          <form>
            <h3 id="meeting-editor-title"></h3>
            <label for="meeting-note-title">${tr("Title")}</label>
            <input id="meeting-note-title" name="title" maxlength="48" required>
            <label for="meeting-note-text">${tr("Text")}</label>
            <textarea id="meeting-note-text" name="text" rows="3" maxlength="240"></textarea>
            <fieldset>
              <legend>${tr("Paper color")}</legend>
              <label class="ui-meeting-swatch" data-paper="amarelo"><input type="radio" name="color" value="amarelo" checked><span class="ui-meeting-sr-only">${tr("Yellow")}</span></label>
              <label class="ui-meeting-swatch" data-paper="verde"><input type="radio" name="color" value="verde"><span class="ui-meeting-sr-only">${tr("Green")}</span></label>
              <label class="ui-meeting-swatch" data-paper="azul"><input type="radio" name="color" value="azul"><span class="ui-meeting-sr-only">${tr("Blue")}</span></label>
              <label class="ui-meeting-swatch" data-paper="rosa"><input type="radio" name="color" value="rosa"><span class="ui-meeting-sr-only">${tr("Pink")}</span></label>
            </fieldset>
            <div class="ui-meeting-editor-actions">
              <button type="submit" class="ui-meeting-primary" data-save></button>
              <button type="button" data-cancel>${tr("Cancel")}</button>
              <button type="button" class="ui-meeting-danger" data-remove>${tr("Remove")}</button>
            </div>
            <div class="ui-meeting-delete-confirm" hidden>
              <p>${tr("Remove this note from the board?")}</p>
              <button type="button" class="ui-meeting-danger" data-remove-confirm>${tr("Remove note")}</button>
              <button type="button" data-keep>${tr("Keep note")}</button>
            </div>
          </form>
        </section>
      </div>
      <footer class="ui-meeting-board-foot">
        <output class="ui-meeting-zoom"></output>
        <span>${tr("Drag the handle to move a note.")}</span>
        <span class="ui-meeting-status" role="status" aria-live="polite"></span>
      </footer>
      <div class="ui-meeting-tray" aria-hidden="true"><i></i><i></i><i></i></div>
    </div>`;
}

export function mountMeetingBoard(root: HTMLElement, world: OfficeSurfaceWorld, mock: boolean): void {
  const label = tr("Open the planning room board");
  const launch = h('button', { type: 'button', class: 'ui-meeting-launch', title: label, hidden: true,
    attrs: { 'aria-label': label, 'aria-haspopup': 'dialog', 'aria-controls': 'meeting-board' } });
  const dialog = h('dialog', { class: 'ui-meeting-dialog', attrs: { id: 'meeting-board', 'aria-labelledby': 'meeting-board-title' } });
  dialog.innerHTML = template();
  mountOfficeSurface(root, launch);
  root.ownerDocument.body.append(dialog);
  const panel = dialog.querySelector<HTMLElement>('.ui-meeting-board')!;
  const close = dialog.querySelector<HTMLButtonElement>('.ui-meeting-close')!;
  const veil = dialog.querySelector<HTMLElement>('.ui-meeting-board-veil')!;
  const notes = connectMeetingNotes(dialog, mock);
  let position: Rect | null = null;
  let tracks: Animation[] = [];
  let returnCamera: ((duration: number) => void) | null = null;
  let generation = 0;

  const setPosition = (r: Rect | null) => {
    const same = r && position && r.x === position.x && r.y === position.y && r.w === position.w && r.h === position.h;
    position = r;
    launch.hidden = !r || dialog.open;
    if (!r || same) return;
    launch.style.left = `${r.x + r.w / 2}px`;
    launch.style.top = `${r.y + r.h / 2}px`;
    launch.style.width = `${r.w}px`;
    launch.style.height = `${r.h}px`;
    launch.style.setProperty('--meeting-asset-w', `${r.w}px`);
    launch.style.setProperty('--meeting-asset-h', `${r.h}px`);
  };

  const animate = (direction: 'open' | 'close', source: Rect, duration: number, done: () => void) => {
    const revision = ++generation;
    const track = (element: Element, frames: Keyframe[], easing = 'linear') =>
      element.animate(direction === 'open' ? frames : [...frames].reverse().map(({ offset, ...values }) => ({
        ...values, ...(offset == null ? {} : { offset: 1 - offset }),
      })), { duration, fill: 'both', easing });
    tracks = [
      track(panel, wallPanelFrames(source, panel.getBoundingClientRect()), WALL_PANEL_EASING),
      track(veil, [{ opacity: 0 }, { opacity: 1 }]),
      ...[...panel.children].map(element => track(element, [{ opacity: 0 }, { opacity: 0, offset: .36 }, { opacity: 1, offset: .85 }, { opacity: 1 }])),
    ];
    void Promise.allSettled(tracks.map(track => track.finished)).then(() => {
      if (revision !== generation) return;
      for (const track of tracks) track.cancel();
      tracks = [];
      done();
    });
  };

  let origin: Rect | null = null;
  launch.addEventListener('click', () => {
    if (!position || dialog.open) return;
    origin = position;
    dialog.dataset.phase = 'opening';
    panel.inert = true;
    dialog.showModal();
    launch.hidden = true;
    notes.open();
    const target = panel.getBoundingClientRect();
    returnCamera = world.approach({ x: target.left + target.width / 2, y: target.top + target.height / 2 }, APPROACH_MS);
    animate('open', origin, APPROACH_MS, () => {
      dialog.dataset.phase = 'open';
      panel.inert = false;
      close.focus({ preventScroll: true });
    });
  });

  const leave = () => {
    if (dialog.dataset.phase === 'closing') return;
    const settled = dialog.dataset.phase === 'open';
    dialog.dataset.phase = 'closing';
    notes.closeEditor(false);
    panel.inert = true;
    generation++;
    for (const track of tracks) track.cancel();
    tracks = [];
    const ms = settled ? RETURN_MS : 0;
    returnCamera?.(ms);
    returnCamera = null;
    if (ms && origin) animate('close', origin, ms, () => dialog.close());
    else dialog.close();
  };
  close.addEventListener('click', leave);
  veil.addEventListener('click', leave);
  dialog.addEventListener('keydown', event => event.stopPropagation());
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    if (!notes.closeEditor()) leave();
  });
  dialog.addEventListener('close', () => {
    delete dialog.dataset.phase;
    setPosition(position);
    if (!launch.hidden) launch.focus({ preventScroll: true });
  });
  world.onPosition(setPosition);
}
