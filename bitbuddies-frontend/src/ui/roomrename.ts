// Rename a room (right button in the room, side list or office): a floating field near the click.
// The name is on the server ( POST / api/rooms/rename , model/room-aliases.ts ) and goes for all tabs; empty goes back to
// folder name. Enter save, Esc cancels, click off saved. The room drawer also has a pencil next to the name.
import type { UiContext } from './context';
import { h, setAttr, setText } from './dom';
import { access } from '../net/access';
import { tr } from '../../../shared/i18n';
import { RenameEditor } from './rename-editor';
import { renamePlacement } from './rename-placement';
import { isEditableOfficeTarget } from './local-edit-access';

const NAME_MAX = 40;

/**
 * Can you rename this room from here? The server refuses demonstration, who did not open BitBuddies by the
 * computer itself and the BitBuddies displayed on the network (without the terminal lock); in mock mode and
 * timelapse there is no server to record.
 */
export function canRenameRoom(ctx: UiContext, roomId: string): boolean {
  if (!ctx.renameRoom) return false;
  const { mock, replaying, snapshot } = ctx.store;
  return isEditableOfficeTarget(roomId, { mock, replaying, terminal: !!snapshot?.meta.terminal }, () => access().local);
}

async function renameRequest(id: string, name: string): Promise<void> {
  let res: Response;
  try {
    res = await fetch('/api/rooms/rename', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, name }) });
  } catch {
    throw new Error(tr("BitBuddies didn't respond"));
  }
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? tr("error {0}", [res.status]));
}

export class RoomRenamer {
  readonly el: HTMLElement;
  private input: HTMLInputElement;
  private hint: HTMLElement;
  private readonly editor = new RenameEditor();
  private motion?: Animation;
  private closing = false;
  private onDocDown = (e: PointerEvent) => {
    if (!this.el.contains(e.target as Node)) void this.commit();
  };

  constructor(private ctx: UiContext) {
    this.input = h('input', { class: 'ui-rename__input', type: 'text', attrs: { maxlength: NAME_MAX, 'aria-label': tr("Room name"), spellcheck: 'false' } });
    this.hint = h('p', { class: 'ui-rename__hint' });
    this.el = h(
      'div',
      { class: 'ui-rename', role: 'dialog', hidden: true, attrs: { 'aria-label': tr("Rename room") } },
      h('label', { class: 'ui-rename__label', text: tr("Rename room") }),
      h('span', { class: 'bb-field ui-rename__field' }, this.input),
      this.hint,
    );
    this.input.addEventListener('input', () => setAttr(this.input, 'aria-invalid', null));
    this.input.addEventListener('keydown', event => {
      event.stopPropagation();
      const command = event.key === 'Enter' ? () => { void this.commit(); }
        : event.key === 'Escape' ? () => this.close() : null;
      if (!command) return;
      event.preventDefault();
      command();
    });
    this.input.addEventListener('keyup', (e) => e.stopPropagation());
  }

  /** Open the field to the room, close to the point (px window). */
  open(roomId: string, at: { x: number; y: number }): void {
    const room = this.ctx.store.room(roomId);
    if (!room || !canRenameRoom(this.ctx, roomId)) return;
    this.editor.open(roomId, room.name);
    this.input.value = room.name;
    setAttr(this.el, 'aria-busy', null);
    setAttr(this.input, 'aria-invalid', null);
    setText(this.hint, tr("Press Enter to save or Escape to cancel. Leave it blank to restore “{0}”.", [room.path.split(/[\\/]/).filter(Boolean).pop() ?? room.path]));
    this.hint.classList.remove('is-error');
    this.motion?.cancel();
    this.motion = undefined;
    this.closing = false;
    delete this.el.dataset.closing;
    this.el.hidden = false;
    const measured = this.el.getBoundingClientRect();
    const anchor = renamePlacement(at, {
      width: measured.width || 260,
      height: measured.height || 80,
    }, { width: window.innerWidth, height: window.innerHeight });
    this.el.style.left = `${anchor.x}px`;
    this.el.style.top = `${anchor.y}px`;
    if (typeof this.el.animate === 'function') {
      const motion = this.el.animate([
        { transform: 'translateY(8px) scale(.98)', opacity: 0 },
        { offset: .72, transform: 'translateY(-1px) scale(1)', opacity: 1 },
        { transform: 'translateY(0) scale(1)', opacity: 1 },
      ], { duration: 230, fill: 'both' });
      this.motion = motion;
      void motion.finished.then(() => {
        if (this.motion !== motion) return;
        motion.cancel();
        this.motion = undefined;
      }, () => {});
    }
    this.input.focus();
    this.input.select();
    document.addEventListener('pointerdown', this.onDocDown, true);
  }

  close(immediate = false): void {
    this.editor.close();
    setAttr(this.el, 'aria-busy', null);
    setAttr(this.input, 'aria-invalid', null);
    document.removeEventListener('pointerdown', this.onDocDown, true);
    if (this.el.hidden) return;
    if (immediate || typeof this.el.animate !== 'function') {
      this.motion?.cancel();
      this.motion = undefined;
      this.closing = false;
      delete this.el.dataset.closing;
      this.el.hidden = true;
      return;
    }
    if (this.closing) return;
    const { transform, opacity } = getComputedStyle(this.el);
    this.motion?.cancel();
    this.closing = true;
    this.el.dataset.closing = 'true';
    const motion = this.el.animate([
      { transform, opacity },
      { transform: 'translateY(4px) scale(.98)', opacity: 0 },
    ], { duration: 125, fill: 'both' });
    this.motion = motion;
    void motion.finished.then(() => {
      if (this.motion !== motion) return;
      motion.cancel();
      this.motion = undefined;
      this.closing = false;
      delete this.el.dataset.closing;
      this.el.hidden = true;
    }, () => {});
  }

  private async commit(): Promise<void> {
    const intent = this.editor.intent(this.input.value, roomId => canRenameRoom(this.ctx, roomId) && !!this.ctx.store.room(roomId));
    if (intent.kind === 'dismiss') return this.close();
    if (intent.kind !== 'send') return;
    const { edit, label } = intent;
    setAttr(this.el, 'aria-busy', 'true');
    try {
      await renameRequest(edit.room, label);
      if (this.editor.owns(edit)) this.close();
      this.ctx.announce(label ? tr("Room renamed to {0}.", [label]) : tr("The room now uses the project folder's name."));
    } catch (err) {
      if (!this.editor.owns(edit)) return;
      edit.sending = false;
      setAttr(this.el, 'aria-busy', null);
      setAttr(this.input, 'aria-invalid', 'true');
      setText(this.hint, tr("Didn't work: {0}", [(err as Error).message]));
      this.hint.classList.add('is-error');
    }
  }
}
