import { tr } from '../../../shared/i18n';
import type { PermissionRequestInfo } from '../../../shared/types';
import { h, setHidden, setTitle } from './dom';
import { permissionPreview } from './permission-preview';
import { diffLineKind, moreLabel, previewText, showToolInput, splitToolTitle } from './terminal-preview';

type Ticket = Pick<PermissionRequestInfo, 'id' | 'title' | 'input' | 'inputKind'>;

/** The private preview is a separate DOM region and never keeps markup from a hidden ticket. */
export class PermissionToolPanel {
  readonly tool = h('div', { class: 'ui-perm__tool' });
  readonly preview = h('div', { class: 'ui-perm__preview' });
  private heading = '';
  private shown?: Ticket;
  private input?: Ticket;

  clear(): void {
    this.heading = '';
    this.shown = this.input = undefined;
    this.tool.replaceChildren();
    this.tool.removeAttribute('title');
    this.preview.replaceChildren();
  }

  update(ticket?: Ticket, detail?: Ticket | null): void {
    const visible = ticket !== undefined;
    setHidden(this.tool, !visible);
    setHidden(this.preview, !visible);
    if (!ticket) {
      if (this.shown) this.clear();
      return;
    }

    const command = detail?.inputKind === 'command' && Boolean(detail.input?.trim());
    const title = splitToolTitle(ticket.title);
    const args = command ? '' : title.args;
    const heading = JSON.stringify([title.name, args]);
    if (this.heading !== heading) {
      this.heading = heading;
      this.tool.replaceChildren(h('strong', { text: title.name }), args);
    }
    setTitle(this.tool, ticket.title);
    if (this.shown?.id === ticket.id && this.input?.input === detail?.input
      && this.input?.inputKind === detail?.inputKind && Boolean(this.input) === Boolean(detail)) return;
    this.shown = ticket;
    this.input = detail ?? undefined;
    this.preview.replaceChildren();
    if (!detail) {
      this.preview.append(h('span', { class: 'ui-muted ui-small', text: tr("Loading details…") }));
    } else if (detail.input && (command || showToolInput(detail))) {
      const excerpt = previewText(detail.input.trimEnd(), 12);
      this.preview.append(permissionPreview(document, detail.inputKind ?? 'text', excerpt, {
        linesHidden: moreLabel, collapse: tr("collapse"), diffClass: diffLineKind,
      }));
    }
  }
}
