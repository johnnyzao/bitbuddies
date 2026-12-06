import type { ViewInsets } from '../world/api';
import { notificationSpace, type PanelGeometry } from './free-area-layout';

export interface FreeAreaPanels {
  root: HTMLElement;
  topbar: HTMLElement;
  summary?: HTMLElement;
  sidebar: HTMLElement;
  drawer: HTMLElement;
  feed: HTMLElement;
}

const probeNames = ['feed-open', 'feed-closed', 'gap'] as const;
const insetEdges = ['top', 'right', 'bottom', 'left'] as const;

function pixels(style: CSSStyleDeclaration, name: string, value: number): void {
  style.setProperty(name, value + 'px');
}

function mountProbes(root: HTMLElement) {
  const document = root.ownerDocument;
  const box = document.createElement('div');
  box.className = 'ui-probe';
  box.setAttribute('aria-hidden', 'true');
  const probes = probeNames.map(name => {
    const sample = document.createElement('span');
    sample.classList.add('ui-probe__' + name);
    box.append(sample);
    return sample;
  });
  root.append(box);
  return probes;
}

export function attachViewportSurface(panels: FreeAreaPanels, invalidate: () => void, signal?: AbortSignal) {
  const { root, topbar, summary, sidebar, drawer, feed } = panels;
  const [open, closed, gap] = mountProbes(root);
  const view = root.ownerDocument.defaultView ?? window;
  const style = root.style;
  let toast: { bottom: number; width: number } | undefined;

  view.addEventListener('resize', invalidate, { signal });
  feed.addEventListener('transitionend', event => {
    if (event.target === feed) invalidate();
  }, { signal });
  if (typeof ResizeObserver === 'function') {
    const observer = new ResizeObserver(invalidate);
    [topbar, open, gap, sidebar, drawer].forEach(node => observer.observe(node));
    signal?.addEventListener('abort', () => observer.disconnect(), { once: true });
  }

  return {
    read(): PanelGeometry {
      const { innerWidth: vw, innerHeight: vh } = view;
      const barHeight = topbar.offsetHeight;
      const summaryEnd = summary?.dataset.expanded === 'true' ? summary.getBoundingClientRect().bottom : 0;
      const drawerTop = drawer.offsetTop;
      return {
        vw, vh, drawerTop,
        topBottom: Math.max(barHeight + topbar.offsetTop, summaryEnd),
        drawerSheet: drawer.offsetWidth >= vw - 40 && drawerTop > barHeight + 40,
        sideRight: sidebar.offsetLeft + sidebar.offsetWidth,
        drawerLeft: drawer.offsetLeft,
        feedOpenH: open.offsetHeight,
        feedClosedH: closed.offsetHeight,
        feedMargin: gap.offsetWidth,
      };
    },
    placeWidgets(geometry: PanelGeometry, insets: ViewInsets): void {
      pixels(style, '--mobile-bar-height', geometry.topBottom);
      const placement = notificationSpace(geometry, insets, sidebar.offsetLeft, feed.offsetLeft + feed.offsetWidth);
      if (placement.bottom === toast?.bottom && placement.width === toast.width) return;
      toast = placement;
      pixels(style, '--toast-bottom', placement.bottom);
      pixels(style, '--toast-w', Math.round(placement.width));
    },
    placeWorld(insets: ViewInsets): void {
      for (const edge of insetEdges) pixels(style, '--free-' + edge, insets[edge]);
    },
  };
}

/** Allows a synchronous layout to replace a queued frame. */
export function viewportFrame(apply: () => void) {
  let token: number | undefined;
  return {
    cancel() {
      if (token !== undefined) cancelAnimationFrame(token);
      token = undefined;
    },
    schedule() {
      token ??= requestAnimationFrame(() => {
        token = undefined;
        apply();
      });
    },
  };
}
