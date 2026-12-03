(() => {
  'use strict';

  const { timing, studies, menuOpen, menuClose, menuKeyframes, menuTransform, frameAt, scrollGeometry, dragPosition } = globalThis.BitBuddiesMotionStudy;
  const byId = (id) => document.getElementById(id);
  const root = document.documentElement;
  const pressed = (element, value) => element.setAttribute('aria-pressed', String(value));
  const make = (tag, className = '', text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  for (const [name, value] of Object.entries(timing)) root.style.setProperty(`--${name}`, `${value}ms`);

  const sessions = [
    { title: 'Arquivo das Marés', agents: [
      ['arco', 'Arco', 'Inventário', 'working'],
      ['lume', 'Lume', 'Subagente · Revisão', 'waiting', 'arco'],
      ['latina', 'Latina', 'Documentação', 'done'],
      ['dobra', 'Dobra', 'Catálogo', 'working'],
      ['bica', 'Bica', 'Referências', 'idle'],
      ['vela', 'Vela', 'Validação', 'done'],
    ] },
    { title: 'Oficina da Cal', agents: [
      ['austral', 'Austral', 'Plantas', 'working'],
      ['brisa', 'Brisa', 'Subagente · Análise', 'idle', 'austral'],
      ['sal', 'Sal', 'Verificação', 'waiting'],
      ['norte', 'Norte', 'Oficina', 'working'],
      ['farol', 'Farol', 'Entrega', 'done'],
    ] },
  ];
  const statusLabels = { working: 'A trabalhar', waiting: 'À espera de resposta', done: 'Concluída', idle: 'Disponível' };
  const statusLine = byId('dock-status');
  const list = byId('dock-list');
  const projectNodes = [];

  for (const [index, project] of sessions.entries()) {
    const section = make('section', 'project');
    const title = make('h3', '', project.title);
    title.id = `project-${index}`;
    section.setAttribute('aria-labelledby', title.id);
    const items = make('ol');
    const rows = new Map();
    for (const [id, name, job, state, parent] of project.agents) {
      const row = make('li');
      row.dataset.session = id;
      row.dataset.state = state;
      if (parent) row.dataset.parent = parent;
      const initial = make('span', 'initial', name.slice(0, 2).toUpperCase());
      initial.setAttribute('aria-hidden', 'true');
      const label = make('div', 'session-name', name);
      label.append(make('small', '', job));
      const stateLabel = make('span', 'session-state', statusLabels[state]);
      stateLabel.dataset.state = state;
      row.append(initial, label, stateLabel);
      items.append(row);
      rows.set(id, row);
    }
    section.append(title, items);
    list.append(section);
    projectNodes.push({ section, rows });
  }

  const viewport = byId('dock-viewport');
  const thumb = byId('dock-thumb');
  const rail = byId('dock-rail');
  byId('scroll-frame').dataset.custom = 'true';
  let geometry;
  let drag = null;

  function releaseDrag(pointerId) {
    if (!drag || drag.id !== pointerId) return;
    drag = null;
    delete thumb.dataset.grabbed;
    if (thumb.hasPointerCapture(pointerId)) thumb.releasePointerCapture(pointerId);
  }

  function syncScroll() {
    const hasOverflow = viewport.scrollHeight > viewport.clientHeight;
    if (!hasOverflow && document.activeElement === thumb) viewport.focus({ preventScroll: true });
    if (!hasOverflow && drag) releaseDrag(drag.id);
    rail.hidden = !hasOverflow;
    geometry = scrollGeometry(viewport.clientHeight, viewport.scrollHeight, rail.clientHeight, viewport.scrollTop);
    thumb.style.height = `${geometry.height}px`;
    thumb.style.transform = `translateY(${geometry.top}px)`;
    thumb.setAttribute('aria-valuenow', String(Math.round(100 * geometry.fraction)));
  }

  function setScroll(position) {
    viewport.scrollTop = position;
    syncScroll();
  }

  const observer = new ResizeObserver(syncScroll);
  observer.observe(viewport);
  observer.observe(list);
  observer.observe(rail);
  viewport.addEventListener('scroll', syncScroll, { passive: true });
  thumb.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0 || !geometry.travel) return;
    event.preventDefault();
    thumb.focus({ preventScroll: true });
    thumb.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, y: event.clientY, start: viewport.scrollTop, geometry };
    thumb.dataset.grabbed = 'true';
  });
  thumb.addEventListener('pointermove', (event) => {
    if (!drag || drag.id !== event.pointerId) return;
    setScroll(dragPosition(drag.start, event.clientY - drag.y, drag.geometry));
  });
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    thumb.addEventListener(event, (e) => releaseDrag(e.pointerId));
  }
  rail.addEventListener('pointerdown', (event) => {
    if (thumb.contains(event.target) || event.button !== 0) return;
    event.preventDefault();
    const direction = event.clientY < thumb.getBoundingClientRect().top ? -1 : 1;
    setScroll(viewport.scrollTop + direction * viewport.clientHeight * .85);
    thumb.focus({ preventScroll: true });
  });
  thumb.addEventListener('keydown', (event) => {
    const now = viewport.scrollTop;
    const page = viewport.clientHeight * .85;
    const positions = { ArrowUp: now - 40, ArrowDown: now + 40, PageUp: now - page, PageDown: now + page, Home: 0, End: geometry.range };
    if (!Object.hasOwn(positions, event.key)) return;
    event.preventDefault();
    setScroll(positions[event.key]);
  });

  const anchor = byId('filter-anchor');
  const trigger = byId('filter-trigger');
  const menu = byId('session-filter');
  const options = [...menu.querySelectorAll('button:not(:disabled)')];
  const filterLabel = byId('filter-label');
  let menuActive = false;
  let menuAnimation = null;

  function cancelMenuAnimation() {
    if (!menuAnimation) return;
    const animation = menuAnimation;
    menuAnimation = null;
    animation.cancel();
  }

  function animateMenu(open) {
    cancelMenuAnimation();
    if (open) menu.hidden = false;
    if (!menu.animate) {
      menu.hidden = !open;
      return;
    }
    const animation = menu.animate(menuKeyframes(open ? menuOpen : menuClose), {
      duration: open ? timing.menuIn : timing.menuOut, easing: 'linear', fill: 'both',
    });
    menuAnimation = animation;
    animation.onfinish = () => {
      if (menuAnimation !== animation) return;
      menu.hidden = !menuActive;
      cancelMenuAnimation();
    };
  }

  function openMenu(where) {
    menuActive = true;
    trigger.setAttribute('aria-expanded', 'true');
    menu.inert = false;
    animateMenu(true);
    const option = where === 'last' ? options.at(-1) : where === 'first' ? options[0] : options.find((item) => item.getAttribute('aria-checked') === 'true');
    option.focus({ preventScroll: true });
  }

  function closeMenu(returnFocus) {
    if (!menuActive) return;
    menuActive = false;
    trigger.setAttribute('aria-expanded', 'false');
    if (returnFocus) trigger.focus({ preventScroll: true });
    menu.inert = true;
    animateMenu(false);
  }

  trigger.addEventListener('click', () => menuActive ? closeMenu(true) : openMenu('selected'));
  trigger.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    openMenu(event.key === 'ArrowUp' ? 'last' : 'first');
  });
  anchor.addEventListener('keydown', (event) => {
    if (!menuActive) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closeMenu(true);
      return;
    }
    const index = options.indexOf(event.target);
    if (index < 0) return;
    const move = { ArrowUp: (index + options.length - 1) % options.length, ArrowDown: (index + 1) % options.length, Home: 0, End: options.length - 1 };
    if (!Object.hasOwn(move, event.key)) return;
    event.preventDefault();
    options[move[event.key]].focus({ preventScroll: true });
  });
  anchor.addEventListener('focusout', () => queueMicrotask(() => {
    if (!anchor.contains(document.activeElement)) closeMenu(false);
  }));
  document.addEventListener('pointerdown', (event) => {
    if (!anchor.contains(event.target)) closeMenu(false);
  });

  function filterSessions(filter) {
    let matches = 0;
    for (const { section, rows } of projectNodes) {
      const visible = new Set();
      for (const [id, row] of rows) {
        if (filter !== 'all' && row.dataset.state !== filter) continue;
        matches++;
        visible.add(id);
        if (row.dataset.parent) visible.add(row.dataset.parent);
      }
      section.hidden = !visible.size;
      for (const [id, row] of rows) row.hidden = !visible.has(id);
    }
    setScroll(0);
    statusLine.textContent = `${matches} sessões de exemplo correspondem ao filtro.`;
  }

  for (const option of options) {
    option.addEventListener('click', () => {
      for (const item of options) item.setAttribute('aria-checked', String(option === item));
      filterLabel.textContent = option.firstElementChild.textContent;
      filterSessions(option.dataset.filter);
      closeMenu(true);
    });
  }

  const pin = byId('pin-toggle');
  pin.addEventListener('click', () => {
    const on = pin.getAttribute('aria-pressed') !== 'true';
    pressed(pin, on);
    statusLine.textContent = on ? 'Doca fixada nesta demonstração.' : 'Doca deixou de estar fixada.';
  });
  const notice = byId('notice-action');
  let noticeRead = false;
  notice.addEventListener('click', () => {
    noticeRead = !noticeRead;
    byId('notice-mark').textContent = noticeRead ? '✓' : '!';
    byId('notice-title').textContent = noticeRead ? 'Aviso lido' : 'Aviso por ler';
    notice.textContent = noticeRead ? 'Repor aviso' : 'Marcar como lido';
    statusLine.textContent = noticeRead ? 'Aviso marcado como lido. O estado da sessão mantém-se.' : 'Aviso de exemplo reposto.';
  });

  for (const button of [trigger, pin, notice]) {
    button.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') button.dataset.keyPressed = 'true';
    });
    const clear = () => delete button.dataset.keyPressed;
    button.addEventListener('keyup', clear);
    button.addEventListener('blur', clear);
  }

  const seek = byId('seek');
  const steps = byId('phase-steps');
  const timeOutput = byId('time');
  const play = byId('play');
  const speed = byId('speed');
  const phaseTitle = byId('phase-note').firstElementChild;
  const phaseText = phaseTitle.nextElementSibling;
  const specimenButtons = [...document.querySelectorAll('[data-study]')];
  const specimens = [...document.querySelectorAll('[data-specimen]')];
  const miniList = document.querySelector('.mini-list');
  const miniRows = miniList.firstElementChild;
  const miniRail = document.querySelector('.mini-rail');
  const miniThumb = miniRail.firstElementChild;
  const miniMenu = byId('mini-menu');
  const miniTrigger = byId('mini-trigger-value');
  const miniButton = byId('mini-button');
  const miniToggle = byId('mini-toggle');
  const miniPin = miniToggle.querySelector('i');
  let kind = 'scroll';
  let current = 0;
  let previousPhase = -1;
  let playing = false;
  let request = 0;
  let lastFrame = 0;

  function renderTimeline(ms) {
    const study = studies[kind];
    current = Math.min(study.duration, Math.max(0, ms));
    const frame = frameAt(kind, current);
    const integer = Math.floor(current);
    seek.value = String(integer);
    timeOutput.value = `${integer} / ${study.duration} ms`;
    if (frame.phase !== previousPhase) {
      const [, title, description] = study.phases[frame.phase];
      phaseTitle.textContent = title;
      phaseText.textContent = description;
      [...steps.children].forEach((button, index) => {
        if (index === frame.phase) button.setAttribute('aria-current', 'step');
        else button.removeAttribute('aria-current');
      });
      previousPhase = frame.phase;
    }

    if (kind === 'scroll') {
      const cursorTravel = miniRail.clientHeight - miniThumb.offsetHeight;
      const scrollTravel = miniRows.offsetHeight - miniList.clientHeight;
      miniThumb.style.transform = `translateY(${frame.position * cursorTravel}px)`;
      miniThumb.firstElementChild.style.transform = `scaleX(${frame.face})`;
      miniThumb.dataset.grabbed = String(frame.grabbed);
      miniRows.style.transform = `translateY(${-frame.position * scrollTravel}px)`;
    } else if (kind === 'menu') {
      miniMenu.hidden = !frame.show;
      miniMenu.style.transform = menuTransform(frame.pose);
      miniMenu.style.opacity = String(frame.pose.opacity);
      miniMenu.lastElementChild.dataset.active = String(frame.highlight);
      miniTrigger.textContent = frame.chosen ? 'À espera de resposta' : 'Todas as sessões';
    } else {
      miniButton.style.transform = `translateY(${frame.down}px)`;
      miniButton.textContent = frame.read ? '✓ Aviso lido' : 'Marcar como lido';
      miniToggle.dataset.on = String(frame.pinned);
      miniPin.style.transform = `translateX(${frame.pinPosition * .61}rem)`;
      byId('mini-toggle-value').textContent = frame.pinned ? 'Fixada' : 'Por fixar';
    }
  }

  function stop() {
    if (request) cancelAnimationFrame(request);
    request = 0;
    lastFrame = 0;
    playing = false;
    play.textContent = 'Reproduzir';
  }

  function tick(timestamp) {
    const delta = lastFrame ? timestamp - lastFrame : 0;
    lastFrame = timestamp;
    renderTimeline(current + delta * Number(speed.value));
    if (current >= studies[kind].duration) stop();
    else request = requestAnimationFrame(tick);
  }

  function start(reset = false) {
    stop();
    if (reset || current >= studies[kind].duration) renderTimeline(0);
    playing = true;
    play.textContent = 'Pausar';
    request = requestAnimationFrame(tick);
  }

  function chooseStudy(next) {
    stop();
    kind = next;
    previousPhase = -1;
    const study = studies[kind];
    byId('specimen-id').textContent = `${study.id} / 03`;
    byId('datum-id').textContent = study.id;
    specimenButtons.forEach((button) => pressed(button, button.dataset.study === kind));
    specimens.forEach((specimen) => { specimen.hidden = specimen.dataset.specimen !== kind; });
    seek.max = String(study.duration);
    const markers = study.phases.map(([at, name], index) => {
      const button = make('button', '', name);
      button.type = 'button';
      const next = study.phases[index + 1]?.[0] ?? study.duration;
      const sample = index === 0 ? 0 : Math.min(next - 1, at + 45);
      button.addEventListener('click', () => { stop(); renderTimeline(sample); });
      return button;
    });
    steps.replaceChildren(...markers);
    renderTimeline(0);
  }

  specimenButtons.forEach((button) => button.addEventListener('click', () => chooseStudy(button.dataset.study)));
  play.addEventListener('click', () => playing ? stop() : start());
  byId('replay').addEventListener('click', () => start(true));
  seek.addEventListener('input', () => { stop(); renderTimeline(Number(seek.value)); });
  new ResizeObserver(() => renderTimeline(current)).observe(byId('lab-stage'));

  const themeButtons = [...document.querySelectorAll('[data-theme-choice]')];
  for (const button of themeButtons) {
    button.addEventListener('click', () => {
      root.dataset.theme = button.dataset.themeChoice;
      themeButtons.forEach((item) => pressed(item, item === button));
    });
  }
  chooseStudy('scroll');
  syncScroll();
})();
