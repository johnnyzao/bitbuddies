const street = new URLSearchParams(location.search).get('street');
const hostedStreet = /^[A-Za-z0-9_-]{32}$/.test(street || '') ? street : null;
const publicWorld = location.search === '?world=1';
if (hostedStreet || publicWorld) {
  const account = document.getElementById('street-hosting');
  account.hidden = false;
  if (hostedStreet) account.href = '/?join=' + hostedStreet + '&from=street';
  document.getElementById('circuit-return-local').textContent = 'Voltar ao Circuit';
}
if (publicWorld) {
  const panel = document.getElementById('world-visit');
  const content = document.getElementById('world-visit-rooms');
  const states = { working: 'A trabalhar', waiting: 'À espera', idle: 'Disponível', shell: 'A trabalhar', done: 'Terminou' };
  const scene = window.CircuitScene.mount(document, { publicWorld, onVisit(visit) {
    if (!visit) {
      panel.close();
      content.replaceChildren();
      return;
    }
    document.getElementById('world-visit-title').textContent = 'Prédio de ' + visit.officeName;
    const rooms = visit.interior?.rooms ?? [];
    const agents = visit.interior?.agents ?? [];
    content.replaceChildren(...rooms.map((room, index) => {
      const section = document.createElement('section');
      const title = document.createElement('h3');
      const list = document.createElement('ul');
      title.textContent = room.name;
      const occupants = agents.filter(agent => agent.room === index);
      for (const agent of occupants) {
        const item = document.createElement('li');
        item.textContent = agent.name + ' · ' + (states[agent.status] ?? 'Sem estado');
        list.append(item);
      }
      if (!occupants.length) {
        const item = document.createElement('li');
        item.textContent = 'Sem agentes';
        list.append(item);
      }
      section.append(title, list);
      return section;
    }));
    if (!rooms.length) content.textContent = 'Ainda não há salas para mostrar.';
    if (!panel.open) panel.showModal();
  } });
  document.getElementById('world-visit-leave').addEventListener('click', scene.leaveVisit);
  panel.addEventListener('cancel', event => { event.preventDefault(); scene.leaveVisit(); });
  scene.show();
} else window.CircuitScene.mount(document, hostedStreet ? { hostedStreet } : undefined).show();
