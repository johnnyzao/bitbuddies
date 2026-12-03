function showingPopover(element: Element): boolean {
  try {
    return element.matches(':popover-open');
  } catch {
    // Older engines can still use the dialog and ARIA paths.
    return false;
  }
}

/** Local dialog focus and globally open overlays both take precedence over the canvas. */
export function modalOpen(target: HTMLElement | null): boolean {
  if (target?.closest?.(':is(dialog, [role="dialog"], [aria-modal="true"], [popover])')) return true;
  if (typeof document === 'undefined') return false;
  for (const overlay of document.querySelectorAll('dialog[open], [aria-modal="true"], [popover]')) {
    if (overlay.localName === 'dialog') {
      if (overlay.hasAttribute('open')) return true;
    } else if (overlay.getAttribute('aria-modal') === 'true') return true;
    if (overlay.hasAttribute('popover') && showingPopover(overlay)) return true;
  }
  return false;
}
