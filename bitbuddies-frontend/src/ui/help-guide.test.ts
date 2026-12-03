import { afterEach, expect, it, vi } from 'vitest';
import { HelpAnchor } from './help-guide';
import { officeElements } from './test-support/office-elements';

afterEach(() => vi.unstubAllGlobals());

it('moves focus only to the last requested topic and stops spotlighting when the dialog closes', () => {
  const { document, frame } = officeElements();
  const dialog = document.createElement('dialog');
  document.body.append(dialog);
  dialog.showModal();
  const section = () => {
    const root = document.createElement('section');
    const heading = document.createElement('h3');
    root.append(heading);
    const scrollIntoView = vi.fn();
    const cancel = vi.fn();
    Object.assign(root, { scrollIntoView, animate: () => ({ cancel }) });
    dialog.append(root);
    return { root: root as unknown as HTMLElement, heading, scrollIntoView, cancel };
  };
  const usage = section();
  const codex = section();
  const anchor = new HelpAnchor();
  const panel = dialog as unknown as HTMLDialogElement;
  anchor.show(panel, usage.root);
  anchor.show(panel, codex.root);
  frame(16);
  expect(usage.scrollIntoView).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(codex.heading);
  expect(codex.scrollIntoView).toHaveBeenCalledOnce();
  anchor.show(panel, usage.root);
  dialog.close();
  frame(16);
  expect(codex.cancel).toHaveBeenCalledOnce();
  expect(usage.scrollIntoView).not.toHaveBeenCalled();
});
