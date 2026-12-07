// Projected office controls belong to the map, below the floating office chrome.
export function mountOfficeSurface(root: HTMLElement, button: HTMLButtonElement): void {
  let layer = root.querySelector(':scope > .ui-office-surfaces');
  if (!layer) {
    layer = root.ownerDocument.createElement('div');
    layer.className = 'ui-office-surfaces';
    root.prepend(layer);
  }
  layer.append(button);

  const covered = () => {
    const doc = root.ownerDocument;
    if (doc.querySelector('dialog:modal')) return true;
    const target = button.getBoundingClientRect();
    for (const panel of doc.querySelectorAll('.ui-panel, .ui-term, .ui-popover, [role="dialog"], [role="menu"], [popover]')) {
      if (!panel.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      const bounds = panel.getBoundingClientRect();
      if (Math.max(0, target.left, bounds.left) < Math.min(doc.documentElement.clientWidth, target.right, bounds.right)
        && Math.max(0, target.top, bounds.top) < Math.min(doc.documentElement.clientHeight, target.bottom, bounds.bottom)) return true;
    }
    return false;
  };

  // An outside press can dismiss a menu before click. It must not also open the asset.
  let blockedPress = false;
  button.addEventListener('pointerdown', () => { blockedPress = covered(); });
  button.addEventListener('click', event => {
    const blocked = (event.detail !== 0 && blockedPress) || covered();
    blockedPress = false;
    if (!blocked) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, { capture: true });
}
