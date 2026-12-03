import { CAR_HEIGHT, CAR_PHASE_DISTANCE, CAR_WIDTH, CAR_WHEEL_PHASES, carProfiles, carWheelPhase, loadCarProfiles, paintCar } from '../../assets/workspace/concept/exterior/carros/frota.js';
import { paintFarolPaving, paintFarolRoad, roadHeight } from '../../assets/workspace/concept/exterior/rua.js';
import { paintFarolGrass, paintFarolProp } from '../../assets/workspace/concept/exterior/jardim.js';

const root = document.documentElement;
const road = document.querySelector('#road');
const roadView = document.querySelector('.road-view');
const ctx = road.getContext('2d', { alpha: false });
const scene = document.createElement('canvas');
const scenery = scene.getContext('2d', { alpha: false });
const profile = document.querySelector('#profile');
const inspector = profile.getContext('2d');
const cards = document.querySelector('#fleet');
const play = document.querySelector('#play');
const step = document.querySelector('#step');
const speed = document.querySelector('#speed');
const status = document.querySelector('#load-status');
const phaseLabel = document.querySelector('#phase');
const factor = new Intl.NumberFormat('pt-PT', { maximumFractionDigits: 2 });
const first = carProfiles.findIndex(({ file }) => file === 'citroen-saxo-1998');
const ordered = [...carProfiles.slice(first), ...carProfiles.slice(0, first)];
const fleet = ordered.map((car, index) => ({ ...car, direction: index % 2 === 0 ? 1 : -1 }));
const lanes = [-1, 1].map(facing => fleet.filter(car => car.direction === facing));
let playing = true;
let animated = true;
let ready = false;
let seconds = 0;
let lastTime;
let request = 0;
let selected = 0;
let direction = 1;
let streetY = 0;

const speedOf = car => car.direction === 1 ? 39 : 34;
const distanceOf = car => seconds * speedOf(car);
const phaseAt = distance => animated ? carWheelPhase(distance) : 0;
const profileUrl = car => '../../assets/workspace/concept/exterior/carros/' + car.file + '.png';

function pressed(selector, active) {
  for (const button of document.querySelectorAll(selector)) {
    button.setAttribute('aria-pressed', String(button === active));
  }
}

function paintScene() {
  const { width, height } = scene;
  streetY = Math.round((height - roadHeight) / 2);
  scenery.imageSmoothingEnabled = false;
  paintFarolGrass(scenery, 0, 0, width, height);
  paintFarolPaving(scenery, 0, Math.max(0, streetY - 16), width, 16);
  paintFarolPaving(scenery, 0, streetY + roadHeight + 4, width, 15);
  const crossing = Math.round(width * .52) - 15;
  paintFarolPaving(scenery, crossing, 0, 30, streetY);
  paintFarolPaving(scenery, crossing, streetY + roadHeight, 30, height - streetY - roadHeight);
  paintFarolRoad(scenery, 0, streetY, width, roadHeight, crossing);
  for (let x = 33; x < width; x += 92) {
    if (x + 25 >= crossing && x - 25 <= crossing + 30) continue;
    paintFarolProp(scenery, 'tree', x, streetY - 17, x);
    paintFarolProp(scenery, 'lavender', x + 17, streetY + roadHeight + 28, x);
  }
  if (root.dataset.theme === 'noite') {
    scenery.fillStyle = '#142a4f87';
    scenery.fillRect(0, 0, width, height);
  }
}

function drawRoad() {
  ctx.drawImage(scene, 0, 0);
  const trackLength = road.width + CAR_WIDTH;
  for (const [lane, cars] of lanes.entries()) {
    const y = streetY + (lane === 0 ? 13 : 57);
    for (const [slot, car] of cars.entries()) {
      const distance = distanceOf(car);
      const travel = car.direction * distance + (slot + .5) * trackLength / cars.length;
      const x = Math.round(((travel % trackLength) + trackLength) % trackLength - CAR_WIDTH);
      if (root.dataset.theme === 'noite') {
        const nose = x + (car.direction === 1 ? CAR_WIDTH - 3 : 3);
        ctx.fillStyle = '#ffd8902c';
        ctx.fillRect(nose + (car.direction === 1 ? 0 : -14), y + 10, 14, 7);
        ctx.fillStyle = '#ffe4a449';
        ctx.fillRect(nose + (car.direction === 1 ? 0 : -7), y + 11, 7, 4);
      }
      paintCar(ctx, car.image, phaseAt(distance), car.direction, x, y);
    }
  }
}

function syncRoadSize() {
  const scale = roadView.clientWidth >= 700 ? 2 : 1;
  road.width = scene.width = Math.ceil(roadView.clientWidth / scale);
  road.height = scene.height = Math.ceil(roadView.clientHeight / scale);
  road.style.width = road.width * scale + 'px';
  road.style.height = road.height * scale + 'px';
  ctx.imageSmoothingEnabled = false;
  paintScene();
  if (ready) drawRoad();
}

