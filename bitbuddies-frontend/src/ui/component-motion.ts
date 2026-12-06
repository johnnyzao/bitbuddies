export const componentMotion = Object.freeze({ menuEnter: 170, menuExit: 110, loadingDelay: 120, segment: 150, rangeCommit: 105, progress: 230 });

/** Adds the R07 moving plate to an existing radio group. Call the result after updating aria-checked. */
export function attachSegmentedMotion(group: HTMLElement, lifetime?: AbortSignal): () => void {
  group.classList.add('bb-r07-seg');
  if (typeof group.querySelector !== 'function') return () => {};
  const choices = () => [...group.querySelectorAll<HTMLButtonElement>(':scope > button[role="radio"]')];
  let previous: HTMLButtonElement | undefined;
  const sync = (force = false) => {
    const buttons = choices();
    const selected = buttons.find(button => button.getAttribute('aria-checked') === 'true');
    if (!selected || (previous === selected && !force)) return;
    for (const button of buttons) button.tabIndex = button === selected ? 0 : -1;
    if (!selected.offsetWidth || !selected.offsetHeight) return;
    previous = selected;
    group.style.setProperty('--bb-r07-plate-x', `${selected.offsetLeft}px`);
    group.style.setProperty('--bb-r07-plate-y', `${selected.offsetTop}px`);
    group.style.setProperty('--bb-r07-plate-w', `${selected.offsetWidth}px`);
    group.style.setProperty('--bb-r07-plate-h', `${selected.offsetHeight}px`);
    group.style.setProperty('--bb-r07-plate-time', `${componentMotion.segment}ms`);
    group.dataset.r07Plate = 'true';
  };
  if (typeof ResizeObserver === 'function') {
    const observer = new ResizeObserver(() => sync(true));
    observer.observe(group);
    for (const button of choices()) observer.observe(button);
    lifetime?.addEventListener('abort', () => observer.disconnect(), { once: true });
  }
  group.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const options = choices().filter(button => !button.disabled && !button.hidden);
    const index = options.findIndex(button => button === event.target);
    const next = radioKeyIndex(index, options.length, event.key);
    if (next === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    options[next].click();
    options[next].focus({ preventScroll: true });
  });
  sync();
  return () => sync();
}

export function radioKeyIndex(index: number, size: number, key: string): number | undefined {
  if (size === 0 || index < 0 || index >= size) return undefined;
  switch (key) {
    case 'Home': return 0;
    case 'End': return size - 1;
    case 'ArrowLeft':
    case 'ArrowUp': return (index + size - 1) % size;
    case 'ArrowRight':
    case 'ArrowDown': return (index + 1) % size;
  }
}

export function rangePercent(value: number, min: number, max: number): number {
  return max > min && Number.isFinite(value) ? Math.min(100, Math.max(0, 100 * (value - min) / (max - min))) : 0;
}

/** Native range semantics and tracking stay with the browser. The effect lands on the readout only. */
export function attachRangeMotion(input: HTMLInputElement, readout: HTMLElement, chart = false): () => void {
  input.classList.add(chart ? 'bb-r07-range-chart' : 'bb-r07-range');
  let animation: Animation | undefined;
  let lastPercent = -1;
  const sync = () => {
    if (chart) return;
    const percent = rangePercent(Number(input.value), Number(input.min || 0), Number(input.max || 100));
    if (percent === lastPercent) return;
    lastPercent = percent;
    input.style.setProperty('--bb-r07-range-p', `${percent}%`);
  };
  input.addEventListener('input', sync);
  input.addEventListener('change', () => {
    animation?.cancel();
    animation = readout.animate?.([
      { transform: 'scale(1)' }, { transform: 'scale(1.08)' }, { transform: 'scale(1)' },
    ], { duration: componentMotion.rangeCommit, easing: 'cubic-bezier(.16,1,.3,1)' });
  });
  sync();
  return sync;
}

