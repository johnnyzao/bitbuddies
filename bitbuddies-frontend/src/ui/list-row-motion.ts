const arrival = 'bb-list-arrival';

export function enterListRow(row: HTMLElement): void {
  const lifecycle = new AbortController();
  const clear = (event: AnimationEvent) => {
    if (event.target !== row || event.animationName !== arrival) return;
    row.classList.remove('bb-row-arriving');
    lifecycle.abort();
  };
  row.addEventListener('animationend', clear, { signal: lifecycle.signal });
  row.addEventListener('animationcancel', clear, { signal: lifecycle.signal });
  row.classList.add('bb-row-arriving');
}

export function retireListRow(row: HTMLElement, remove: () => void): void {
  if (!row.isConnected || typeof row.animate !== 'function') {
    remove();
    return;
  }
  row.classList.remove('bb-row-arriving');
  row.inert = true;
  row.style.overflow = 'clip';
  const style = getComputedStyle(row);
  const zero = '0px';
  const effect = row.animate({
    blockSize: [style.blockSize, zero],
    minBlockSize: [zero, zero],
    marginBlockStart: [style.marginBlockStart, zero],
    marginBlockEnd: [style.marginBlockEnd, zero],
    paddingBlockStart: [style.paddingBlockStart, zero],
    paddingBlockEnd: [style.paddingBlockEnd, zero],
    opacity: [style.opacity, '0', '0'],
    translate: ['0 0', '0 4px'],
  }, { duration: 220, easing: 'cubic-bezier(.24,.78,.28,1)', fill: 'forwards' });
  void effect.finished.then(remove, remove);
}
