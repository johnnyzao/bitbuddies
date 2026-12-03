const scenes = new Map(
  Array.from(document.querySelectorAll('[data-scene]'), scene => [scene.dataset.scene, scene]),
);
const links = Array.from(document.querySelectorAll('[data-go]'));
const status = document.querySelector('[data-status]');
const visited = new Set();
const stationNames = ['BitBuddies', 'Latina', 'Arco'];
let activeScene;
let stopAnimation;

function setStatus(message) {
  status.textContent = message;
}

function playAnimation(scene, duration, settle) {
  stopAnimation?.();
  const finish = () => {
    window.clearTimeout(timer);
    scene.classList.remove('in-motion');
    stopAnimation = undefined;
    settle();
  };
  const timer = window.setTimeout(finish, duration);

  // Commit the resting pose before starting another performance on the same element.
  scene.getBoundingClientRect();
  scene.classList.add('in-motion');
  stopAnimation = finish;
}

function setOfficeLights(scene, enabled, animate) {
  stopAnimation?.();
  scene.dataset.light = enabled ? 'on' : 'off';
  scene.querySelector('[data-label]').textContent = enabled ? 'Turn off the lights' : 'Lights on';
  if (enabled && animate) {
    setStatus('Turning on the office lights');
    playAnimation(scene, 3000, () => setStatus('Office lights on'));
    return;
  }
  setStatus(enabled ? 'Office lights on' : 'Lights off');
}

function greet(scene) {
  stopAnimation?.();
  scene.classList.toggle('responded');
  playAnimation(scene, 2550, () => setStatus('Mascot greeting'));
}

function setStation(scene, station) {
  scene.dataset.station = String(station);
  setStatus(`Request at the station of ${stationNames[station - 1]}`);
}

function passPiece(scene) {
  stopAnimation?.();
  setStation(scene, 1);
  setStatus('Passing the request between stations');
  playAnimation(scene, 3000, () => setStation(scene, 3));
}

function showScene() {
  const requested = new URLSearchParams(location.search).get('cena');
  const name = scenes.has(requested) ? requested : 'oficina';
  const scene = scenes.get(name);
  if (activeScene === scene) return;

  stopAnimation?.();
  activeScene = scene;
  document.body.dataset.concept = name;
  for (const item of scenes.values()) item.hidden = item !== scene;
  for (const link of links) {
    if (link.dataset.go === name) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }

  const firstVisit = !visited.has(name);
  visited.add(name);
  document.title = `BitBuddies · ${links.find(link => link.dataset.go === name).querySelector('.nav-full').textContent}`;

  switch (name) {
    case 'oficina':
      setOfficeLights(scene, scene.dataset.light === 'on', firstVisit);
      break;
    case 'mascote':
      setStatus('The mascot is at the door');
      if (firstVisit) greet(scene);
      break;
    case 'equipa':
      if (firstVisit) passPiece(scene);
      else setStation(scene, Number(scene.dataset.station));
      break;
  }
}

for (const link of links) {
  link.addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (link.href === location.href) return;
    history.pushState(null, '', link.href);
    showScene();
  });
}

for (const [name, scene] of scenes) {
  const button = scene.querySelector('[data-action]');
  button.disabled = false;
  button.addEventListener('click', () => {
    switch (name) {
      case 'oficina':
        setOfficeLights(scene, scene.dataset.light === 'off', true);
        break;
      case 'mascote':
        greet(scene);
        break;
      case 'equipa':
        passPiece(scene);
        break;
    }
  });
}

window.addEventListener('popstate', showScene);
showScene();
