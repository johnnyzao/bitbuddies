export async function copyText(text: string): Promise<boolean> {
  try {
    const clipboard = navigator.clipboard;
    if (clipboard) {
      await clipboard.writeText(text);
      return true;
    }
  } catch {
    // Permission and insecure contexts can leave only the selection-based copy command.
  }
  return copyFromSelection(text);
}

function copyFromSelection(text: string): boolean {
  const previous = document.activeElement;
  const active = previous instanceof HTMLElement ? previous : null;
  // The selection has to belong to the modal's interactive subtree.
  const modal = Array.from(document.querySelectorAll('dialog:modal')).at(-1);
  const parent = active?.closest('dialog[open]') ?? modal ?? document.body;
  const source = document.createElement('textarea');
  source.readOnly = true;
  source.tabIndex = -1;
  source.style.cssText = 'position:fixed;inset:0 auto auto 0;width:1px;height:1px;opacity:0;pointer-events:none';
  source.value = text;
  source.addEventListener('copy', event => {
    if (!event.clipboardData) return;
    // Use the original text, including line endings normalised by textarea.value.
    event.clipboardData.setData('text/plain', text);
    event.preventDefault();
  });
  try {
    parent.append(source);
    source.focus({ preventScroll: true });
    source.select();
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    source.remove();
    if (active?.isConnected) active.focus({ preventScroll: true });
  }
}
