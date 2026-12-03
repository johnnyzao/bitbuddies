import { aimCoins, createRewardTracks } from './rewards.js';
import { createNoticeArrival, NOTICE_ARRIVAL_MS } from './signal.js';

const $ = selector => document.querySelector(selector);
const $$ = selector => document.querySelectorAll(selector);
const stage = $('#context-stage');
const timeline = $('#timeline');
const query = new URLSearchParams(location.search);
const comparisonVariants = new Map([
    ['farol', { title: 'Lighthouse with T', path: 'adaptacao/farol-t.png', copy: 'Atlantic blue and flashlight reflex in the rim.' }],
    ['crista', { title: 'Lighthouse with crest', path: 'adaptacao/farol-crista.png', copy: 'It\'s the approved currency of BitBuddies.' }],
    ['t01', { title: 'T01', path: 'tostao.png', copy: 'Quinas\' original ton.' }]
]);
const coinVariant = comparisonVariants.get(query.get('moeda')) ?? comparisonVariants.get('crista');
const coinPath = coinVariant.path;
const cristaPath = '../assets/brand/crista/crista-animada.svg#simbolo';
const shortTime = 5200;
const readingTime = 10000;
const effects = {
    1: { title: 'Pop of recompensa', copy: 'The coin compresses, jumps and sits on the warning.', phases: [260, 820, 1550, 3150] },
    2: { title: 'Wallet pennies', copy: 'The coins fan out and fly to the balance display.', phases: [260, 820, 1550, 2750] },
    3: { title: 'The pay has arrived.', copy: 'The envelope compresses, opens and reveals the coin. The light marks the opening and the coins follow for the wallet.', phases: [260, 820, 1550, 3150] },
    4: { title: 'Signal Warning', copy: 'A short sign opens the warning. The currency, the value and the text follow.', phases: [100, 320, 820, 5820] }
};
const events = {
    salary: { amount: 2000, caption: 'Your pay has arrived!', description: 'Ordered monthly in his wallet.' },
    activity: { amount: 50, caption: 'Rewarded activity!', description: 'Another block of activity completed.' }
};
const state = {
    variant: 3, event: 'salary', time: 1600, speed: 1, playing: false, loop: false,
    reduced: false, anticipation: true, particles: true, flight: true, sound: false
};
let scene;
let runtimeDuration = shortTime;
let previous = 0;
let frameId = 0;
let audio;

const fmt = value => Math.round(value).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
const seconds = time => (time / 1000).toFixed(2).replace('.', ',');
const isSinal = () => state.variant === 4;

function buildScene() {
    scene?.animations.forEach(animation => animation.cancel());
    const world = document.createElement('div');
    world.className = `world variant-${state.variant}`;
    const rewardMarkup = `
        <div class="floor-shadow"></div>
        ${state.variant === 3 ? `
        <div class="envelope" aria-hidden="true">
            <div class="envelope-body"></div><div class="flap"></div><div class="envelope-front"></div>
            <img class="seal" src="${cristaPath}" alt="">
        </div>` : ''}
        <div class="hero"><img class="coin" src="${coinPath}" alt=""></div>
        <div class="notice">
            <strong class="caption"></strong>
            <strong class="value"><span class="number"></span> <span class="unit">coins</span></strong>
            <p class="description"></p>
        </div>`;
    const sinalMarkup = `
        <div class="sinal">
            <div class="sinal-notice-panel"></div><div class="sinal-notice-beacon"></div>
            <div class="sinal-notice-header">Recompensa</div>
            <div class="sinal-content">
                <img class="coin sinal-notice-art" src="${coinPath}" width="32" height="32" alt="">
                <div>
                    <h3 class="caption sinal-notice-title"></h3>
                    <strong class="value sinal-notice-amount"><span class="number"></span> <span class="unit">coins</span></strong>
                    <p class="description sinal-notice-reading"></p>
                </div>
            </div>
            <div class="sinal-notice-time" aria-hidden="true"><i></i></div>
        </div>`;
    world.innerHTML = `
        <span class="scene-tag">BitBuddies Office</span>
        <div class="wallet">
            <small>Wallet</small>
            <div class="wallet-line"><img class="coin" src="${coinPath}" alt="" width="32" height="32"><strong class="balance"></strong></div>
            <span class="wallet-gain" aria-hidden="true"></span>
        </div>
        ${isSinal() ? sinalMarkup : rewardMarkup}`;
    stage.replaceChildren(world);
    const elements = Object.fromEntries(['caption', 'number', 'description', 'wallet-gain', 'balance'].map(name => [name, world.querySelector('.' + name)]));
    const tracks = isSinal() ? buildSinalTracks(world) : createRewardTracks(world, state.variant, coinPath);
    scene = { world, elements, ...tracks };
    runtimeDuration = isSinal() ? NOTICE_ARRIVAL_MS + readingTime : shortTime;
    timeline.max = runtimeDuration;
    $('#layers').hidden = isSinal();
    $('[data-phase="3"]').textContent = isSinal() ? 'Reading' : 'Wallet';
    resizeScene();
}

