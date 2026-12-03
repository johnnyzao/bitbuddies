/* Snapshot generated from bitbuddies-frontend/src/ui/component-motion.ts */
(() => {
const componentMotion = Object.freeze({
    menuEnter: 170,
    menuExit: 110,
    loadingDelay: 120
});
function styleNativeSelect(select) {
    select.classList.add('bb-native-select');
    let motion;
    select.addEventListener('change', ()=>{
        motion?.cancel();
        motion = select.animate([
            {
                boxShadow: 'inset 0 -2px var(--bitbuddies-color-focus)'
            },
            {
                boxShadow: 'inset 0 0 transparent'
            }
        ], {
            duration: 135,
            easing: 'ease-out'
        });
    });
}
function scrollbarGeometry(height, content, track, position) {
    const range = Math.max(0, content - height);
    const thumb = range ? Math.min(track, Math.max(28, track * height / content)) : track;
    const travel = Math.max(0, track - thumb);
    const fraction = range ? Math.max(0, Math.min(1, position / range)) : 0;
    return {
        range,
        thumb,
        travel,
        fraction
    };
}
function attachScrollbar(viewport, label) {
    const frame = document.createElement('div');
    frame.className = 'bb-scroll';
    const rail = document.createElement('div');
    rail.className = 'bb-scroll__rail';
    rail.hidden = true;
    const thumb = document.createElement('div');
    thumb.className = 'bb-scroll__thumb';
    thumb.tabIndex = 0;
    thumb.setAttribute('role', 'scrollbar');
    thumb.setAttribute('aria-label', label);
    thumb.setAttribute('aria-orientation', 'vertical');
    thumb.setAttribute('aria-controls', viewport.id);
    thumb.setAttribute('aria-valuemin', '0');
    thumb.setAttribute('aria-valuemax', '100');
    const face = document.createElement('span');
    face.className = 'bb-scroll__face';
    face.setAttribute('aria-hidden', 'true');
    thumb.append(face);
    rail.append(thumb);
    frame.append(viewport, rail);
    const listeners = new AbortController();
    const { signal } = listeners;
    let geometry = scrollbarGeometry(0, 0, 0, 0);
    let drag;
    function release(id) {
        if (drag?.id !== id) return;
        drag = undefined;
        delete thumb.dataset.grabbed;
        if (thumb.hasPointerCapture(id)) thumb.releasePointerCapture(id);
    }
    function sync() {
        const overflow = viewport.clientHeight > 0 && viewport.scrollHeight > viewport.clientHeight;
        if (!overflow && drag) release(drag.id);
        if (!overflow && document.activeElement === thumb) viewport.focus({
            preventScroll: true
        });
        rail.hidden = !overflow;
        geometry = scrollbarGeometry(viewport.clientHeight, viewport.scrollHeight, rail.clientHeight, viewport.scrollTop);
        thumb.style.height = `${geometry.thumb}px`;
        thumb.style.transform = `translateY(${geometry.travel * geometry.fraction}px)`;
        thumb.setAttribute('aria-valuenow', String(Math.round(100 * geometry.fraction)));
    }
    const setPosition = (position)=>{
        viewport.scrollTop = position;
        sync();
    };
    const observer = new ResizeObserver(sync);
    observer.observe(viewport);
    for (const child of viewport.children)observer.observe(child);
    viewport.addEventListener('scroll', sync, {
        passive: true,
        signal
    });
    thumb.addEventListener('pointerdown', (event)=>{
        if (!event.isPrimary || event.button !== 0 || !geometry.travel) return;
        event.preventDefault();
        thumb.focus({
            preventScroll: true
        });
        thumb.setPointerCapture(event.pointerId);
        drag = {
            id: event.pointerId,
            y: event.clientY,
            start: viewport.scrollTop,
            range: geometry.range,
            travel: geometry.travel
        };
        thumb.dataset.grabbed = 'true';
    }, {
        signal
    });
    thumb.addEventListener('pointermove', (event)=>{
        if (drag?.id === event.pointerId) setPosition(drag.start + (event.clientY - drag.y) * drag.range / drag.travel);
    }, {
        signal
    });
    for (const event of [
        'pointerup',
        'pointercancel',
        'lostpointercapture'
    ]){
        thumb.addEventListener(event, (e)=>release(e.pointerId), {
            signal
        });
    }
    rail.addEventListener('pointerdown', (event)=>{
        if (thumb.contains(event.target) || event.button !== 0) return;
        event.preventDefault();
        const direction = event.clientY < thumb.getBoundingClientRect().top ? -1 : 1;
        setPosition(viewport.scrollTop + direction * viewport.clientHeight * .85);
        thumb.focus({
            preventScroll: true
        });
    }, {
        signal
    });
    thumb.addEventListener('keydown', (event)=>{
        const now = viewport.scrollTop;
        const page = viewport.clientHeight * .85;
        const positions = {
            ArrowUp: now - 40,
            ArrowDown: now + 40,
            PageUp: now - page,
            PageDown: now + page,
            Home: 0,
            End: geometry.range
        };
        if (!Object.hasOwn(positions, event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        setPosition(positions[event.key]);
    }, {
        signal
    });
    return {
        el: frame,
        sync,
        dispose: ()=>{
            if (drag) release(drag.id);
            observer.disconnect();
            listeners.abort();
        }
    };
}
class ChoiceMenu {
    options;
    el = document.createElement('div');
    trigger = document.createElement('button');
    menu = document.createElement('div');
    valueLabel = document.createElement('span');
    items;
    outside;
    animation;
    open = false;
    constructor(id, label, options, onChange){
        this.options = options;
        this.el.className = 'bb-choice';
        this.trigger.type = 'button';
        this.trigger.className = 'bb-choice__trigger bb-press';
        this.trigger.setAttribute('aria-haspopup', 'menu');
        this.trigger.setAttribute('aria-controls', id);
        this.trigger.setAttribute('aria-expanded', 'false');
        this.trigger.setAttribute('aria-label', label);
        this.valueLabel.className = 'bb-choice__value';
        this.valueLabel.id = `${id}-value`;
        this.trigger.setAttribute('aria-describedby', this.valueLabel.id);
        const chevron = document.createElement('span');
        chevron.className = 'bb-choice__chevron';
        chevron.setAttribute('aria-hidden', 'true');
        this.trigger.append(this.valueLabel, chevron);
        this.menu.id = id;
        this.menu.className = 'bb-choice__menu';
        this.menu.setAttribute('role', 'menu');
        this.menu.setAttribute('aria-label', label);
        this.menu.hidden = true;
        this.items = options.map((option)=>{
            const item = document.createElement('button');
            item.type = 'button';
            item.tabIndex = -1;
            item.className = 'bb-choice__item';
            item.textContent = option.label;
            item.disabled = !!option.disabled;
            item.setAttribute('role', 'menuitemradio');
            item.setAttribute('aria-checked', 'false');
            item.addEventListener('click', ()=>{
                this.setValue(option.value);
                this.dismiss(true);
                onChange(option.value);
            });
            this.menu.append(item);
            return item;
        });
        const first = options.find((option)=>!option.disabled);
        if (first) this.setValue(first.value);
        else this.trigger.disabled = true;
        this.el.append(this.trigger, this.menu);
        this.trigger.addEventListener('click', ()=>this.open ? this.dismiss(true) : this.show('selected'));
        this.el.addEventListener('focusout', ()=>queueMicrotask(()=>{
                if (!this.el.contains(document.activeElement)) this.dismiss();
            }));
        this.el.addEventListener('keydown', (event)=>this.keydown(event));
    }
    setValue(value) {
        const index = this.options.findIndex((option)=>option.value === value);
        if (index < 0 || this.options[index].disabled) return;
        this.items.forEach((item, i)=>item.setAttribute('aria-checked', String(i === index)));
        this.valueLabel.textContent = this.options[index].label;
    }
    dismiss(restore = false, immediate = false) {
        if (!this.open && !immediate) return false;
        const wasOpen = this.open;
        this.open = false;
        this.outside?.abort();
        this.trigger.setAttribute('aria-expanded', 'false');
        if (restore) this.trigger.focus({
            preventScroll: true
        });
        this.menu.inert = true;
        if (immediate) {
            this.animation?.cancel();
            this.animation = undefined;
            this.menu.hidden = true;
        } else this.animate(false);
        return wasOpen;
    }
    show(where) {
        this.open = true;
        this.outside?.abort();
        this.outside = new AbortController();
        document.addEventListener('pointerdown', (event)=>{
            if (!this.el.contains(event.target)) this.dismiss();
        }, {
            signal: this.outside.signal
        });
        this.trigger.setAttribute('aria-expanded', 'true');
        this.menu.hidden = false;
        this.menu.inert = false;
        this.animate(true);
        const enabled = this.items.filter((item)=>!item.disabled);
        const focus = where === 'first' ? enabled[0] : where === 'last' ? enabled.at(-1) : enabled.find((item)=>item.getAttribute('aria-checked') === 'true') ?? enabled[0];
        focus?.focus({
            preventScroll: true
        });
    }
    animate(open) {
        this.animation?.cancel();
        const settled = {
            opacity: 1,
            transform: 'translateY(0)'
        };
        const animation = this.menu.animate(open ? [
            {
                opacity: 0,
                transform: 'translateY(-5px) scale(.98)'
            },
            {
                opacity: 1,
                transform: 'translateY(1px)',
                offset: .67
            },
            settled
        ] : [
            settled,
            {
                opacity: 0,
                transform: 'translateY(-3px) scale(.99)'
            }
        ], {
            duration: open ? componentMotion.menuEnter : componentMotion.menuExit,
            easing: 'linear',
            fill: 'both'
        });
        this.animation = animation;
        animation.onfinish = ()=>{
            if (this.animation !== animation) return;
            this.menu.hidden = !this.open;
            animation.cancel();
            this.animation = undefined;
        };
    }
    keydown(event) {
        const { key } = event;
        if (event.target === this.trigger && (key === 'ArrowDown' || key === 'ArrowUp')) {
            event.preventDefault();
            event.stopPropagation();
            this.show(key === 'ArrowUp' ? 'last' : 'first');
            return;
        }
        if (!this.open) return;
        if (key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            this.dismiss(true);
            return;
        }
        const enabled = this.items.filter((item)=>!item.disabled);
        const index = enabled.indexOf(event.target);
        if (index < 0) return;
        const next = key === 'Home' ? 0 : key === 'End' ? enabled.length - 1 : key === 'ArrowDown' ? (index + 1) % enabled.length : key === 'ArrowUp' ? (index + enabled.length - 1) % enabled.length : -1;
        if (next < 0) return;
        event.preventDefault();
        event.stopPropagation();
        enabled[next].focus({
            preventScroll: true
        });
    }
}

globalThis.BitBuddiesChoiceMenu = ChoiceMenu;
})();
