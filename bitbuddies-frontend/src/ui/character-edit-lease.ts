type Edit = { confirmation: boolean; request: object | undefined };

/** Tie each reply to the editor instance that submitted it, even when reopening the same agent. */
export class CharacterEditLease {
  private edit: Edit | undefined;

  get open(): boolean { return this.edit !== undefined; }
  get busy(): boolean { return this.edit?.request !== undefined; }
  get confirmingReset(): boolean { return this.edit?.confirmation === true; }

  openDraft(): void {
    this.edit = { confirmation: false, request: undefined };
  }

  discard(): void { this.edit = undefined; }

  askReset(): 'prompt' | 'confirm' | undefined {
    if (!this.edit || this.busy) return;
    if (this.edit.confirmation) return 'confirm';
    this.edit.confirmation = true;
    return 'prompt';
  }

  submit(): object | undefined {
    if (!this.edit || this.edit.request) return;
    return this.edit.request = {};
  }

  resolve(token: object): boolean {
    if (!this.edit || this.edit.request !== token) return false;
    this.edit.request = undefined;
    return true;
  }
}
