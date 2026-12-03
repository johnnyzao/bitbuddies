(function publish(root) {
  'use strict';

  const timing = Object.freeze({ grab: 80, menuIn: 170, menuOut: 110, press: 65, release: 105, toggle: 135 });
  const menuOpen = [
    { offset: 0, opacity: 0, y: -5, scale: .98 },
    { offset: .67, opacity: 1, y: 1, scale: 1 },
    { offset: 1, opacity: 1, y: 0, scale: 1 },
  ];
  const menuClose = [
    { offset: 0, opacity: 1, y: 0, scale: 1 },
    { offset: 1, opacity: 0, y: -3, scale: .99 },
  ];
  const studies = {
    scroll: { id: '01', duration: 1000, phases: [
      [0, 'Repouso', 'A pega mostra a posição real da lista.'],
      [105, 'Agarrar', 'Só a face da pega comprime de lado. A posição e a área de contacto mantêm-se.'],
      [230, 'Arrastar', 'A lista e a pega seguem o gesto sem inércia, atraso ou ressalto.'],
      [680, 'Largar', 'A face volta à largura de repouso sem deslocar a lista.'],
      [860, 'Assentar', 'A pega permanece na posição em que largaste.'],
    ] },
    menu: { id: '02', duration: 900, phases: [
      [0, 'Repouso', 'O botão mostra o filtro atual.'],
      [130, 'Abrir', 'O menu nasce junto ao botão. As opções e o foco ficam disponíveis logo ao abrir.'],
      [300, 'Assentar', 'O desvio de um píxel dissipa-se e o menu fica imóvel.'],
      [455, 'Focar', 'A linha em foco tem um contorno próprio antes de escolher.'],
      [580, 'Escolher', 'O novo filtro aparece no botão. O menu fecha sem atrasar a escolha.'],
      [760, 'Fechado', 'O botão mantém o novo filtro e volta a receber o foco.'],
    ] },
    press: { id: '03', duration: 760, phases: [
      [0, 'Repouso', 'O botão e o toggle mostram os estados iniciais.'],
      [110, 'Premir', 'O botão baixa dois píxeis. Premir ainda não significa confirmar.'],
      [255, 'Confirmar', 'O botão volta à base e o texto confirma a ação.'],
      [440, 'Fixar', 'A marca do toggle percorre a calha. O estado muda logo ao ativar.'],
      [625, 'Assentar', 'Os novos rótulos ficam legíveis mesmo quando o movimento termina.'],
    ] },
  };

  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const progress = (ms, start, duration) => clamp((ms - start) / duration, 0, 1);
  const mix = (from, to, p) => from + (to - from) * p;

  function menuPose(frames, normalized) {
    const t = clamp(normalized, 0, 1);
    const end = frames.findIndex((frame, i) => i > 0 && t <= frame.offset);
    const a = frames[end - 1];
    const b = frames[end];
    const p = progress(t, a.offset, b.offset - a.offset);
    return { opacity: mix(a.opacity, b.opacity, p), y: mix(a.y, b.y, p), scale: mix(a.scale, b.scale, p) };
  }

  const menuTransform = (pose) => `translateY(${pose.y}px) scale(${pose.scale})`;
  const menuKeyframes = (frames) => frames.map((frame) => ({ offset: frame.offset, transform: menuTransform(frame), opacity: frame.opacity }));

  function frameAt(kind, ms) {
    const time = clamp(ms, 0, studies[kind].duration);
    const phase = studies[kind].phases.findLastIndex(([start]) => time >= start);
    if (kind === 'scroll') {
      const grabbed = time >= 105 && time < 680;
      const pressure = time < 680 ? progress(time, 105, timing.grab) : 1 - progress(time, 680, timing.grab);
      return { phase, position: progress(time, 230, 450), grabbed, face: 1 - .2 * pressure };
    }
    if (kind === 'menu') {
      const chosen = time >= 580;
      const show = time >= 130 && time < 580 + timing.menuOut;
      const motion = time < 580 ? menuPose(menuOpen, progress(time, 130, timing.menuIn)) : menuPose(menuClose, progress(time, 580, timing.menuOut));
      return { phase, chosen, show, highlight: time >= 455, pose: motion };
    }
    return {
      phase,
      down: 2 * (time < 255 ? progress(time, 110, timing.press) : 1 - progress(time, 255, timing.release)),
      read: time >= 255,
      pinned: time >= 440,
      pinPosition: progress(time, 440, timing.toggle),
    };
  }

  function scrollGeometry(viewport, content, track, scrollTop) {
    const range = Math.max(0, content - viewport);
    const fraction = range > 0 ? clamp(scrollTop / range, 0, 1) : 0;
    const height = range > 0 && content > 0 ? clamp(track * viewport / content, Math.min(28, track), track) : track;
    const travel = Math.max(0, track - height);
    return { range, fraction, height, travel, top: travel * fraction };
  }

  function dragPosition(start, delta, geometry) {
    return geometry.travel ? clamp(start + delta * geometry.range / geometry.travel, 0, geometry.range) : start;
  }

  const api = Object.freeze({ timing, studies, menuOpen, menuClose, menuKeyframes, menuTransform, frameAt, scrollGeometry, dragPosition });
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BitBuddiesMotionStudy = api;
})(globalThis);