function buildSinalTracks(world) {
    const notice = world.querySelector('.sinal');
    const animations = createNoticeArrival(notice);
    const clock = notice.querySelector('.sinal-notice-time i').animate(
        [{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }],
        { delay: NOTICE_ARRIVAL_MS, duration: readingTime, fill: 'both' }
    );
    clock.pause();
    animations.push(clock);
    return { animations, coins: [] };
}

function resizeScene() {
    const width = stage.clientWidth;
    if (!width) return;
    const logicalWidth = Math.max(350, width);
    const scale = width / logicalWidth;
    scene.world.style.width = logicalWidth + 'px';
    scene.world.style.height = stage.clientHeight / scale + 'px';
    scene.world.style.transform = `scale(${scale})`;
    aimCoins(scene.world, scene.coins);
}

function render() {
    const { world, animations, elements } = scene;
    const t = state.time;
    const signal = isSinal();
    const visualTime = state.reduced ? (signal ? NOTICE_ARRIVAL_MS : 1600) :
        (signal || state.anticipation ? t : Math.max(760, t));
    for (const animation of animations) animation.currentTime = visualTime;
    world.classList.toggle('reduced', state.reduced);
    world.classList.toggle('no-particles', !state.particles || state.reduced);
    world.classList.toggle('no-flight', !state.flight || state.reduced);
    const { amount, caption, description } = events[state.event];
    const progress = signal || state.reduced ? 1 : Math.max(0, Math.min(1, (t - 830) / 610));
    const walletTime = state.variant === 2 ? 2750 : 3100;
    elements.caption.textContent = caption;
    elements.description.textContent = description;
    elements.number.textContent = '+' + fmt(amount * (1 - (1 - progress) ** 3));
    elements['wallet-gain'].textContent = '+' + fmt(amount);
    elements.balance.textContent = fmt(2450 + (signal || t >= walletTime || state.reduced ? amount : 0));
    timeline.value = t;
    $('#time-output').textContent = `${seconds(t)} / ${seconds(runtimeDuration)} s`;
    $('#play').textContent = state.playing ? 'Pause' : 'Play sound';
}

function unlockAudio() {
    if (!state.sound || state.reduced || !window.AudioContext) return;
    audio ??= new AudioContext();
    audio.resume().catch(() => {});
}

function chime() {
    if (!state.sound || state.reduced || audio?.state !== 'running') return;
    [660, 880, 1320].forEach((frequency, index) => {
        const start = audio.currentTime + index * .075;
        const tone = audio.createOscillator();
        const gain = audio.createGain();
        tone.frequency.value = frequency;
        gain.gain.setValueAtTime(0, start);
        gain.gain.linearRampToValueAtTime(.035, start + .012);
        gain.gain.exponentialRampToValueAtTime(.0001, start + .28);
        tone.connect(gain);
        gain.connect(audio.destination);
        tone.start(start);
        tone.stop(start + .3);
        tone.onended = () => { tone.disconnect(); gain.disconnect(); };
    });
}

