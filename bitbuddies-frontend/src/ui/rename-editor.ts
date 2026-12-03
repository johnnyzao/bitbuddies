export interface RenameEdit {
  readonly room: string;
  readonly original: string;
  sending: boolean;
}

export type RenameIntent =
  | { kind: 'none' | 'dismiss' }
  | { kind: 'send'; edit: RenameEdit; label: string };

export class RenameEditor {
  private edit: RenameEdit | null = null;

  open(room: string, original: string): void {
    this.edit = { room, original, sending: false };
  }

  close(): void { this.edit = null; }
  owns(edit: RenameEdit): boolean { return edit === this.edit; }

  intent(text: string, allowed: (room: string) => boolean): RenameIntent {
    const edit = this.edit;
    if (!edit || edit.sending) return { kind: 'none' };
    const label = text.trim();
    if (label === edit.original || !allowed(edit.room)) return { kind: 'dismiss' };
    edit.sending = true;
    return { kind: 'send', edit, label };
  }
}
