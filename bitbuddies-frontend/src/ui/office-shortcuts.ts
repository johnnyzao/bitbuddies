export type OfficeAction = 'search' | 'help' | 'follow' | 'terminal' | 'replay' | 'permission' | 'overview' | 'avatar' | 'day' | 'dock' | 'feed';

const keymap = new Map<string, OfficeAction>([
  ['/', 'search'], ['?', 'help'], ['f', 'follow'], ['t', 'terminal'], ['l', 'replay'], ['p', 'permission'],
  ['o', 'overview'], ['c', 'avatar'], ['m', 'day'], ['[', 'dock'], [']', 'feed'],
]);

type KeyState = {
  typing: boolean;
  editorOpen: boolean;
  mock: boolean;
};

export function chooseOfficeAction(key: string, scene: KeyState): OfficeAction | undefined {
  if (scene.typing || scene.editorOpen) return;
  const action = keymap.get(key.toLowerCase());
  if (action !== 'replay' || !scene.mock) return action;
}

type Shortcuts = {
  followsText: (target: EventTarget | null) => boolean;
  editing: () => boolean;
  modalEscape: () => boolean;
  closeOffice: Array<() => boolean>;
  mock: boolean;
  perform: Partial<Record<OfficeAction, () => void>>;
};

export function attachOfficeShortcuts(port: EventTarget, config: Shortcuts): () => void {
  const keydown = (raw: Event) => {
    const event = raw as KeyboardEvent;
    if (event.defaultPrevented || event.ctrlKey || event.metaKey) return;
    if (event.altKey) {
      if (event.code === 'KeyJ' && !event.repeat && !event.shiftKey && !config.followsText(event.target) && !config.editing() && !config.modalEscape() && config.perform.permission) {
        event.preventDefault();
        config.perform.permission();
      }
      return;
    }
    if (event.key === 'Escape') {
      if (!config.modalEscape() && config.closeOffice.some(close => close())) event.preventDefault();
      return;
    }
    const action = chooseOfficeAction(event.key, {
      typing: config.followsText(event.target), editorOpen: config.editing(), mock: config.mock,
    });
    const perform = action && config.perform[action];
    if (!perform) return;
    event.preventDefault();
    perform();
  };
  port.addEventListener('keydown', keydown);
  return () => port.removeEventListener('keydown', keydown);
}