function frame(now) {
    const before = state.time;
    state.time = Math.min(runtimeDuration, before + Math.min(Math.max(0, now - previous), 100) * state.speed);
    previous = now;
    const soundTime = isSinal() ? NOTICE_ARRIVAL_MS : 850;
    if (before < soundTime && state.time >= soundTime) chime();
    if (state.time >= runtimeDuration) {
        if (state.loop) state.time = 0;
        else state.playing = false;
    }
    render();
    frameId = state.playing ? requestAnimationFrame(frame) : 0;
}

function stop() {
    state.playing = false;
    cancelAnimationFrame(frameId);
    frameId = 0;
}

function setReduced(reduced) {
    state.reduced = reduced;
    $('#reduced').checked = reduced;
    if (reduced) stop();
    $('#play').disabled = reduced;
    $('#replay').disabled = reduced;
    timeline.disabled = reduced;
    $$('.phases button').forEach(button => { button.disabled = reduced; });
    $('#layers').disabled = reduced;
    $('#loop').disabled = reduced;
    $('#speed').disabled = reduced;
    render();
}

function play(restart) {
    if (state.reduced) {
        render();
        return;
    }
    stop();
    if (restart || state.time >= runtimeDuration) state.time = 0;
    unlockAudio();
    state.playing = true;
    previous = performance.now();
    render();
    frameId = requestAnimationFrame(frame);
}

function seek(value) {
    stop();
    state.time = value;
    render();
}

function pressed(selector, selected) {
    $$(selector).forEach(button => button.setAttribute('aria-pressed', button === selected));
}

$$('[data-select]').forEach(button => button.onclick = () => {
    state.variant = Number(button.dataset.select);
    const { title, copy } = effects[state.variant];
    pressed('[data-select]', button);
    $('#selected-title').textContent = title;
    $('#effect-copy').textContent = copy;
    buildScene();
    play(true);
});
$$('[data-event]').forEach(button => button.onclick = () => {
    state.event = button.dataset.event;
    pressed('[data-event]', button);
    play(true);
});
function setTheme(theme) {
    document.documentElement.dataset.theme = theme;
    const mark = $('#marca');
    mark.src = mark.src.split('#')[0] + '#' + theme;
    $('.comparison-link').href = `adaptacao/?tema=${theme}`;
    pressed('button[data-theme]', $(`button[data-theme="${theme}"]`));
}

$$('button[data-theme]').forEach(button => button.onclick = () => setTheme(button.dataset.theme));
$('#replay').onclick = () => play(true);
$('#play').onclick = () => state.playing ? seek(state.time) : play(false);
timeline.oninput = () => seek(Number(timeline.value));
$('#speed').onchange = event => { state.speed = Number(event.target.value); };
$$('[data-phase]').forEach(button => button.onclick = () => seek(effects[state.variant].phases[button.dataset.phase]));
$$('[data-effect]').forEach(input => input.onchange = () => { state[input.dataset.effect] = input.checked; render(); });
$('#loop').onchange = event => { state.loop = event.target.checked; };
$('#sound').onchange = event => { state.sound = event.target.checked; unlockAudio(); };
$('#reduced').onchange = event => setReduced(event.target.checked);
if (coinVariant) {
    $$('.coin-reference img').forEach(image => { image.src = coinPath; });
    $('.coin-reference > img').alt = 'Toast · ' + coinVariant.title;
    $('#coin-title').textContent = coinVariant.title;
    $('.coin-reference p').textContent = coinVariant.copy;
}
setTheme(query.get('tema') === 'noite' ? 'noite' : 'dia');
buildScene();
setReduced(state.reduced);
new ResizeObserver(resizeScene).observe(stage);
