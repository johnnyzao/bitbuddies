import type { Rect } from '../../art/api';
import type { ReviewProgramme } from '../social/gathering';

import danceAtlas from '../../../../identity/assets/workspace/review-tv/casal-tv-danca.png?url';
import waveAtlas from '../../../../identity/assets/workspace/review-tv/casal-tv-atlas.png?url';

const CLIPS = {
  dance: { url: danceAtlas, width: 60, times: [700, 180, 150, 240, 140, 130, 165, 150, 240, 150, 170, 145, 240, 170, 160, 190] },
  wave: { url: waveAtlas, width: 52, times: [1350, 140, 180, 190, 210, 190, 165, 165] },
} as const;
const SCREEN_HEIGHT = 22;

export class ReviewTv {
  private readonly atlases = new Map<ReviewProgramme, HTMLImageElement>();

  draw(ctx: CanvasRenderingContext2D, box: Rect, programme: ReviewProgramme, elapsed: number): void {
    const clip = CLIPS[programme];
    let atlas = this.atlases.get(programme);
    if (!atlas) {
      atlas = new Image();
      atlas.src = clip.url;
      this.atlases.set(programme, atlas);
    }
    if (!atlas.complete || atlas.naturalWidth !== clip.width * clip.times.length || atlas.naturalHeight !== SCREEN_HEIGHT) return;

    let time = Math.max(0, elapsed) % clip.times.reduce((sum: number, duration) => sum + duration, 0);
    const frame = clip.times.findIndex(duration => {
      time -= duration;
      return time < 0;
    });
    const { x, y, w, h } = box;
    ctx.fillStyle = '#4a697a';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#91b3c1';
    ctx.fillRect(x + 10, y, w - 20, h - 3);
    ctx.fillStyle = '#adc9ce';
    ctx.fillRect(x + 13, y, w - 26, h - 4);
    ctx.fillStyle = '#39586a';
    ctx.fillRect(x, y + h - 2, w, 2);
    ctx.fillStyle = '#688694';
    ctx.fillRect(x + 10, y + h - 3, w - 20, 1);
    ctx.drawImage(atlas, frame * clip.width, 0, clip.width, SCREEN_HEIGHT,
      x + Math.floor((w - clip.width) / 2), y, clip.width, SCREEN_HEIGHT);
  }
}
