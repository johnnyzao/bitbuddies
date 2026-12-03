export const planWindowLayout = {
  steps: {
    desktop: { position: [3.65, 2.51, -2.73], size: [.84, .48, .07], face: [240, 140] },
    range: [.25, .56], color: 0xb7c1b9, opacity: .88, edge: 0, portraitOffset: [-1.1, .36],
  },
  decision: {
    desktop: { position: [3.62, 1.89, -2.73], size: [1.01, .62, .09], face: [268, 165] },
    range: [.54, .82], color: 0x476274, opacity: .96, edge: 0, portraitOffset: [-.85, .39],
  },
};

function enter(progress, from, to) {
  const t = Math.min(1, Math.max(0, (progress - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

export function preparePlanChapter(section) {
  const count = section.querySelector('.plan-count');
  const steps = [...section.querySelectorAll('[data-approval-step]')];
  const status = section.querySelector('.plan-status');
  const result = section.querySelector('.plan-result');
  const buttons = [...section.querySelectorAll('[data-plan-choice]')];
  const replay = section.querySelector('.plan-replay');
  const thresholds = [.40, .54, .68];
  let outcome = '';
  let feedback = result.textContent;
  let position = -1;
  let ready = false;
  let previousState = '';
  let animated = false;

  function renderState() {
    ready = position >= .84;
    const shownOutcome = ready ? outcome : '';
    const approved = shownOutcome === 'approve';
    const revising = shownOutcome === 'changes';
    const finished = approved ? 4 : revising ? 1 : thresholds.filter(time => position >= time).length;
    const state = shownOutcome || (ready ? 'waiting' : 'preparing');
    const signature = state + finished + animated;
    if (signature === previousState) return;
    previousState = signature;

    section.dataset.planState = state;
    section.style.setProperty('--plan-finished', (finished * 25) + '%');
    count.textContent = finished + ' de 4';
    steps.forEach((step, index) => {
      const done = index < finished;
      const current = index === finished;
      step.dataset.stepState = done ? 'done' : current ? 'current' : 'next';
      step.dataset.mark = done ? '✓' : String(index + 1);
      if (current) step.setAttribute('aria-current', 'step');
      else step.removeAttribute('aria-current');
    });
    status.textContent = approved ? 'Approval received' : revising ? 'Amendments requested'
      : ready ? 'Awaiting approval' : 'Preparing the application';
    const message = ready ? feedback : 'Local demonstration.';
    if (result.textContent !== message) result.textContent = message;
    for (const button of buttons) button.disabled = !ready || Boolean(outcome);
    replay.disabled = !ready || (!outcome && !animated);
  }

  function update(progress) {
    const nextAnimated = Boolean(section.closest('.story[data-travel]'));
    const next = nextAnimated ? Math.min(1, Math.max(0, progress)) : 1;
    if (next === position && nextAnimated === animated) return;
    animated = nextAnimated;
    position = next;
    section.style.setProperty('--plan-wash', enter(position, .20, .61).toFixed(4));
    section.style.setProperty('--plan-copy', enter(position, .39, .70).toFixed(4));
    section.style.setProperty('--plan-steps', enter(position, ...planWindowLayout.steps.range).toFixed(4));
    section.style.setProperty('--plan-decision', enter(position, ...planWindowLayout.decision.range).toFixed(4));
    renderState();
  }

  for (const button of buttons) {
    button.addEventListener('click', () => {
      if (!ready || outcome || section.inert) return;
      const hadFocus = button === document.activeElement;
      outcome = button.dataset.planChoice;
      feedback = outcome === 'approve'
        ? 'The publication was approved in this demonstration.'
        : 'BitBuddies will review the notes in this demonstration.';
      renderState();
      if (hadFocus) replay.focus({ preventScroll: true });
    });
  }
  replay.addEventListener('click', () => {
    if (!ready || !outcome || section.inert) return;
    const hadFocus = replay === document.activeElement;
    outcome = '';
    feedback = 'Demo reset. You can make the decision again.';
    renderState();
    if (hadFocus && !animated) buttons[0].focus({ preventScroll: true });
  });

  update(0);
  return update;
}
