// Official BitBuddies auto-hiding integrated scrollbar (.bb-scroll) controller.

export function scrollbarGeometry(height, content, track, position) {
  const range = Math.max(0, content - height);
  const thumb = range ? Math.min(track, Math.max(28, (track * height) / content)) : track;
  const travel = Math.max(0, track - thumb);
  const fraction = range ? Math.max(0, Math.min(1, position / range)) : 0;
  return { range, thumb, travel, fraction };
}

export function attachAutoHideScrollbar(viewport, frame, rail, thumb, opts = {}) {
  if (!viewport || !frame || !rail || !thumb) return { sync: () => {}, dispose: () => {} };

  const proximityPx = opts.proximityPx ?? 48;
  const hideDelayMs = opts.hideDelayMs ?? 900;
  const listeners = new AbortController();
  const { signal } = listeners;

  let geometry = scrollbarGeometry(0, 0, 0, 0);
  let drag = null;
  let nearEdge = false;
  let scrolling = false;
  let thumbFocused = false;
  let hideTimer = 0;

  function refreshVisibility(overflow) {
    const visible = Boolean(overflow && (nearEdge || scrolling || drag || thumbFocused));
    rail.classList.toggle('is-visible', visible);
  }

  function scheduleScrollHide() {
    scrolling = true;
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      scrolling = false;
      const overflow = viewport.clientHeight > 0 && viewport.scrollHeight > viewport.clientHeight + 1;
      refreshVisibility(overflow);
    }, hideDelayMs);
  }

  function sync() {
    const overflow = viewport.clientHeight > 0 && viewport.scrollHeight > viewport.clientHeight + 1;
    if (!overflow && drag) release(drag.id);
    rail.hidden = !overflow;
    if (!overflow) {
      rail.classList.remove('is-visible');
      return;
    }
    geometry = scrollbarGeometry(
      viewport.clientHeight,
      viewport.scrollHeight,
      rail.clientHeight,
      viewport.scrollTop,
    );
    thumb.style.height = `${Math.round(geometry.thumb)}px`;
    thumb.style.transform = `translateY(${Math.round(geometry.travel * geometry.fraction)}px)`;
    thumb.setAttribute('aria-valuenow', String(Math.round(100 * geometry.fraction)));
    refreshVisibility(overflow);
  }

  function setPosition(pos) {
    const prevBehavior = viewport.style.scrollBehavior;
    viewport.style.scrollBehavior = 'auto';
    viewport.scrollTop = Math.max(0, Math.min(geometry.range, pos));
    viewport.style.scrollBehavior = prevBehavior;
    sync();
  }

  function release(pointerId) {
    if (!drag || drag.id !== pointerId) return;
    drag = null;
    delete thumb.dataset.grabbed;
    viewport.style.scrollBehavior = '';
    if (thumb.hasPointerCapture?.(pointerId)) {
      thumb.releasePointerCapture(pointerId);
    }
    scheduleScrollHide();
    sync();
  }

  // Right-edge proximity detection (~48px) and hover over the rail
  frame.addEventListener('pointermove', (event) => {
    const rect = frame.getBoundingClientRect();
    const distFromRight = rect.right - event.clientX;
    const insideY = event.clientY >= rect.top && event.clientY <= rect.bottom;
    const nextNear = insideY && ((distFromRight >= -4 && distFromRight <= proximityPx) || rail.contains(event.target));
    if (nextNear !== nearEdge) {
      nearEdge = nextNear;
      sync();
    }
  }, { passive: true, signal });

  frame.addEventListener('pointerleave', () => {
    if (nearEdge) {
      nearEdge = false;
      sync();
    }
  }, { passive: true, signal });

  rail.addEventListener('pointerenter', () => {
    nearEdge = true;
    sync();
  }, { passive: true, signal });

  // Active scroll reveal + 900ms fade-out
  viewport.addEventListener('scroll', () => {
    scheduleScrollHide();
    sync();
  }, { passive: true, signal });

  viewport.addEventListener('wheel', () => {
    scheduleScrollHide();
    sync();
  }, { passive: true, signal });

  // Vertical thumb drag
  thumb.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0 || !geometry.travel) return;
    event.preventDefault();
    event.stopPropagation();
    thumb.focus({ preventScroll: true });
    thumb.setPointerCapture?.(event.pointerId);
    drag = {
      id: event.pointerId,
      y: event.clientY,
      start: viewport.scrollTop,
      range: geometry.range,
      travel: geometry.travel,
    };
    thumb.dataset.grabbed = 'true';
    viewport.style.scrollBehavior = 'auto';
    sync();
  }, { signal });

  thumb.addEventListener('pointermove', (event) => {
    if (!drag || drag.id !== event.pointerId) return;
    const delta = ((event.clientY - drag.y) * drag.range) / drag.travel;
    viewport.scrollTop = Math.max(0, Math.min(drag.range, drag.start + delta));
    sync();
  }, { signal });

  for (const evName of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    thumb.addEventListener(evName, (event) => release(event.pointerId), { signal });
  }

  // Click anywhere on rail to jump directly
  rail.addEventListener('pointerdown', (event) => {
    if (thumb.contains(event.target) || event.button !== 0) return;
    event.preventDefault();
    const railRect = rail.getBoundingClientRect();
    const targetThumbTop = event.clientY - railRect.top - geometry.thumb / 2;
    const frac = geometry.travel > 0 ? Math.max(0, Math.min(1, targetThumbTop / geometry.travel)) : 0;
    setPosition(frac * geometry.range);
    scheduleScrollHide();
    thumb.focus({ preventScroll: true });
  }, { signal });

  // Keyboard accessibility
  thumb.addEventListener('focus', () => {
    thumbFocused = true;
    sync();
  }, { signal });

  thumb.addEventListener('blur', () => {
    thumbFocused = false;
    sync();
  }, { signal });

  thumb.addEventListener('keydown', (event) => {
    const now = viewport.scrollTop;
    const page = viewport.clientHeight * 0.85;
    const positions = {
      ArrowUp: now - 48,
      ArrowDown: now + 48,
      PageUp: now - page,
      PageDown: now + page,
      Home: 0,
      End: geometry.range,
    };
    if (!Object.hasOwn(positions, event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    scheduleScrollHide();
    setPosition(positions[event.key]);
  }, { signal });

  const resizeObs = typeof ResizeObserver === 'function' ? new ResizeObserver(sync) : null;
  resizeObs?.observe(viewport);
  for (const child of viewport.children) resizeObs?.observe(child);

  const mutObs = typeof MutationObserver === 'function' ? new MutationObserver(sync) : null;
  mutObs?.observe(viewport, { childList: true, subtree: true });

  window.addEventListener('resize', sync, { passive: true, signal });
  requestAnimationFrame(sync);

  return {
    sync,
    dispose: () => {
      clearTimeout(hideTimer);
      if (drag) release(drag.id);
      resizeObs?.disconnect();
      mutObs?.disconnect();
      listeners.abort();
    },
  };
}
