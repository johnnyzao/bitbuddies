import type { ViewInsets } from '../world/api';

export const INSET_GAP = 8;
export const MIN_FREE = 120;
export type PanelGeometry = {
  vw: number;
  vh: number;
  topBottom: number;
  sideRight: number;
  drawerLeft: number;
  drawerTop: number;
  drawerSheet: boolean;
  feedOpenH: number;
  feedClosedH: number;
  feedMargin: number;
};
export type PanelFlags = { sidebar: boolean; feed: boolean; drawer: boolean; narrow: boolean };

function coverEdges(before: number, after: number, width: number): [number, number] {
  const sum = before + after;
  const permitted = Math.max(0, width - MIN_FREE);
  if (width - sum >= MIN_FREE || sum <= 0) return [Math.round(before), Math.round(after)];
  const share = permitted / sum;
  return [Math.floor(before * share), Math.floor(after * share)];
}

export function computeInsets(geometry: PanelGeometry, open: PanelFlags, gap = INSET_GAP): ViewInsets {
  const { vw, vh, drawerSheet, feedMargin } = geometry;
  const coverTop = gap + Math.max(0, geometry.topBottom);
  let coverLeft = 0;
  let coverRight = 0;
  let coverBottom = 0;
  if (open.sidebar && !open.narrow) coverLeft = gap + Math.max(0, geometry.sideRight);
  if (open.drawer && !drawerSheet) coverRight = gap + Math.max(0, vw - geometry.drawerLeft);
  const journal = open.feed ? geometry.feedOpenH : geometry.feedClosedH;
  if (journal > 0) coverBottom = journal + feedMargin + gap;
  if (open.drawer && drawerSheet) coverBottom = Math.max(coverBottom, vh - geometry.drawerTop + gap);
  const [left, right] = coverEdges(coverLeft, coverRight, vw);
  const [top, bottom] = coverEdges(coverTop, coverBottom, vh);
  return { top, right, bottom, left };
}

const edges: ReadonlyArray<keyof ViewInsets> = ['top', 'left', 'bottom', 'right'];
export function sameInsets(previous: ViewInsets | null, next: ViewInsets): boolean {
  return previous !== null && edges.every(edge => Math.abs(previous[edge] - next[edge]) < 1);
}

export function notificationSpace(bounds: PanelGeometry, insets: ViewInsets, gutter: number, journalEnd: number) {
  const limit = bounds.vw - Math.max(gutter, insets.right);
  const beside = limit - journalEnd - gutter;
  if (!bounds.drawerSheet && beside >= 280) return { bottom: bounds.feedMargin, width: Math.min(344, beside) };
  return { bottom: insets.bottom, width: Math.min(344, Math.max(240, limit - Math.max(gutter, insets.left))) };
}
