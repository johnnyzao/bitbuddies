export const accounts = [
  { id: 'codex', name: 'Codex', mark: 'X' },
  { id: 'claude', name: 'Claude', mark: 'C' },
];

export const projects = [
  { id: 'mapa', name: 'Office Map', path: '~/bitbuddies/mapa', icon: 'escritorio', area: 'Operations' },
  { id: 'terminal', name: 'Terminal BitBuddies', path: '~/bitbuddies/terminal', icon: 'terminal', area: 'Oficina' },
];

const task = (name, state) => ({ name, state });
const done = name => task(name, 'done');
const doing = name => task(name, 'doing');
const todo = name => task(name, 'todo');
export const agents = [
  { id: 'bitbuddies', art: 'bitbuddies', name: 'BitBuddies', role: 'Main', project: 'mapa', account: 'codex', state: 'working',
    title: 'Coordinate map revision', activity: 'Assigned four tasks', icon: 'agentes', room: 'Operations', x: 36, y: 32,
    tasks: [done('Set floor rooms'), done('Distribute revision'), doing('Integrar as quatro frentes')] },
  { id: 'lume', art: 'lume', name: 'Lume', role: 'Execution', parent: 'bitbuddies', project: 'mapa', account: 'codex', state: 'shell',
    title: 'Validate floor routes', activity: 'Tests of percurso · 0:42', icon: 'terminal', room: 'Operations', x: 47, y: 37,
    tasks: [done('Carregar a planta'), doing('Check paths'), todo('Test the south exit')] },
  { id: 'arco', art: 'arco', name: 'Arco', role: 'Pesquisa', parent: 'bitbuddies', project: 'mapa', account: 'claude', state: 'idle',
    title: 'Invent free posts', activity: 'Inventory paused for 2 min', icon: 'pausa', room: 'Oficina', x: 66, y: 38,
    tasks: [done('Locate furniture'), doing('Count posts')] },
  { id: 'dobra-solar', art: 'dobra-solar', name: 'Dobra Solar', role: 'Review', parent: 'bitbuddies', project: 'mapa', account: 'codex', state: 'done',
    title: 'Review the contrast of rooms', activity: 'Delivered the palette review', icon: 'concluido', room: 'Review', x: 47, y: 70,
    tasks: [done('Review reception colors')] },
  { id: 'austral', art: 'austral', name: 'BitBuddies Austral', role: 'Drawing', parent: 'bitbuddies', project: 'mapa', account: 'claude', state: 'working',
    title: 'Tune room boundaries', activity: 'Drawing north entrance', icon: 'em-execucao', room: 'Reception', x: 30, y: 73,
    tasks: [doing('Adjust the north entrance'), todo('Reverse limits'), todo('Exportar a nova planta')] },
  { id: 'latina', art: 'latina', name: 'Latina', role: 'Main', project: 'terminal', account: 'claude', state: 'waiting',
    title: 'Connect terminal to workshop', activity: 'He asked permission to test', icon: 'revisao', room: 'Oficina', x: 64, y: 24,
    tasks: [done('Read configuration'), doing('Test connection'), doing('Rever as mensagens'), todo('Open o terminal'), todo('Validate output')] },
  { id: 'lume-arquivo', art: 'lume', name: 'Lume', role: 'Main', project: 'terminal', account: 'codex', state: 'offline',
    title: 'Prepare the test terminal', activity: 'Previous session closed', icon: 'pausa', room: 'Recarga',
    tasks: [done('Create test profile'), todo('Documentar o arranque')] },
];

export const states = {
  working: { name: 'Running', icon: 'em-execucao' },
  shell: { name: 'No terminal', icon: 'terminal' },
  idle: { name: 'Pausing', icon: 'pausa' },
  waiting: { name: 'Waiting', icon: 'em-espera' },
  done: { name: 'Done', icon: 'concluido' },
  offline: { name: 'Encerrada', icon: 'pausa' },
};

export function progress(members) {
  const tasks = members.flatMap(agent => agent.tasks);
  return { done: tasks.filter(t => t.state === 'done').length, doing: tasks.filter(t => t.state === 'doing').length, total: tasks.length };
}

const fold = text => text.toLocaleLowerCase('pt-PT').normalize('NFD').replace(/\p{M}/gu, '');

function searchCard(agent, project) {
  const { name, role, title, activity, parent, state, account } = agent;
  return fold([name, role, title, activity, parent ? 'subagente' : 'main agent',
    states[state].name, state === 'shell' ? 'shell' : '', account, project.name, project.path].join(' '));
}

export function groupProjects(projects, members, query, hidden) {
  const words = fold(query).match(/\S+/g) ?? [];
  const roster = Map.groupBy(members, agent => agent.project);
  const groups = [];
  for (const project of projects) {
    const team = roster.get(project.id) ?? [];
    const cards = new Map(team.map(agent => [agent.id, { agent, children: [], matches: false }]));
    const principals = [];
    for (const card of cards.values()) {
      const { agent } = card;
      const parent = cards.get(agent.parent);
      if (parent) parent.children.push(card);
      else principals.push(card);
      if (hidden.has(agent.account)) continue;
      const searchable = searchCard(agent, project);
      card.matches = words.every(word => searchable.includes(word));
    }

    const nodes = [];
    for (const principal of principals) {
      const children = [];
      for (const child of principal.children) {
        if (hidden.has(child.agent.account)) continue;
        if (principal.matches || child.matches) children.push(child.agent);
      }
      if (!principal.matches && !children.length) continue;
      nodes.push({ agent: principal.agent, children, subTotal: principal.children.length,
        hits: children.length + (principal.matches ? 1 : 0) });
    }
    if (nodes.length || (!words.length && !hidden.size)) {
      groups.push({ project, members: team, nodes, tasks: progress(team) });
    }
  }
  return groups;
}
