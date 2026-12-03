export type CircuitDirection = 'in' | 'out';

const W = 320, H = 180, band = 12;
const ink = '#151c1f', ice = '#a9e9e9';
const stagger = [0, 8, 24, 16, 36, 44, 28, 12, 4, 20, 32, 16, 4, 12, 20];
export const CIRCUIT_PULSE_MS = 620;
const half = CIRCUIT_PULSE_MS / 2;

export function paintCircuitPulse(g: CanvasRenderingContext2D, progress: number, direction: CircuitDirection, revealing: boolean) {
  g.clearRect(0, 0, W, H);
  const fill = (x: number, y: number, w: number, h: number, color: string) => {
    g.fillStyle = color;
    g.fillRect(x, y, w, h);
  };
  if (progress <= 0 || progress >= 1) {
    if (revealing === (progress <= 0)) fill(0, 0, W, H, ink);
    return;
  }
  g.save();
  if (direction === 'out') { g.translate(W, 0); g.scale(-1, 1); }
  const eased = progress * progress * (3 - 2 * progress);
  for (const [i, offset] of stagger.entries()) {
    const y = i * band;
    const x = Math.floor((eased * (W + 60) - 48 + offset) / 4) * 4;
    const split = Math.max(0, Math.min(W, x));
    if (revealing) fill(split, y, W - split, band, ink);
    else fill(0, y, split, band, ink);
    if (x > 0 && x < W) {
      fill(x - 4, y, 4, band, i % 4 === 1 ? ice : '#5c8088');
      if (i % 3 === 1) fill(x + 5, y + 3, 5, 2, '#a9e9e9a6');
      if (i % 4 === 0) fill(x - 13, y + 7, 5, 2, '#557981');
    }
  }
  g.restore();
}

/** Covers the source before committing the view change and unlocks input after revealing it. */
export function createCircuitTransition() {
  let pending: Promise<void> | undefined;
  return {
    get running() { return !!pending; },
    run(direction: CircuitDirection, swap: () => void): Promise<void> {
      if (pending) return pending;
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const g = canvas.getContext('2d');
      if (!g || document.hidden) { swap(); return Promise.resolve(); }
      canvas.setAttribute('aria-hidden', 'true');
      canvas.dataset.circuitTransition = direction;
      canvas.dataset.phase = 'cover';
      Object.assign(canvas.style, {
        position: 'fixed', inset: '0', width: '100%', height: '100%', zIndex: '1100',
        imageRendering: 'pixelated', touchAction: 'none',
      });
      document.body.append(canvas);
      pending = new Promise<void>((resolve, reject) => {
        let frame = 0, start = -1, covered = false, didSwap = false;
        const block = (event: KeyboardEvent) => {
          if (event.altKey || event.ctrlKey || event.metaKey) return;
          event.preventDefault();
          event.stopImmediatePropagation();
        };
        const finish = () => {
          cancelAnimationFrame(frame);
          window.removeEventListener('keydown', block, true);
          document.removeEventListener('visibilitychange', onVisibility);
          canvas.remove();
          pending = undefined;
        };
        const commit = () => {
          if (didSwap) return;
          didSwap = true;
          swap();
        };
        const settled = () => { finish(); resolve(); };
        const onVisibility = () => {
          if (!document.hidden) return;
          try { commit(); settled(); } catch (error) { finish(); reject(error); }
        };
        const tick = (now: number) => {
          try {
            if (covered && !didSwap) {
              commit();
              canvas.dataset.phase = 'reveal';
              // Start the reveal clock after swap() completes so scene setup does not skip reveal frames.
              start = performance.now();
              frame = requestAnimationFrame(tick);
              return;
            }
            if (start < 0) start = now;
            const progress = Math.max(0, (now - start) / half);
            paintCircuitPulse(g, progress, direction, didSwap);
            if (progress >= 1) {
              if (didSwap) { settled(); return; }
              // Keep the opaque canvas for a paint before changing scenes.
              covered = true;
              canvas.dataset.phase = 'covered';
            }
            frame = requestAnimationFrame(tick);
          } catch (error) { finish(); reject(error); }
        };
        window.addEventListener('keydown', block, true);
        document.addEventListener('visibilitychange', onVisibility);
        frame = requestAnimationFrame(tick);
      });
      return pending;
    },
  };
}
