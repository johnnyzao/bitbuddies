const assets = "../assets/agents/concept/elenco-bitbuddies/";
const agents = [
  { id: "bitbuddies", name: "BitBuddies", room: "Reception", state: "working", x: 30, y: 69.5,
    task: "Organize team requests", note: "Sending a new request to the O.R." },
  { id: "latina", name: "Latina", room: "Operations", state: "working", x: 28, y: 29,
    task: "Prepare Search", note: "Grouping the collected references for the next revision." },
  { id: "lume", name: "Lume", room: "Recarga", state: "resting", x: 65, y: 72,
    task: "Em pausa no posto of recarga", note: "Previous session completed. Available for next request." },
  { id: "austral", name: "BitBuddies Austral", room: "Operations", state: "working", x: 46, y: 29.5,
    task: "Validate integration", note: "Running checks before sending the work for review." },
  { id: "dobra-solar", name: "Dobra Solar", room: "Review", state: "resting", x: 45, y: 74,
    task: "Waiting for a new session", note: "The latest revision is already available in the activity register." },
  { id: "arco", name: "Arco", room: "Oficina", state: "waiting", x: 65, y: 36.5,
    task: "Rever a paleta da oficina", note: "The light samples are ready for review.", seenNote: "Request for revision has already been seen. Session is paused." },
];

const events = [
  { time: "08:21", agent: "arco", text: "Requested review of the workshop palette" },
  { time: "08:18", agent: "austral", text: "The integration validation began" },
  { time: "08:15", agent: "bitbuddies", text: "You got a request from the team." },
  { time: "08:12", agent: "latina", text: "Gathered the search references" },
  { time: "08:09", agent: "dobra-solar", text: "The review of the scenario concluded" },
  { time: "08:04", agent: "lume", text: "Returned to recharge station" },
];

const states = {
  working: { label: "Working", count: "working" },
  waiting: { label: "Ask for attention", count: "a aguardar" },
  resting: { label: "Pausing", count: "in pausa" },
};

const views = {
  mapa: { title: "Office", subtitle: "Your workspace" },
  equipa: { title: "Team", subtitle: "Workstations" },
  atividade: { title: "Activity", subtitle: "Office log" },
};

const byId = id => document.getElementById(id);
const workspace = document.querySelector(".workspace");
const layout = document.querySelector(".layout");
const panels = {
  map: document.querySelector(".map"),
  roster: document.querySelector(".roster"),
  activity: document.querySelector(".activity"),
  detail: document.querySelector(".detail"),
};
const viewport = byId("viewport");
const scene = byId("scene");
const routes = [...document.querySelectorAll("[data-view]")];
const agentById = id => agents.find(agent => agent.id === id);
const imageFor = agent => `${assets}${agent.id}.png`;
let selected = agentById("arco");
let view = "mapa";
let zoom = 1;
let panX = 0;
let panY = 0;
let drag = null;

function renderAgents() {
  byId("markers").innerHTML = agents.map(agent => `
    <button class="marker ${agent.state}" data-agent="${agent.id}" type="button"
      style="--x:${agent.x}%;--y:${agent.y}%" aria-label="${agent.name}, ${agent.room}, ${states[agent.state].label}">
      <img src="${imageFor(agent)}" alt="" draggable="false">
      <span class="marker-label" aria-hidden="true">${agent.name}</span>
    </button>`).join("");

  byId("agent-list").innerHTML = agents.map(agent => `
    <li><button class="agent-row" type="button" data-agent="${agent.id}">
      <span class="avatar"><img src="${imageFor(agent)}" alt=""></span>
      <span><span class="agent-name">${agent.name}</span><span class="agent-room">${agent.room}</span></span>
      <span class="state ${agent.state}">${states[agent.state].label}</span>
    </button></li>`).join("");
}

function renderEvents() {
  byId("events").innerHTML = events.map(event => {
    const agent = agentById(event.agent);
    return `
      <li><button class="event" type="button" data-agent="${agent.id}">
        <time datetime="${event.time}">${event.time}</time>
        <span class="avatar"><img src="${imageFor(agent)}" alt=""></span>
        <span class="event-copy"><strong>${event.text}</strong><small>${agent.name} · ${agent.room}</small></span>
      </button></li>`;
  }).join("");
}

function renderSummary() {
  byId("summary").innerHTML = Object.entries(states).map(([state, copy]) => {
    const count = agents.filter(agent => agent.state === state).length;
    return `<li class="${state}"><strong>${count}</strong> ${copy.count}</li>`;
  }).join("");
}

function renderSelection() {
  const attention = selected.state === "waiting";
  for (const button of layout.querySelectorAll("[data-agent]")) {
    button.setAttribute("aria-pressed", String(button.dataset.agent === selected.id));
  }
  byId("detail-image").src = imageFor(selected);
  byId("detail-room").textContent = selected.room;
  byId("detail-name").textContent = selected.name;
  byId("detail-task").textContent = selected.task;
  byId("detail-state").className = `state ${selected.state}`;
  byId("detail-state").textContent = states[selected.state].label;
  byId("detail-note").className = `session-note ${selected.state}`;
  byId("detail-note").textContent = selected.note;
  byId("acknowledge").hidden = !attention;
}

