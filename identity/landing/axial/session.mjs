export const workDuration = 7.6;
export const workEditAt = 1.25;
export const workSummaryAt = 6.25;

const beats = [
  { end: workEditAt, phase: 'reading', title: 'Rever a planta', status: 'Reading', line: 'cat planta.yml', output: 'Checking connections', steps: 0 },
  { end: 3.05, phase: 'editing', title: 'Open the passage', status: 'Editing', line: 'planta.yml', output: 'Updating both directions', steps: 1 },
  { end: 4.4, phase: 'testing', title: 'Validar a planta', status: 'A testar', line: 'npm test -- planta', output: 'Running 3 testes', steps: 2 },
  { end: 5.65, phase: 'testing', title: 'Validar a planta', status: 'A testar', line: 'npm test -- planta', output: '2 of 3 testes passaram', steps: 2 },
  { end: workSummaryAt, phase: 'tested', title: 'Validar a planta', status: 'Done', line: 'npm test -- planta', output: '3 testes passaram', steps: 3 },
  { end: Infinity, phase: 'summary', title: 'Valid passage', status: 'Registado', line: 'The passage opens in both directions.', output: '3 testes passaram', steps: 3 },
];

export function makeWorkSession(section, terminal) {
  const steps = [...section.querySelectorAll('[data-plan-step]')];
  const title = terminal.querySelector('strong');
  const status = terminal.querySelector('.terminal-status');
  const prompt = terminal.querySelector('.terminal-prompt');
  const line = terminal.querySelector('.terminal-line');
  const output = terminal.querySelector('.terminal-output');
  const action = terminal.querySelector('.terminal-action');
  let last;
  return (time) => {
    const beat = beats.find(item => time < item.end);
    if (beat === last) return;
    last = beat;
    section.dataset.sessionPhase = beat.phase;
    title.textContent = beat.title;
    status.textContent = beat.status;
    prompt.hidden = !['reading', 'testing', 'tested'].includes(beat.phase);
    line.textContent = beat.line;
    output.textContent = beat.output;
    action.hidden = terminal.inert = beat.steps < steps.length;
    for (const [index, step] of steps.entries()) {
      step.textContent = index < beat.steps ? '✓' : index === beat.steps ? '→' : '·';
    }
  };
}
