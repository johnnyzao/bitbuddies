import type { ReplayView, TimelineBucket, TimelinePeak } from '../net/timeline';

const hourMs = 3_600_000;
const gridHours = [1, 2, 3, 4, 6];

/** Use local civil-hour boundaries, keeping the first repeated hour in autumn. */
export function hourTicks(from: number, to: number): number[] {
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return [];
  const stride = gridHours.find(hours => to-from <= 6*hours*hourMs) ?? 12;
  const start = new Date(from);
  const anchor = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  const marks: number[] = [];
  for (let offset = Math.ceil(start.getHours()/stride)*stride; ; offset += stride) {
    const mark = new Date(anchor);
    const at = mark.setHours(offset, 0, 0, 0);
    if (!Number.isFinite(at) || at > to) break;
    if (at > from && mark.getHours()%stride === 0 && at !== marks.at(-1)) marks.push(at);
  }
  return marks;
}

type Extent = Readonly<{ from: number; to: number }>;
type Layer = 'present' | 'working' | 'waiting';
type Bar = { layer: Layer; x: number; top: number; height: number };

export function trackFrame(window: Extent, sampleMs: number, buckets: readonly TimelineBucket[], width: number, height: number) {
  const duration = Math.max(1,window.to-window.from);
  const ratio = (at: number) => (at-window.from)/duration;
  const available = height-3;
  const peak = buckets.reduce((max,bucket)=>Math.max(max,bucket.present),1);
  const bars: Bar[] = [];
  for (const {at,present,working,waiting} of buckets) {
    const x = width*ratio(at);
    const people = Math.round(present/peak*available);
    const active = Math.round(working/peak*available);
    if (people) bars.push({layer:'present',x,top:height-people,height:people});
    if (active) bars.push({layer:'working',x,top:height-active,height:active});
    if (waiting) bars.push({layer:'waiting',x,top:height-Math.max(people,active)-2,height:2});
  }
  return {bars,ratio,sampleWidth:Math.max(1,sampleMs/duration*width+.5)};
}

type Recording = Extent & { buckets(view: ReplayView): TimelineBucket[]; peaks(view: ReplayView): TimelinePeak[] };

type TrackView = {
  root: HTMLElement;
  chart: HTMLCanvasElement;
  peaks: HTMLElement;
  ticks: HTMLElement;
  peakIcon: string;
  peakLabel: (peak: TimelinePeak) => string;
  timeLabel: (at: number) => string;
  seek: (at: number) => void;
};

/** Owns just the graph and its seek targets. Playback and the snapshot source stay with the player. */
export class ReplayTrack {
  #painted: readonly [Recording | null, boolean, number, number, number] | undefined;

  constructor(private readonly view: TrackView, private readonly sampleMs: number) {}

  render(recording: Recording | null, includeDemo: boolean, force = false): void {
    const { chart, root, peaks, ticks } = this.view;
    const width = chart.clientWidth, height = chart.clientHeight;
    if (!(width > 0 && height > 0)) { this.#painted = undefined; return; }
    const scale = Math.min(2,window.devicePixelRatio || 1);
    const next = [recording,includeDemo,width,height,scale] as const;
    if (!force && this.#painted?.every((value,i)=>value===next[i])) return;
    const context = chart.getContext('2d');
    if (!context) return;
    this.#painted = next;
    chart.width = Math.round(width*scale);
    chart.height = Math.round(height*scale);
    context.setTransform(scale,0,0,scale,0,0);
    context.clearRect(0,0,width,height);
    if (!recording) { peaks.replaceChildren(); ticks.replaceChildren(); return; }

    const filter = {includeDemo};
    const frame = trackFrame(recording,this.sampleMs,recording.buckets(filter),width,height);
    const palette = getComputedStyle(root);
    const inks = {
      present:'rgba(160, 176, 210, 0.28)',
      working:palette.getPropertyValue('--st-working').trim() || '#4fd18b',
      waiting:palette.getPropertyValue('--st-waiting').trim() || '#ffb547',
    };
    let activeInk: Layer | undefined;
    for (const {layer,x,top,height:barHeight} of frame.bars) {
      if (layer!==activeInk) {
        activeInk=layer;
        context.globalAlpha=layer==='working' ? .8 : 1;
        context.fillStyle=inks[layer];
      }
      context.fillRect(x,top,frame.sampleWidth,barHeight);
    }
    context.globalAlpha=1;

    const position = (element: HTMLElement, at: number) => { element.style.left = `${100*frame.ratio(at)}%`; };
    const doc = chart.ownerDocument;
    peaks.replaceChildren(...recording.peaks(filter).map(peak => {
      const marker = doc.createElement('button');
      const label = this.view.peakLabel(peak);
      marker.type = 'button';
      marker.className = 'ui-lapse__peak';
      marker.title = label;
      marker.setAttribute('aria-label',label);
      marker.innerHTML = this.view.peakIcon;
      position(marker,peak.at);
      marker.onclick = () => this.view.seek(peak.at);
      return marker;
    }));
    ticks.replaceChildren(...hourTicks(recording.from,recording.to).map(at => {
      const tick = doc.createElement('span');
      tick.className = 'ui-lapse__tick';
      tick.textContent = this.view.timeLabel(at);
      position(tick,at);
      return tick;
    }));
  }
}
