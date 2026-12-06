import { tr } from '../../../shared/i18n';
import type { RoomInfo } from '../../../shared/types';
import { roomTheme } from '../art/theme';
import { h, iconButton } from './dom';
import { drawerCopy } from './drawer-rows';
import { shortPath } from './format';
import { ICONS } from './icons';

type RenamePosition = { x: number; y: number };
type HeadingState = { room: RoomInfo; active: boolean; editable: boolean };

function caption<K extends 'h2' | 'span'>(tag: K, className: string) {
  const text = document.createTextNode('');
  const element = h(tag, { class: className }, text);
  return {
    element,
    set(value: string) {
      if (text.data !== value) text.data = value;
    },
  };
}

function roomAccent(seed: number): string | undefined {
  try { return roomTheme(seed).accent; }
  catch { return undefined; }
}

export function mountRoomDrawerHeading(
  editing?: { copyPath(): string; renameAt(position: RenamePosition): void },
) {
  const title = caption('h2', 'ui-hero__name');
  const folder = caption('span', 'ui-room-hero__path');
  const marker = h('span', { class: 'ui-room-hero__swatch' });
  marker.ariaHidden = 'true';
  const rename = editing ? iconButton(ICONS.pencil, tr('Rename room'), () => {
    const anchor = title.element.getBoundingClientRect();
    editing.renameAt({ x: anchor.x, y: anchor.y + anchor.height + 6 });
  }, 'ui-icon-btn--sm ui-room-hero__rename') : null;

  const element = h('div', { class: 'ui-room-hero' }, marker);
  const labels = h('div', { class: 'ui-hero__text' });
  labels.append(
    h('div', { class: 'ui-room-hero__title' }, title.element, rename),
    ...(editing ? [h('span', { class: 'ui-copy-row' }, folder.element, drawerCopy(editing.copyPath, tr('Copy path')))] : []),
  );
  element.append(labels);
  const closed = h('p', { class: 'ui-gone', hidden: true, text: tr("The last session left. The room has closed.") });

  return {
    element,
    closed,
    update({ room, active, editable }: HeadingState) {
      title.set(room.name);
      if (editing) {
        folder.set(shortPath(room.path));
        if (folder.element.title !== room.path) folder.element.title = room.path;
      }
      const accent = roomAccent(room.seed);
      if (accent !== undefined && marker.style.getPropertyValue('--room') !== accent) {
        marker.style.setProperty('--room', accent);
      }
      if (closed.hidden !== active) closed.hidden = active;
      if (rename && rename.hidden !== !editable) rename.hidden = !editable;
    },
  };
}
