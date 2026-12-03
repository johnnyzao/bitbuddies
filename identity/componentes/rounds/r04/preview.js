(() => {
  'use strict';
  const { timing, fraction, clock, nextChoice, taskState, steps, frameAt } = globalThis.BitBuddiesControlsStudy;
  const by = id => document.getElementById(id);
  const all = selector => [...document.querySelectorAll(selector)];
  const curve = 'cubic-bezier(.16,1,.3,1)';
  const animations = new WeakMap();
  function animate(node, frames, duration) {
    animations.get(node)?.cancel();
    const animation = node.animate(frames, { duration, easing: curve });
    animations.set(node, animation);
    return animation;
  }
  function bindSelector(group, update) {
    const options = [...group.querySelectorAll('[role=radio]')];
    const plate = group.querySelector('.selector__plate');
    let active = options.findIndex(option => option.getAttribute('aria-checked') === 'true');
    function position() {
      const selected = options[active];
      plate.style.left = `${selected.offsetLeft}px`;
      plate.style.width = `${selected.offsetWidth}px`;
    }
    function choose(index, focus) {
      const selected = options[index];
      if (index !== active) {
        const from = plate.getBoundingClientRect();
        active = index;
        animations.get(plate)?.cancel();
        position();
        const to = plate.getBoundingClientRect();
        options.forEach(option => {
          const picked = option === selected;
          option.setAttribute('aria-checked', String(picked));
          option.tabIndex = picked ? 0 : -1;
        });
        if (to.width && from.width && Math.abs(from.left - to.left) > .3) animate(plate, [
          { transform: `translateX(${from.left - to.left}px) scaleX(${from.width / to.width})` },
          { transform: 'none' },
        ], timing.segment);
        update(selected.dataset.value);
      }
      if (focus) selected.focus({ preventScroll: true });
    }
    options.forEach((option, index) => {
      option.addEventListener('click', () => choose(index, false));
      option.addEventListener('keydown', event => {
        const previous = ['ArrowLeft', 'ArrowUp'].includes(event.key);
        const next = ['ArrowRight', 'ArrowDown'].includes(event.key);
        if (!previous && !next && !['Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        const to = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1
          : nextChoice(index, options.length, previous ? -1 : 1);
        choose(to, true);
      });
    });
    new ResizeObserver(position).observe(group);
    position();
    update(options[active].dataset.value);
  }
  let playbackSpeed = 1;
  bindSelector(by('themes'), value => { document.documentElement.dataset.theme = value; });
  bindSelector(by('speeds'), value => { playbackSpeed = Number(value); });

  const volume = by('volume');
  const volumeValue = by('volume-value');
  function showVolume() {
    const value = `${volume.value}%`;
    volumeValue.textContent = value;
    volume.setAttribute('aria-valuetext', value);
    volume.style.setProperty('--p', value);
  }
  function markCommit(node) {
    animate(node, [{ transform: 'scale(1)' }, { transform: 'scale(1.08)' }, { transform: 'scale(1)' }], timing.commit);
  }
  volume.addEventListener('input', showVolume);
  volume.addEventListener('change', () => markCommit(volumeValue));
  showVolume();
  let audio;
  by('listen').addEventListener('click', async () => {
    const value = Number(volume.value);
    if (!value) {
      by('sound-status').textContent = 'A amostra está em silêncio.';
      return;
    }
    if (!window.AudioContext) {
      by('sound-status').textContent = 'A reprodução de áudio não está disponível.';
      return;
    }
    try {
      audio ??= new AudioContext();
      await audio.resume();
      const now = audio.currentTime;
      const gain = audio.createGain();
      const tone = audio.createOscillator();
      tone.type = 'sine';
      tone.frequency.setValueAtTime(660, now);
      tone.frequency.linearRampToValueAtTime(460, now + .19);
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime((value / 100) * .1, now + .025);
      gain.gain.linearRampToValueAtTime(0, now + .2);
      tone.connect(gain); gain.connect(audio.destination);
      tone.start(now); tone.stop(now + .21);
      by('sound-status').textContent = `Amostra de som a ${value}%.`;
    } catch {
      by('sound-status').textContent = 'A amostra não pôde ser reproduzida.';
    }
  });

  const position = by('replay-position');
  const positionValue = by('replay-value');
  const playPause = by('replay-play');
  const end = Number(position.max);
  const cues = [[0, 'O projeto abriu'], [24, 'Leitura das notas'], [60, 'Revisão da planta'], [92, 'A preparar a entrega'], [120, 'Fim do replay']];
  let elapsed = Number(position.value);
  let playing = false;
  let frameID;
  let lastTick;
  let lastSecond;
  function showPosition(force = false) {
    const second = Math.floor(elapsed);
    if (second === lastSecond && !force) return;
    lastSecond = second;
    const minutes = Math.floor(second / 60);
    const seconds = second % 60;
    position.value = second;
    position.style.setProperty('--p', `${fraction(second, end) * 100}%`);
    position.setAttribute('aria-valuetext', `${minutes} minuto${minutes === 1 ? '' : 's'} e ${seconds} segundo${seconds === 1 ? '' : 's'} de 2 minutos`);
    positionValue.textContent = `${clock(second)} / ${clock(end)}`;
    by('replay-line').textContent = cues.findLast(([at]) => second >= at)[1];
  }
  function stopReplay() {
    playing = false;
    cancelAnimationFrame(frameID);
    lastTick = undefined;
    playPause.textContent = 'Reproduzir';
  }
  function advanceReplay(now) {
    if (!playing) return;
    if (lastTick !== undefined) elapsed = Math.min(end, elapsed + (now - lastTick) * playbackSpeed / 1000);
    lastTick = now;
    showPosition();
    if (elapsed >= end) stopReplay();
    else frameID = requestAnimationFrame(advanceReplay);
  }
  function seekReplay() {
    stopReplay();
    elapsed = Number(position.value);
    showPosition(true);
  }
  position.addEventListener('input', seekReplay);
  position.addEventListener('change', () => markCommit(positionValue));
  playPause.addEventListener('click', () => {
    if (playing) { stopReplay(); return; }
    if (elapsed >= end) { elapsed = 0; showPosition(true); }
    playing = true;
    playPause.textContent = 'Pausar';
    frameID = requestAnimationFrame(advanceReplay);
  });
  showPosition();

  const taskWell = by('task-well');
  const taskOutput = by('tasks-value');
  const taskProgress = by('tasks-progress');
  const fill = by('progress-fill');
  const complete = by('complete');
  let tasks = taskState(3, 5);
  function showTasks(next, motion = true) {
    const previous = Number(new DOMMatrixReadOnly(getComputedStyle(fill).transform).a);
    tasks = next;
    taskWell.dataset.state = tasks.state;
    taskOutput.textContent = tasks.total ? `${tasks.done} de ${tasks.total}` : '—';
    taskProgress.hidden = !tasks.total;
    if (tasks.total) {
      taskProgress.max = tasks.total;
      taskProgress.value = tasks.done;
      taskProgress.setAttribute('aria-valuetext', `${tasks.done} de ${tasks.total} tarefas concluídas`);
    }
    by('tasks-note').textContent = tasks.state === 'empty' ? 'Ainda sem tarefas.' : tasks.state === 'complete' ? 'Todas as tarefas concluídas.'
      : tasks.done === 3 ? 'Próxima: Rever a planta.' : 'Próxima: Confirmar a entrega.';
    complete.setAttribute('aria-disabled', String(tasks.state !== 'working'));
    animations.get(fill)?.cancel();
    fill.style.transform = `scaleX(${tasks.value})`;
    if (motion && previous !== tasks.value) animate(fill, [{ transform: `scaleX(${previous})` }, { transform: `scaleX(${tasks.value})` }], timing.progress);
  }
  complete.addEventListener('click', () => {
    if (tasks.state === 'working') showTasks(taskState(tasks.done + 1, tasks.total));
  });
  by('empty').addEventListener('click', () => showTasks(taskState(0, 0), false));
  by('reset').addEventListener('click', () => showTasks(taskState(3, 5), false));
  showTasks(tasks, false);

  const descriptions = {
    segment: [['Antes', 'A velocidade atual é 1×.'], ['Escolha', '2× fica selecionado de imediato. A placa acompanha em 150 ms.'], ['Assentado', 'A escolha mantém o foco. A posição do replay não muda.']],
    slider: [['Repouso', 'A posição mostra o valor atual.'], ['Arrasto', 'A pega segue o gesto; o valor muda imediatamente.'], ['Largar', 'Só o valor assenta em 105 ms.'], ['Leitura', 'A pega permanece no último valor escolhido.']],
    progress: [['Antes', 'Foram concluídas 3 de 5 tarefas.'], ['Confirmação', 'O número muda no momento em que a tarefa termina. A barra acompanha em 230 ms.'], ['Leitura', '4 de 5 tarefas. A barra não inventa progresso entre confirmações.']],
  };
  const studyButtons = all('[data-study]');
  const phases = by('phases');
  const seek = by('seek');
  const play = by('play');
  let study = 'segment';
  let cursor = 0;
  let running = false;
  let lastFrame;
  let tick;
  function render() {
    const frame = frameAt(study, cursor);
    const phase = descriptions[study][frame.phase];
    const moment = Math.round(cursor);
    seek.value = String(moment);
    seek.setAttribute('aria-valuetext', `${moment} ms · ${phase[0]}`);
    by('time').textContent = `${moment} / ${steps[study].length} ms`;
    if (study === 'segment') {
      by('sample-plate').style.transform = `translateX(${frame.plate * 100}%)`;
      [...document.querySelectorAll('.sample-options > span')].forEach((item, index) => { item.dataset.active = String(frame.active === index); });
    } else if (study === 'slider') {
      by('sample-range').style.setProperty('--p', `${frame.value}%`);
      by('sample-volume').style.transform = `scale(${frame.scale})`;
      by('sample-volume').textContent = `${frame.value}%`;
    } else {
      by('sample-tasks').textContent = `${frame.done} de 5`;
      by('sample-fill').style.transform = `scaleX(${frame.fill})`;
    }
    [...phases.children].forEach((button, index) => {
      if (index === frame.phase) button.setAttribute('aria-current', 'step');
      else button.removeAttribute('aria-current');
    });
    by('phase-note').firstElementChild.textContent = phase[0];
    by('phase-note').lastElementChild.textContent = phase[1];
  }
  function pause() { running = false; lastFrame = undefined; cancelAnimationFrame(tick); play.textContent = 'Reproduzir'; }
  function jump(at) { pause(); cursor = at; render(); }
  function advance(now) {
    if (!running) return;
    if (lastFrame !== undefined) cursor = Math.min(steps[study].length, cursor + (now - lastFrame) * Number(by('speed').value));
    lastFrame = now;
    render();
    if (cursor >= steps[study].length) pause();
    else tick = requestAnimationFrame(advance);
  }
  function start() {
    if (cursor >= steps[study].length) cursor = 0;
    running = true;
    lastFrame = undefined;
    play.textContent = 'Pausar';
    tick = requestAnimationFrame(advance);
  }
  function setStudy(button) {
    study = button.dataset.study;
    for (const choice of studyButtons) {
      choice.setAttribute('aria-pressed', String(choice === button));
      by(`sample-${choice.dataset.study}`).hidden = choice !== button;
    }
    seek.max = steps[study].length;
    phases.replaceChildren(...descriptions[study].map(([label], index) => {
      const node = document.createElement('button');
      node.type = 'button';
      node.className = 'control';
      node.textContent = label;
      node.addEventListener('click', () => jump(steps[study].phases[index]));
      return node;
    }));
    jump(0);
  }
  for (const button of studyButtons) button.addEventListener('click', () => setStudy(button));
  seek.addEventListener('input', () => jump(Number(seek.value)));
  play.addEventListener('click', () => { if (running) pause(); else start(); });
  by('replay').addEventListener('click', () => { jump(0); start(); });
  setStudy(studyButtons[0]);
})();
