import type { ArtModule } from '../art/api';
import type { WorldOptions, WorldPlayback } from './api';
import type { WorldAssets } from './assets';
import type { Camera } from './camera';
import { createDebug } from './debug';
import { Overlay } from './render/overlay';
import { Renderer } from './render/renderer';
import { OfficeDot } from './sim/office-dot';
import { Sim } from './sim/sim';
import { SoundCues } from './sound-cues';

/** Rebuild the scene as a unit while retaining the camera and loaded artwork. */
export class OfficeScene {
  readonly dot = new OfficeDot((seed, options) => this.art.appearanceFromSeed(seed, options));
  private assets: WorldAssets | null = null;
  private active?: ReturnType<OfficeScene['create']>;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly camera: Camera,
    private readonly art: ArtModule,
    private readonly options: () => WorldOptions,
    private readonly patioSeed: number,
    private readonly markMoved: () => void,
  ) {}

  selectTimeline(playback: WorldPlayback | null) {
    this.active?.sim.social.wallets.save(Date.now());
    this.active = this.create(playback);
    return this.active;
  }

  setAssets(assets: WorldAssets): void {
    this.assets = assets;
    this.active?.renderer.setAssets(assets);
  }

  private create(playback: WorldPlayback | null) {
    const sim = new Sim(this.art, this.options, playback ? null : undefined, {
      patioSeed: this.patioSeed, replay: Boolean(playback), dot: playback ? undefined : this.dot,
    });
    const renderer = new Renderer(this.canvas, this.art, sim, this.camera);
    if (this.assets) renderer.setAssets(this.assets);
    if (playback) renderer.clock = () => playback.clock();
    return {
      sim, renderer,
      overlay: new Overlay(renderer.ctx, sim, renderer, this.camera),
      debug: createDebug(sim, renderer, this.camera, this.markMoved),
      cues: new SoundCues(sim, this.camera),
    };
  }
}
