(() => {
  'use strict';

  const { timing, validCode, filterProjects, durationOf, frameAt, createRequester } = globalThis.BitBuddiesSearchStudy;
  const byId = (id) => document.getElementById(id);
  const root = document.documentElement;
  const make = (tag, className = '', text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const press = (node, selected) => node.setAttribute('aria-pressed', String(selected));

  root.style.setProperty('--shimmer-time', `${timing.shimmer}ms`);
  root.style.setProperty('--spin-time', `${timing.spin}ms`);
  root.style.setProperty('--arrival-time', `${timing.arrival}ms`);

  const projects = [
    { name: 'Arquivo das Marés', detail: 'BB-042 · Inventário', initials: 'AM', state: 'active' },
    { name: 'Oficina da Cal', detail: 'BB-108 · Plantas', initials: 'OC', state: 'review' },
    { name: 'Estufa do Pátio', detail: 'BB-214 · Referências', initials: 'EP', state: 'active' },
  ];
  const stateNames = { active: 'Em curso', review: 'Em revisão' };
  const query = byId('query');
  let projectFilter = 'all';
  const filterMenu = new globalThis.BitBuddiesChoiceMenu('filter', 'Estado do projeto', [
    { value: 'all', label: 'Todos' }, { value: 'active', label: 'Em curso' },
    { value: 'review', label: 'Em revisão' }, { value: 'archived', label: 'Arquivados', disabled: true },
  ], value => { projectFilter = value; render(); });
  byId('filter-slot').append(filterMenu.el);
  const clear = byId('clear');
  const results = byId('results');
  const list = byId('project-list');
  const skeleton = byId('skeleton');
  const spinner = byId('spinner');
  const status = byId('result-status');
  const message = byId('message');
  const icon = byId('message-icon');
  const messageTitle = byId('message-title');
  const messageDetail = byId('message-detail');
  const recovery = byId('recovery');
  const outcome = byId('outcome');
  const latency = byId('latency');
  let indicator = 'skeleton';
  let state = { data: projects, pending: false, outcome: 'success' };

  function showMessage(kind) {
    const copy = {
      error: ['!', 'Não foi possível carregar', 'O pedido de demonstração falhou.', 'Tentar novamente', 'retry'],
      empty: ['–', 'Ainda não há projetos', 'A resposta chegou sem projetos.', '', ''],
      filtered: ['?', 'Sem correspondências', 'Experimenta outra pesquisa ou limpa os filtros.', 'Limpar filtros', 'clear'],
    };
    const [mark, title, detail, action, command] = copy[kind];
    message.hidden = false;
    icon.textContent = mark;
    icon.dataset.kind = kind;
    messageTitle.textContent = title;
    messageDetail.textContent = detail;
    recovery.hidden = !command;
    recovery.disabled = command === 'clear' && query.disabled;
    recovery.textContent = action;
    recovery.dataset.command = command;
  }

  function drawProjects(entries, arriving) {
    list.hidden = false;
    list.classList.toggle('is-arriving', arriving);
    list.replaceChildren(...entries.map((item) => {
      const card = make('article', 'project-card');
      const icon = make('span', 'project-card__icon', item.initials);
      icon.setAttribute('aria-hidden', 'true');
      const name = make('div', 'project-card__name');
      name.append(make('strong', '', item.name), make('small', '', item.detail));
      const label = make('span', 'project-card__state', stateNames[item.state]);
      label.dataset.state = item.state;
      card.append(icon, name, label);
      return card;
    }));
  }

  function render(arriving = false) {
    clear.disabled = query.disabled || !query.value;
    results.setAttribute('aria-busy', String(state.pending));
    list.hidden = skeleton.hidden = spinner.hidden = message.hidden = true;
    list.classList.remove('is-arriving');
    if (state.pending && !state.data.length) {
      status.textContent = 'A carregar projetos…';
      skeleton.hidden = state.indicator !== 'skeleton';
      spinner.hidden = state.indicator !== 'spinner';
      return;
    }
    const matched = filterProjects(state.data, query.value, projectFilter);
    if (state.pending) status.textContent = 'A atualizar… A lista anterior continua disponível.';
    else if (state.outcome === 'error') status.textContent = state.data.length ? 'Falha ao atualizar. A mostrar a lista anterior.' : 'Falha no pedido de demonstração.';
    else if (state.outcome === 'empty') status.textContent = 'Pedido concluído sem projetos.';
    else status.textContent = matched.length === 1 ? '1 projeto disponível.' : `${matched.length} projetos disponíveis.`;

    if (matched.length) drawProjects(matched, arriving);
    else if (state.outcome === 'error' && !state.data.length) showMessage('error');
    else if (state.outcome === 'empty') showMessage('empty');
    else showMessage('filtered');
  }

  const config = () => ({ outcome: outcome.value, latency: Number(latency.value), indicator });
  const requester = createRequester(window);

  function request(kind) {
    const previous = kind === 'refresh' ? state.data : [];
    requester.start({ ...config(), previous }, {
      pending: (next) => {
        state = { data: next.previous, pending: true, outcome: 'success' };
        render();
      },
      indicator: (next) => {
        state.indicator = next.indicator;
        render();
      },
      result: (next) => {
        const data = next.outcome === 'success' ? projects : next.outcome === 'error' ? next.previous : [];
        state = { data, pending: false, outcome: next.outcome };
        render(next.outcome === 'success' && !next.previous.length);
      },
    });
  }

  function clearSearch() {
    query.value = '';
    render();
    if (!query.disabled) query.focus({ preventScroll: true });
  }

  query.addEventListener('input', () => render());
  query.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && query.value) { event.preventDefault(); clearSearch(); }
  });
  clear.addEventListener('click', clearSearch);
  byId('simulate').addEventListener('click', () => request('open'));
  byId('refresh').addEventListener('click', () => request('refresh'));
  recovery.addEventListener('click', () => {
    if (recovery.dataset.command === 'retry') {
      outcome.value = 'success';
      resetTimeline();
      byId('simulate').focus({ preventScroll: true });
      request('open');
    } else {
      if (query.disabled) return;
      projectFilter = 'all';
      filterMenu.setValue(projectFilter);
      clearSearch();
    }
  });

  const reference = byId('reference-id');
  const validate = byId('validate');
  const lock = byId('lock');
  const feedback = byId('reference-feedback');
  function fieldFeedback(level, text) {
    feedback.dataset.state = level;
    feedback.replaceChildren(make('span', '', text));
  }

  byId('reference-form').addEventListener('submit', (event) => {
    event.preventDefault();
    if (reference.disabled) return;
    if (validCode(reference.value)) {
      reference.removeAttribute('aria-invalid');
      fieldFeedback('ok', 'Código válido na demonstração.');
    } else {
      reference.setAttribute('aria-invalid', 'true');
      reference.focus({ preventScroll: true });
      fieldFeedback('error', 'Código inválido. Usa BB- seguido de três algarismos.');
    }
  });
  reference.addEventListener('input', () => {
    if (reference.hasAttribute('aria-invalid') || feedback.dataset.state === 'ok') {
      reference.removeAttribute('aria-invalid');
      fieldFeedback('hint', 'Formato de exemplo: BB-042.');
    }
  });
  lock.addEventListener('click', () => {
    const disabled = !reference.disabled;
    if (disabled) filterMenu.dismiss(false, true);
    for (const control of [query, filterMenu.trigger, reference, validate]) control.disabled = disabled;
    reference.removeAttribute('aria-invalid');
    press(lock, disabled);
    lock.textContent = disabled ? 'Reativar campos' : 'Desativar campos';
    fieldFeedback('hint', disabled ? 'Controlos desativados. Os valores ficam guardados nesta prévia.' : 'Formato de exemplo: BB-042.');
    render();
  });
  for (const select of [outcome, latency]) {
    select.addEventListener('change', () => {
      select.removeAttribute('data-changed');
      void select.offsetWidth;
      select.dataset.changed = '';
    });
  }

  const seek = byId('seek');
  const time = byId('time');
  const specimen = byId('specimen');
  const sampleRow = byId('specimen-row');
  const sampleMessage = byId('specimen-message');
  const steps = [...document.querySelectorAll('[data-phase]')];
  const note = byId('phase-note');
  const play = byId('play');
  const speed = byId('speed');
  let cursor = 0;
  let raf = 0;
  let previousFrame = 0;
  let isPlaying = false;
  let phaseKey = '';

  function renderTimeline(ms) {
    const inputs = config();
    const duration = durationOf(inputs);
    cursor = Math.max(0, Math.min(ms, duration));
    const frame = frameAt(inputs, cursor);
    seek.max = String(duration);
    seek.value = String(Math.floor(cursor));
    time.value = `${Math.floor(cursor)} / ${duration} ms`;
    specimen.dataset.stage = frame.stage;
    specimen.style.setProperty('--shine', `${frame.shine ?? -120}%`);
    specimen.style.setProperty('--angle', `${frame.angle ?? 0}deg`);
    sampleRow.style.opacity = String(frame.alpha ?? 1);
    sampleMessage.textContent = frame.stage === 'message' ? inputs.outcome === 'error' ? 'Falha no pedido' : 'Lista vazia' : 'Pedido iniciado';

    const key = `${frame.phase}/${inputs.indicator}/${inputs.outcome}/${inputs.latency}`;
    if (phaseKey === key) return;
    phaseKey = key;
    const titles = {
      start: ['Pedido iniciado', 'Se os dados chegarem cedo, o indicador não aparece.'],
      indicator: [inputs.indicator === 'skeleton' ? 'Esqueleto' : 'Spinner', 'O movimento sinaliza atividade, sem indicar percentagem.'],
      result: inputs.outcome === 'success' ? ['Dados disponíveis', 'A lista entra no mesmo espaço e não espera pelo fim do brilho.'] : inputs.outcome === 'error' ? ['Falha', 'A espera termina. A Central explica a falha e permite tentar de novo.'] : ['Resultado vazio', 'A espera termina e a Central apresenta um estado vazio.'],
    };
    note.firstElementChild.textContent = titles[frame.phase][0];
    note.lastElementChild.textContent = titles[frame.phase][1];
    for (const step of steps) {
      step.disabled = step.dataset.phase === 'indicator' && inputs.latency <= timing.grace;
      if (step.dataset.phase === frame.phase) step.setAttribute('aria-current', 'step');
      else step.removeAttribute('aria-current');
    }
  }

  function stop() {
    if (raf) cancelAnimationFrame(raf);
    raf = previousFrame = 0;
    isPlaying = false;
    play.textContent = 'Reproduzir';
  }
  function resetTimeline() { stop(); renderTimeline(0); }
  function tick(timestamp) {
    const delta = previousFrame ? timestamp - previousFrame : 0;
    previousFrame = timestamp;
    renderTimeline(cursor + delta * Number(speed.value));
    if (cursor >= durationOf(config())) stop();
    else raf = requestAnimationFrame(tick);
  }
  function start(reset = false) {
    stop();
    if (reset || cursor >= durationOf(config())) renderTimeline(0);
    isPlaying = true;
    play.textContent = 'Pausar';
    raf = requestAnimationFrame(tick);
  }

  seek.addEventListener('input', () => { stop(); renderTimeline(Number(seek.value)); });
  play.addEventListener('click', () => isPlaying ? stop() : start());
  byId('replay').addEventListener('click', () => start(true));
  for (const step of steps) {
    step.addEventListener('click', () => {
      const delays = { start: 0, indicator: Math.min(config().latency - 1, timing.grace + 180), result: config().latency + timing.arrival / 2 };
      stop();
      renderTimeline(delays[step.dataset.phase]);
    });
  }
  for (const select of [latency, outcome]) select.addEventListener('change', resetTimeline);
  const indicators = [...document.querySelectorAll('[data-indicator]')];
  for (const button of indicators) {
    button.addEventListener('click', () => {
      indicator = button.dataset.indicator;
      indicators.forEach((item) => press(item, item === button));
      resetTimeline();
    });
  }
  const themes = [...document.querySelectorAll('[data-theme-choice]')];
  for (const button of themes) {
    button.addEventListener('click', () => {
      root.dataset.theme = button.dataset.themeChoice;
      themes.forEach((item) => press(item, item === button));
    });
  }

  render();
  renderTimeline(0);
})();