export function taskBarProgress(done: number, total: number, inProgress: number) {
  const count = Number.isFinite(total) ? Math.max(0, total) : 0;
  const completed = Number.isFinite(done) ? Math.min(count, Math.max(0, done)) : 0;
  const working = Number.isFinite(inProgress) ? Math.max(0, inProgress) : 0;
  return {
    total: count, completed, empty: count === 0, complete: count > 0 && completed === count,
    confirmed: Math.round(rangePercent(completed, 0, count)),
    withInProgress: Math.round(rangePercent(completed + working, 0, count)),
  };
}

export function styleNativeSelect(select: HTMLSelectElement): void {
  select.classList.add('bb-native-select');
  let motion: Animation | undefined;
  select.addEventListener('change', () => {
    motion?.cancel();
    motion = select.animate([
      { boxShadow: 'inset 0 -2px var(--bitbuddies-color-focus)' }, { boxShadow: 'inset 0 0 transparent' },
    ], { duration: 135, easing: 'ease-out' });
  });
}

export function scrollbarGeometry(height: number, content: number, track: number, position: number) {
  const range = Math.max(0, content - height);
  const thumb = range ? Math.min(track, Math.max(28, track * height / content)) : track;
  const travel = Math.max(0, track - thumb);
  const fraction = range ? Math.max(0, Math.min(1, position / range)) : 0;
  return { range, thumb, travel, fraction };
}

