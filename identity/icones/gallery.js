const themes = document.querySelectorAll('.themes button');
const brandImage = document.querySelector('.brand img');
const stateLabel = document.querySelector('#current-state');
const stateDetails = document.querySelector('#state-details');
const sceneIcons = document.querySelectorAll('.scene-state');
const stateButtons = [];
const frameLabel = document.querySelector('#frame-label');
const play = document.querySelector('#play');
let currentFrame = 0;
let timer = null;

function createCanvas(icon, className) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 16;
  canvas.dataset.icone = icon;
  canvas.className = className;
  canvas.setAttribute('aria-hidden', 'true');
  return canvas;
}

function createSample(id, name) {
  const sample = document.createElement('div');
  sample.className = 'drawing';
  sample.append(createCanvas(id, 'enlarged'), createCanvas(id, 'native'));

  const caption = document.createElement('span');
  caption.className = 'icon-name';
  caption.textContent = name;
  return [sample, caption];
}

function paintIcons() {
  document.querySelectorAll('canvas[data-icone]').forEach((canvas) => {
    const frame = canvas.closest('.mini-toolbar') ? 0 : currentFrame;
    drawSampleIcon(canvas, getComputedStyle(canvas).color, frame);
  });
}

function showFrame(frame) {
  currentFrame = frame;
  frameLabel.textContent = frame === 0 ? 'Rest pose' : `Frame ${frame + 1} of ${durations.length}`;
  paintIcons();
}

function nextFrame() {
  showFrame((currentFrame + 1) % durations.length);
}

function pause() {
  clearTimeout(timer);
  timer = null;
  play.textContent = 'Play';
}

function scheduleFrame() {
  timer = setTimeout(() => {
    nextFrame();
    scheduleFrame();
  }, durations[currentFrame]);
}

function start() {
  play.textContent = 'Pause';
  scheduleFrame();
}

function selectState(id, name, details) {
  stateLabel.textContent = name;
  stateDetails.textContent = details;
  sceneIcons.forEach((canvas) => { canvas.dataset.icone = id; });
  stateButtons.forEach((button) => {
    button.setAttribute('aria-pressed', String(button.value === id));
  });
  paintIcons();
}

const controlList = document.querySelector('#control-grid');
for (const [id, name] of controls) {
  const item = document.createElement('li');
  item.className = 'card';
  item.append(...createSample(id, name));
  controlList.append(item);
}

const stateList = document.querySelector('#state-grid');
for (const [id, name, details] of states) {
  const item = document.createElement('li');
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'card';
  button.value = id;
  button.setAttribute('aria-pressed', String(id === 'em-espera'));
  button.append(...createSample(id, name));
  button.addEventListener('click', () => selectState(id, name, details));
  stateButtons.push(button);
  item.append(button);
  stateList.append(item);
}

for (const button of themes) {
  button.addEventListener('click', () => {
    const theme = button.dataset.theme;
    document.documentElement.dataset.theme = theme;
    brandImage.src = brandImage.src.split('#')[0] + '#' + theme;
    themes.forEach((option) => option.setAttribute('aria-pressed', String(option === button)));
    paintIcons();
  });
}

play.addEventListener('click', () => {
  if (timer === null) start();
  else pause();
});
document.querySelector('#step-forward').addEventListener('click', () => {
  pause();
  nextFrame();
});
document.querySelector('#rest-pose').addEventListener('click', () => {
  pause();
  showFrame(0);
});
showFrame(0);
start();
