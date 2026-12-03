export const rooms = {
  rececao: { name: 'Reception', x: 26, y: 67 },
  operacoes: { name: 'Operations', x: 40, y: 34 },
  oficina: { name: 'Oficina', x: 65, y: 37 },
  revisao: { name: 'Review', x: 47, y: 68 },
  recarga: { name: 'Recarga', x: 69, y: 68 },
};

export const projects = {
  mapa: { name: 'Mapa BitBuddies' },
  escritorio: { name: 'BitBuddies Office' },
};

export const agents = {
  bitbuddies: { room: 'rececao', project: 'mapa', account: 'Codex', x: 29, y: 69 },
  latina: { room: 'operacoes', project: 'escritorio', account: 'Claude', x: 34, y: 30 },
  austral: { room: 'operacoes', project: 'escritorio', account: 'Claude', x: 47, y: 32 },
  arco: { room: 'oficina', project: 'mapa', account: 'Claude', x: 67, y: 39 },
  'dobra-solar': { room: 'revisao', project: 'escritorio', account: 'Claude', departed: true },
  lume: { room: 'recarga', project: 'escritorio', account: 'Claude', x: 69, y: 65 },
};

export const activityTypes = {
  requested: { label: 'Job received', icon: 'atividade' },
  edit: { label: 'Editing a file', icon: 'em-execucao' },
  web: { label: 'Pesquisa na web', icon: 'atividade' },
  delegation: { label: 'Delegation', icon: 'revisao' },
  terminal: { label: 'Terminal', icon: 'terminal' },
  response: { label: 'Writing response', icon: 'atividade' },
  permission: { label: 'Approval requested', icon: 'em-espera', attention: true },
  review: { label: 'Review requested', icon: 'revisao' },
  error: { label: 'Falha', icon: 'bloqueado', attention: true },
  done: { label: 'Done', icon: 'concluido' },
};

const history = [
  ['bitbuddies', 'requested', 'Update office map'],
  ['lume', 'terminal', 'Started the interface tests'],
  ['arco', 'error', 'He lost his connection to the terminal.'],
  ['latina', 'permission', 'Execute interface validation'],
  ['austral', 'terminal', 'Checked the interface features'],
  ['arco', 'review', 'Map lighting palette'],
  ['bitbuddies', 'edit', 'mapa.ts'],
  ['arco', 'web', 'References for pixel art lighting'],
  ['latina', 'delegation', 'Started three tasks in parallel'],
  ['dobra-solar', 'requested', 'Review the scenario before delivery'],
  ['austral', 'requested', 'Check test coverage'],
  ['lume', 'requested', 'Identify the cause of test failure'],
];

const incoming = [
  ['bitbuddies', 'response', 'Summarizing map changes'],
  ['arco', 'terminal', 'He\'s reconnected to the terminal.'],
  ['austral', 'done', 'Validated mobile version'],
  ['latina', 'permission', 'Run the integration tests'],
  ['lume', 'edit', 'atividade.test.ts'],
  ['arco', 'review', 'Paleta da oficina'],
  ['latina', 'done', 'Terminou a pesquisa'],
  ['bitbuddies', 'requested', 'Ajustar os marcadores do mapa'],
];

export function demoEvent(index) {
  const [agent, kind, text] = history[index] ?? incoming[(index - history.length) % incoming.length];
  const { account, project, room } = agents[agent];
  const timestampIndex = index > 8 && index < history.length ? 8 : index;
  return { id: index, agent, room, account, project, kind, text, at: Date.UTC(2026, 10, 28, 13, 42, timestampIndex * 4) };
}

export const firstLiveIndex = history.length;