export function attachScrollbar(viewport: HTMLElement, label: string, lifetime?: AbortSignal) {
  viewport.classList.add('bb-scroll__viewport');
  if (!viewport.hasAttribute('tabindex')) viewport.tabIndex = -1;
  const frame = document.createElement('div');
  frame.className = 'bb-scroll';
  const rail = document.createElement('div');
  rail.className = 'bb-scroll__rail';
  rail.hidden = true;
  const thumb = document.createElement('div');
  thumb.className = 'bb-scroll__thumb';
  thumb.tabIndex = 0;
  thumb.setAttribute('role', 'scrollbar');
  thumb.setAttribute('aria-label', label);
  thumb.setAttribute('aria-orientation', 'vertical');
  if (viewport.id) thumb.setAttribute('aria-controls', viewport.id);
  thumb.setAttribute('aria-valuemin', '0');
  thumb.setAttribute('aria-valuemax', '100');
  const face = document.createElement('span');
  face.className = 'bb-scroll__face';
  face.setAttribute('aria-hidden', 'true');
  thumb.append(face);
  rail.append(thumb);
  frame.append(viewport, rail);
  const listeners = new AbortController();
  const { signal } = listeners;
  let geometry = scrollbarGeometry(0, 0, 0, 0);
  let drag: { id: number; y: number; start: number; range: number; travel: number } | undefined;

  function release(id: number) {
    if (drag?.id !== id) return;
    drag = undefined;
    delete thumb.dataset.grabbed;
    if (thumb.hasPointerCapture(id)) thumb.releasePointerCapture(id);
  }

  function sync() {
    const overflow = viewport.clientHeight > 0 && viewport.scrollHeight > viewport.clientHeight;
    if (!overflow && drag) release(drag.id);
    if (!overflow && document.activeElement === thumb) viewport.focus({ preventScroll: true });
    rail.hidden = !overflow;
    geometry = scrollbarGeometry(viewport.clientHeight, viewport.scrollHeight, rail.clientHeight, viewport.scrollTop);
    thumb.style.height = `${geometry.thumb}px`;
    thumb.style.transform = `translateY(${geometry.travel * geometry.fraction}px)`;
    thumb.setAttribute('aria-valuenow', String(Math.round(100 * geometry.fraction)));
  }
  const setPosition = (position: number) => { viewport.scrollTop = position; sync(); };
  const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(sync) : undefined;
  observer?.observe(viewport);
  for (const child of viewport.children) observer?.observe(child);
  const mutations = typeof MutationObserver !== 'undefined' ? new MutationObserver(sync) : undefined;
  mutations?.observe(viewport, { childList: true, subtree: true });
  viewport.addEventListener('scroll', sync, { passive: true, signal });
  thumb.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0 || !geometry.travel) return;
    event.preventDefault();
    thumb.focus({ preventScroll: true });
    thumb.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, y: event.clientY, start: viewport.scrollTop, range: geometry.range, travel: geometry.travel };
    thumb.dataset.grabbed = 'true';
  }, { signal });
  thumb.addEventListener('pointermove', (event) => {
    if (drag?.id === event.pointerId) setPosition(drag.start + (event.clientY - drag.y) * drag.range / drag.travel);
  }, { signal });
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    thumb.addEventListener(event, (e) => release(e.pointerId), { signal });
  }
  rail.addEventListener('pointerdown', (event) => {
    if (thumb.contains(event.target as Node) || event.button !== 0) return;
    event.preventDefault();
    const direction = event.clientY < thumb.getBoundingClientRect().top ? -1 : 1;
    setPosition(viewport.scrollTop + direction * viewport.clientHeight * .85);
    thumb.focus({ preventScroll: true });
  }, { signal });
  thumb.addEventListener('keydown', (event) => {
    const now = viewport.scrollTop;
    const page = viewport.clientHeight * .85;
    const positions = { ArrowUp: now - 40, ArrowDown: now + 40, PageUp: now - page, PageDown: now + page, Home: 0, End: geometry.range };
    if (!Object.hasOwn(positions, event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    setPosition(positions[event.key as keyof typeof positions]);
  }, { signal });
  const dispose = () => { if (drag) release(drag.id); observer?.disconnect(); mutations?.disconnect(); listeners.abort(); };
  lifetime?.addEventListener('abort', dispose, { once: true });
  return { el: frame, sync, dispose };
}

export interface ChoiceOption { value: string; label: string; disabled?: boolean }
export type ChoicePlacement = 'down' | 'up';
export interface ChoiceMenuOptions { placement?: ChoicePlacement; stableSize?: boolean }

export class ChoiceMenu {
  readonly el = document.createElement('div');
  readonly trigger = document.createElement('button');
  readonly menu = document.createElement('div');
  private readonly valueLabel = document.createElement('span');
  private readonly placement: ChoicePlacement;
  private readonly stableSize: boolean;
  private options: ChoiceOption[] = [];
  private items: HTMLButtonElement[] = [];
  private currentValue = '';
  private disabled = false;
  private outside?: AbortController;
  private animation?: Animation;
  private open = false;

  constructor(
    id: string,
    label: string,
    options: ChoiceOption[],
    private readonly onChange: (value: string) => void,
    config?: ChoiceMenuOptions,
  ) {
    this.placement = config?.placement ?? 'down';
    this.stableSize = config?.stableSize ?? false;
    this.el.className = 'bb-choice';
    this.el.setAttribute('data-placement', this.placement);
    this.trigger.type = 'button';
    this.trigger.className = 'bb-choice__trigger bb-press';
    this.trigger.setAttribute('aria-haspopup', 'menu');
    this.trigger.setAttribute('aria-controls', id);
    this.trigger.setAttribute('aria-expanded', 'false');
    this.trigger.setAttribute('aria-label', label);
    this.valueLabel.className = 'bb-choice__value';
    this.valueLabel.id = `${id}-value`;
    this.trigger.setAttribute('aria-describedby', this.valueLabel.id);
    const chevron = document.createElement('span');
    chevron.className = 'bb-choice__chevron';
    chevron.setAttribute('aria-hidden', 'true');
    this.trigger.append(this.valueLabel, chevron);
    this.menu.id = id;
    this.menu.className = 'bb-choice__menu';
    this.menu.setAttribute('data-placement', this.placement);
    this.menu.setAttribute('role', 'menu');
    this.menu.setAttribute('aria-label', label);
    this.menu.hidden = true;
    this.el.append(this.trigger, this.menu);
    this.setOptions(options);
    this.trigger.addEventListener('click', () => {
      if (this.trigger.disabled) return;
      if (this.open) this.dismiss(true);
      else this.show('selected');
    });
    this.el.addEventListener('focusout', event => {
      if (event.relatedTarget instanceof Node && this.el.contains(event.relatedTarget)) return;
      queueMicrotask(() => { if (!this.el.contains(document.activeElement)) this.dismiss(); });
    });
    this.el.addEventListener('keydown', (event) => this.keydown(event));
  }

  get isOpen(): boolean {
    return this.open;
  }

  get value(): string {
    return this.currentValue;
  }

  setOptions(options: ChoiceOption[], value?: string): void {
    this.options = options.map((option) => ({ ...option }));
    this.items = this.options.map((option) => {
      const item = document.createElement('button');
      item.type = 'button';
      item.tabIndex = -1;
      item.className = 'bb-choice__item';
      item.textContent = option.label;
      item.disabled = !!option.disabled;
      item.setAttribute('role', 'menuitemradio');
      item.setAttribute('aria-checked', 'false');
      item.addEventListener('click', () => {
        if (option.disabled) return;
        this.setValue(option.value);
        this.dismiss(true);
        this.onChange(option.value);
      });
      return item;
    });
    if (typeof this.menu.replaceChildren === 'function') {
      this.menu.replaceChildren(...this.items);
    } else {
      this.menu.textContent = '';
      this.menu.append(...this.items);
    }
    const candidate = value ?? this.currentValue;
    const match = this.options.find((option) => !option.disabled && option.value === candidate)
      ?? this.options.find((option) => !option.disabled);
    if (match) {
      this.setValue(match.value);
    } else {
      this.currentValue = '';
      this.valueLabel.textContent = this.options[0]?.label ?? '';
    }
    this.syncDisabled();
  }

  setDisabled(disabled: boolean): void {
    this.disabled = disabled;
    this.syncDisabled();
  }

  setValue(value: string): void {
    const index = this.options.findIndex((option) => option.value === value);
    if (index < 0 || this.options[index].disabled) return;
    this.currentValue = value;
    this.items.forEach((item, i) => item.setAttribute('aria-checked', String(i === index)));
    this.valueLabel.textContent = this.options[index].label;
  }

  close(restore = false, immediate = false): boolean {
    return this.dismiss(restore, immediate);
  }

  dismiss(restore = false, immediate = false): boolean {
    if (!this.open && !immediate) return false;
    const wasOpen = this.open;
    this.open = false;
    this.outside?.abort();
    this.trigger.setAttribute('aria-expanded', 'false');
    if (restore) this.trigger.focus({ preventScroll: true });
    this.menu.inert = true;
    if (immediate) {
      this.animation?.cancel();
      this.animation = undefined;
      this.menu.hidden = true;
      this.resetPosition();
    } else {
      this.animate(false);
    }
    return wasOpen;
  }

  private syncDisabled(): void {
    const hasEnabled = this.options.some((option) => !option.disabled);
    this.trigger.disabled = this.disabled || !hasEnabled;
    if (this.trigger.disabled && this.open) this.dismiss(false, true);
  }

  private positionMenu(): ChoicePlacement {
    if (typeof window === 'undefined' || typeof this.trigger.getBoundingClientRect !== 'function') {
      return this.placement;
    }
    const rect = this.trigger.getBoundingClientRect();
    if (!rect.width && !rect.height) return this.placement;
    const margin = 8;
    const gap = 4;
    const spaceBelow = window.innerHeight - rect.bottom - margin - gap;
    const spaceAbove = rect.top - margin - gap;
    const direction: ChoicePlacement = this.placement === 'up'
      ? (spaceAbove >= 120 || spaceAbove >= spaceBelow ? 'up' : 'down')
      : (spaceBelow >= 120 || spaceBelow >= spaceAbove ? 'down' : 'up');
    const available = Math.max(96, Math.min(window.innerHeight * 0.45, 288, direction === 'up' ? spaceAbove : spaceBelow));
    const style = this.menu.style;
    style.position = 'fixed';
    style.minWidth = `${Math.round(rect.width)}px`;
    style.maxWidth = `${Math.max(Math.round(rect.width), Math.min(360, window.innerWidth - margin * 2))}px`;
    style.maxHeight = `${Math.round(available)}px`;
    style.right = 'auto';
    if (direction === 'up') {
      style.top = 'auto';
      style.bottom = `${Math.round(window.innerHeight - rect.top + gap)}px`;
      style.transformOrigin = 'bottom left';
    } else {
      style.bottom = 'auto';
      style.top = `${Math.round(rect.bottom + gap)}px`;
      style.transformOrigin = 'top left';
    }
    const menuWidth = this.menu.offsetWidth || rect.width;
    const left = Math.max(margin, Math.min(rect.left, window.innerWidth - margin - menuWidth));
    style.left = `${Math.round(left)}px`;
    this.menu.setAttribute('data-placement', direction);
    return direction;
  }

  private resetPosition(): void {
    const style = this.menu.style;
    if (style) {
      style.position = '';
      style.top = '';
      style.bottom = '';
      style.left = '';
      style.right = '';
      style.minWidth = '';
      style.maxWidth = '';
      style.maxHeight = '';
      style.transformOrigin = '';
    }
    this.menu.setAttribute('data-placement', this.placement);
  }

  private show(where: 'first' | 'last' | 'selected') {
    if (this.trigger.disabled) return;
    this.open = true;
    this.outside?.abort();
    this.outside = new AbortController();
    const { signal } = this.outside;
    document.addEventListener('pointerdown', (event) => {
      if (!this.el.contains(event.target as Node)) this.dismiss();
    }, { signal });
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      this.dismiss(true);
    }, { capture: true, signal });
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', () => this.positionMenu(), { signal });
      window.addEventListener('scroll', (event) => {
        if (!this.menu.contains(event.target as Node)) this.positionMenu();
      }, { capture: true, passive: true, signal });
    }
    this.trigger.setAttribute('aria-expanded', 'true');
    this.menu.hidden = false;
    this.menu.inert = false;
    const direction = this.positionMenu();
    this.animate(true, direction);
    const enabled = this.items.filter((item) => !item.disabled);
    const focus = where === 'first' ? enabled[0] : where === 'last' ? enabled.at(-1) : enabled.find((item) => item.getAttribute('aria-checked') === 'true') ?? enabled[0];
    focus?.focus({ preventScroll: true });
  }

  private animate(open: boolean, direction: ChoicePlacement = this.menu.getAttribute('data-placement') === 'up' ? 'up' : 'down') {
    this.animation?.cancel();
    if (typeof this.menu.animate !== 'function') {
      this.menu.hidden = !this.open;
      if (!this.open) this.resetPosition();
      return;
    }
    const sign = direction === 'up' ? -1 : 1;
    const settled = { opacity: 1, transform: 'translateY(0)' };
    const animation = this.menu.animate(open ? [
      { opacity: 0, transform: `translateY(${-5 * sign}px)${this.stableSize ? '' : ' scale(.98)'}` },
      { opacity: 1, transform: `translateY(${1 * sign}px)`, offset: .67 }, settled,
    ] : [settled, { opacity: 0, transform: `translateY(${-3 * sign}px)${this.stableSize ? '' : ' scale(.99)'}` }], {
      duration: open ? componentMotion.menuEnter : componentMotion.menuExit, easing: 'linear', fill: 'both',
    });
    this.animation = animation;
    animation.onfinish = () => {
      if (this.animation !== animation) return;
      this.menu.hidden = !this.open;
      if (!this.open) this.resetPosition();
      animation.cancel();
      this.animation = undefined;
    };
  }

  private keydown(event: KeyboardEvent) {
    const { key } = event;
    if (event.target === this.trigger && (key === 'ArrowDown' || key === 'ArrowUp')) {
      event.preventDefault();
      event.stopPropagation();
      this.show(key === 'ArrowUp' ? 'last' : 'first');
      return;
    }
    if (!this.open) return;
    if (key === 'Escape') {
      event.preventDefault(); event.stopPropagation(); this.dismiss(true); return;
    }
    const enabled = this.items.filter((item) => !item.disabled);
    const index = enabled.indexOf(event.target as HTMLButtonElement);
    if (index < 0) return;
    const next = key === 'Home' ? 0 : key === 'End' ? enabled.length - 1 : key === 'ArrowDown' ? (index + 1) % enabled.length : key === 'ArrowUp' ? (index + enabled.length - 1) % enabled.length : -1;
    if (next < 0) return;
    event.preventDefault(); event.stopPropagation();
    enabled[next].focus({ preventScroll: true });
  }
}