function sceneWidth() {
  return Math.max(viewport.clientWidth, viewport.clientHeight * 1586 / 992) * zoom;
}

function updateCamera() {
  const width = sceneWidth();
  const maxX = Math.max(0, (width - viewport.clientWidth) / 2);
  const maxY = Math.max(0, (width * 992 / 1586 - viewport.clientHeight) / 2);
  panX = Math.min(maxX, Math.max(-maxX, panX));
  panY = Math.min(maxY, Math.max(-maxY, panY));
  scene.style.setProperty("--scene-width", `${width}px`);
  scene.style.setProperty("--pan-x", `${panX}px`);
  scene.style.setProperty("--pan-y", `${panY}px`);
  byId("zoom-reset").textContent = `${Math.round(zoom * 100)}%`;
  byId("zoom-out").disabled = zoom <= 1;
  byId("zoom-in").disabled = zoom >= 2;
}

function resetCamera() {
  zoom = 1;
  panX = 0;
  panY = 0;
  updateCamera();
}

function changeZoom(delta) {
  const next = Math.min(2, Math.max(1, zoom + delta));
  panX *= next / zoom;
  panY *= next / zoom;
  zoom = next;
  updateCamera();
}

function applyView() {
  const requested = new URLSearchParams(location.search).get("vista");
  view = Object.hasOwn(views, requested) ? requested : "mapa";
  workspace.dataset.layout = view;
  byId("view-title").textContent = views[view].title;
  byId("section-label").textContent = views[view].subtitle;
  for (const link of routes) {
    if (link.dataset.view === view) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  panels.roster.hidden = view === "atividade";
  panels.activity.hidden = view !== "atividade";
  if (view === "equipa") layout.prepend(panels.roster);
  if (view === "atividade") layout.prepend(panels.activity);
  if (view === "mapa") layout.prepend(panels.map);
  resetCamera();
}

function openView(url) {
  if (location.href !== url) history.pushState(null, "", url);
  applyView();
}

document.querySelector(".bar").addEventListener("click", event => {
  const link = event.target.closest("a");
  if (!link || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  openView(link.href);
});
window.addEventListener("popstate", applyView);

layout.addEventListener("click", event => {
  const button = event.target.closest("[data-agent]");
  if (!button) return;
  selected = agentById(button.dataset.agent);
  renderSelection();
  byId("announcement").textContent = `Session ${selected.name}. ${states[selected.state].label}.`;
  if (matchMedia("(max-width: 740px)").matches) {
    byId("detail-title").focus({ preventScroll: true });
    panels.detail.scrollIntoView({ block: "nearest" });
  }
});

byId("lighting").addEventListener("click", () => {
  const night = viewport.dataset.light !== "noite";
  viewport.dataset.light = night ? "noite" : "dia";
  byId("lighting").setAttribute("aria-pressed", String(night));
  byId("lighting").firstElementChild.textContent = night ? "☾" : "☀";
  byId("lighting-label").textContent = night ? "Night" : "Day";
});

byId("locate").addEventListener("click", () => {
  if (view !== "mapa") openView(new URL("?vista=mapa", location.href).href);
  zoom = 1.5;
  const width = sceneWidth();
  panX = (0.5 - selected.x / 100) * width;
  panY = (0.5 - selected.y / 100) * width * 992 / 1586;
  updateCamera();
  viewport.querySelector(`[data-agent="${selected.id}"]`).focus({ preventScroll: true });
  viewport.scrollIntoView({ block: "nearest" });
});

byId("acknowledge").addEventListener("click", () => {
  selected.state = "resting";
  selected.note = selected.seenNote;
  renderAgents();
  renderSummary();
  renderSelection();
  byId("locate").focus();
  byId("announcement").textContent = `Application for ${selected.name} marcado como visto.`;
});

byId("zoom-out").addEventListener("click", () => changeZoom(-0.25));
byId("zoom-in").addEventListener("click", () => changeZoom(0.25));
byId("zoom-reset").addEventListener("click", resetCamera);
viewport.addEventListener("pointerdown", event => {
  if (event.button !== 0 || event.target.closest("button")) return;
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
  viewport.setPointerCapture(event.pointerId);
  viewport.classList.add("is-dragging");
});
viewport.addEventListener("pointermove", event => {
  if (drag?.id !== event.pointerId) return;
  panX += event.clientX - drag.x;
  panY += event.clientY - drag.y;
  drag.x = event.clientX;
  drag.y = event.clientY;
  updateCamera();
});
viewport.addEventListener("lostpointercapture", () => {
  drag = null;
  viewport.classList.remove("is-dragging");
});

renderAgents();
renderEvents();
renderSummary();
renderSelection();
applyView();
new ResizeObserver(updateCamera).observe(viewport);