function render() {
  if (!ready) return;
  drawRoad();
  const active = fleet[selected];
  const phase = phaseAt(distanceOf(active));
  inspector.clearRect(0, 0, CAR_WIDTH, CAR_HEIGHT);
  paintCar(inspector, active.image, phase, direction, 0, 0);
  phaseLabel.textContent = animated
    ? String(phase + 1).padStart(2, '0') + ' / ' + CAR_WHEEL_PHASES
    : 'Rodas fixas';

  for (const car of fleet) {
    const frame = phaseAt(distanceOf(car));
    if (frame === car.previousFrame) continue;
    car.context.clearRect(0, 0, CAR_WIDTH, CAR_HEIGHT);
    paintCar(car.context, car.image, frame, 1, 0, 0);
    car.previousFrame = frame;
  }
}

function tick(time) {
  if (lastTime !== undefined) seconds += Math.min((time - lastTime) / 1000, .1) * Number(speed.value);
  lastTime = time;
  render();
  request = requestAnimationFrame(tick);
}

function syncPlayback() {
  cancelAnimationFrame(request);
  lastTime = undefined;
  play.firstElementChild.textContent = playing ? 'Ⅱ' : '▶';
  document.querySelector('#play-label').textContent = playing ? 'Pause' : 'Play sound';
  step.disabled = !ready || !animated;
  if (ready && playing && !document.hidden) request = requestAnimationFrame(tick);
}

function select(index) {
  selected = index;
  const car = fleet[index];
  pressed('.car-tile', car.button);
  document.querySelector('#car-make').textContent = car.make;
  document.querySelector('#car-name').textContent = car.model;
  profile.setAttribute('aria-label', 'Perfil do ' + car.make + ' ' + car.model);
  document.querySelector('#download').href = profileUrl(car);
  document.querySelector('#download-frames').href = car.sheet;
  render();
}

function addTile(car, index) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'car-tile';
  button.style.setProperty('--paint', car.paint);
  button.innerHTML = '<span class="plate"><canvas width="58" height="24" aria-hidden="true"></canvas></span>'
    + '<span class="label"><span class="make"></span><span class="model"></span></span>';
  button.querySelector('.make').textContent = car.make;
  button.querySelector('.model').textContent = car.model;
  button.setAttribute('aria-pressed', String(index === selected));
  button.addEventListener('click', () => select(index));
  car.button = button;
  car.context = button.querySelector('canvas').getContext('2d');
  car.context.imageSmoothingEnabled = false;
  cards.append(button);
}

for (const button of document.querySelectorAll('button[data-theme]')) {
  button.addEventListener('click', () => {
    const theme = button.dataset.theme;
    root.dataset.theme = theme;
    document.querySelector('#brand').src = '../../assets/brand/crista/crista-animada.svg#' + theme;
    pressed('button[data-theme]', button);
    paintScene();
    render();
  });
}

for (const button of document.querySelectorAll('[data-wheels]')) {
  button.addEventListener('click', () => {
    animated = button.dataset.wheels === 'animated';
    pressed('[data-wheels]', button);
    step.disabled = !ready || !animated;
    render();
  });
}

for (const button of document.querySelectorAll('[data-zoom]')) {
  button.addEventListener('click', () => {
    const zoom = Number(button.dataset.zoom);
    pressed('[data-zoom]', button);
    profile.style.width = CAR_WIDTH * zoom + 'px';
    profile.style.height = CAR_HEIGHT * zoom + 'px';
  });
}

for (const button of document.querySelectorAll('[data-dir]')) {
  button.addEventListener('click', () => {
    direction = Number(button.dataset.dir);
    pressed('[data-dir]', button);
    render();
  });
}

play.addEventListener('click', () => {
  playing = !playing;
  syncPlayback();
});
step.addEventListener('click', () => {
  playing = false;
  const currentDistance = distanceOf(fleet[selected]);
  const nextPhase = Math.floor(currentDistance / CAR_PHASE_DISTANCE) + 1;
  seconds = (nextPhase + .000001) * CAR_PHASE_DISTANCE / speedOf(fleet[selected]);
  syncPlayback();
  render();
});
speed.addEventListener('input', () => {
  document.querySelector('#speed-value').value = factor.format(Number(speed.value)) + '×';
});
document.addEventListener('visibilitychange', syncPlayback);
new ResizeObserver(syncRoadSize).observe(roadView);

async function load() {
  try {
    const images = loadCarProfiles();
    await Promise.all(images.map(image => image.decode()));
    for (const [index, car] of ordered.entries()) {
      fleet[index].image = images[carProfiles.indexOf(car)];
    }
    fleet.forEach(addTile);
    inspector.imageSmoothingEnabled = false;
    syncRoadSize();
    ready = true;
    status.hidden = true;
    play.disabled = false;
    speed.disabled = false;
    select(0);
    syncPlayback();
  } catch (error) {
    status.textContent = 'Could not load sprites.';
    console.error(error);
  }
}

load();
