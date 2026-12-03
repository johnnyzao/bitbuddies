// Interface sounds (opt-in): connects the sound table to the preferences, touches the sounds of the environment that the
// world suggests (keyboard, elevator, wheels) and releases the audio in the first gesture of the user.
import { SoundBoard } from '../audio/board';
import type { SoundKind } from '../audio/scheduler';
import type { UiComponent, UiContext } from './context';

const PREVIEW_INTERVAL = 250;

export class SoundControl implements UiComponent {
  readonly board = new SoundBoard();
  private nextPreview = PREVIEW_INTERVAL;

  private readonly onGesture = () => {
    if (this.ctx.prefs.sound) void this.board.unlock();
  };

  constructor(private ctx: UiContext) {
    this.sync();
    ctx.world.onSound?.(cue => this.board.play(cue.kind, cue));
    for (const gesture of ['pointerdown', 'keydown'] as const) {
      addEventListener(gesture, this.onGesture, gesture === 'pointerdown' ? { passive: true } : undefined);
    }
  }

  render(): void {
    this.sync();
  }

  /** Apply current preferences (general switch, volume, categories). */
  sync(): void {
    this.board.configure(this.ctx.prefs.sound, this.ctx.prefs.sounds);
  }

  /** Sample when touching the settings (called from the click: releases the audio). */
  preview(kind: SoundKind = 'pop'): void {
    this.sync();
    const at = performance.now();
    const allowed = at >= this.nextPreview;
    if (allowed) this.nextPreview = at + PREVIEW_INTERVAL;
    const resume = this.board.unlock();
    if (allowed) void resume.then(() => this.board.play(kind));
  }
}
