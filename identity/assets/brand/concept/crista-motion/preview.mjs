const stages = [...document.querySelectorAll("object[data-timeline]")];
const slider = document.querySelector("#timeline");
const display = document.querySelector("#time");
const playButton = document.querySelector("#play");
const replayButton = document.querySelector("#replay");
const speed = document.querySelector("#speed");
const seconds = new Intl.NumberFormat("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function readTracks(stage) {
  const scene = stage.contentDocument?.documentElement;
  if (!scene) return [];
  scene.dataset.surface = stage.closest(".dark") ? "dark" : "light";
  return scene.getAnimations({ subtree: true });
}

function loadTracks(stage, source) {
  return new Promise((resolve) => {
    stage.addEventListener("load", () => resolve(readTracks(stage)), { once: true });
    stage.addEventListener("error", () => resolve([]), { once: true });
    stage.data = source;
  });
}

// The office page refuses framed documents. The preview only loads the approved local SVG.
const source = new URL(stages[0].dataset.source, document.baseURI);
const embedded = source.protocol === "file:" ? source.href : await fetch(source).then(async (response) => {
  if (!response.ok) return null;
  const blob = await response.blob();
  return URL.createObjectURL(blob) + source.hash;
}).catch(() => null);
const tracks = embedded ? (await Promise.all(stages.map(stage => loadTracks(stage, embedded)))).flat() : [];
if (embedded?.startsWith("blob:")) URL.revokeObjectURL(embedded.split("#")[0]);
if (tracks.length) {
  const duration = Number(tracks[0].effect.getTiming().duration);
  let position = 0;
  let lastTick = null;
  let frame = null;

  function render() {
    for (const track of tracks) track.currentTime = position;
    slider.value = Math.round(position);
    display.value = `${seconds.format(position / 1000)} s / ${seconds.format(duration / 1000)} s`;
  }

  function pause() {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    lastTick = null;
    playButton.textContent = "Play sound";
  }

  function tick(now) {
    if (lastTick !== null) position = Math.min(duration, position + (now - lastTick) * Number(speed.value));
    lastTick = now;
    render();
    if (position === duration) {
      pause();
      return;
    }
    frame = requestAnimationFrame(tick);
  }

  function play() {
    if (position === duration) position = 0;
    playButton.textContent = "Pause";
    render();
    frame = requestAnimationFrame(tick);
  }

  for (const track of tracks) track.pause();
  slider.max = duration;
  for (const control of [playButton, replayButton, slider, speed]) control.disabled = false;

  playButton.addEventListener("click", () => {
    if (frame === null) play();
    else pause();
  });

  replayButton.addEventListener("click", () => {
    pause();
    position = 0;
    play();
  });

  slider.addEventListener("input", () => {
    pause();
    position = Number(slider.value);
    render();
  });

  play();
}
