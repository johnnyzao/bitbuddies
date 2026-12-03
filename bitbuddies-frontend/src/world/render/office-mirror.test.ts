import { describe, expect, it, vi } from 'vitest';
import type { CharacterFrameRequest, Sprite } from '../../art/api';
import type { Character } from '../sim/character';
import { OfficeMirrorIndex, projectOfficeMirror } from './office-mirror';

describe('office mirrors', () => {
  it('uses the first eligible figure across adjacent columns and rebuilds on the next frame', () => {
    const facing = { dir: 'up' as const, seated: false, inside: false, alpha: 1 };
    const wet = { ...facing, x: 16, y: 34, id: 'guest' };
    const beside = { ...facing, x: 12, y: 27, id: 'visitor' };
    const wrongWay = { ...facing, x: 13, y: 32, id: 'away', dir: 'down' as const };
    const nextSink = { ...facing, x: 40, y: 31, id: 'colleague' };
    const index = new OfficeMirrorIndex<Omit<typeof wet, 'dir'> & Pick<Character, 'dir'>>();
    index.begin([wrongWay, wet, beside, nextSink]);
    expect(index.subject({ cx: 15, baseY: 10 })?.id).toBe('guest');
    expect(index.subject({ cx: 40, baseY: 10 })?.id).toBe('colleague');
    expect(index.subject({ cx: 40, baseY: 20 })).toBeUndefined();
    index.begin([beside, wet]);
    expect(index.subject({ cx: 15, baseY: 10 })?.id).toBe('visitor');
  });

  it('faces the reflected groomer into the glass and keeps surrounding canvas state intact', () => {
    const paper = { beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(), drawImage: vi.fn(), fillRect: vi.fn(), save: vi.fn(), restore: vi.fn() };
    const actor = { pose: 'groom', held: 'comb', appearance: {}, info: { seed: 1 }, animT: 200, alpha: .75 } as Character;
    const reflection = { canvas: {}, ax: 5 } as Sprite;
    const portrait = vi.fn((_shape: CharacterFrameRequest, _time: number) => reflection);
    projectOfficeMirror(paper as unknown as CanvasRenderingContext2D, { x: 10, y: 30, w: 12, h: 13 }, actor, 'none', portrait);
    expect(portrait).toHaveBeenCalledWith(expect.objectContaining({ dir: 'down', pose: 'groom', held: 'comb' }), 200);
    expect(paper.clip).toHaveBeenCalledOnce();
    expect(paper.drawImage).toHaveBeenCalledExactlyOnceWith(reflection.canvas, 11, 24);
    expect(paper.restore).toHaveBeenCalledOnce();
  });
});
