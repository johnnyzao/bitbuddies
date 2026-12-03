import { describe, expect, it, vi } from 'vitest';
import { showOfficeIdlePose } from './office-idle-pose';
import { SHELL_COBWEB_MS, SHELL_NAP_MS, SHELL_RESTLESS_MS, spinDir, spinPhase, yawnPhase } from './shell';

type Actor = Parameters<typeof showOfficeIdlePose>[0];
const home = { kind: 'stool', dir: 'right', seated: true } as const;
const actor = (overrides: Partial<Actor> = {}) => ({
  mode: 'work', dir: 'left', atSpot: 'desk', homeSpot: 'desk', standTile: null,
  info: { seed: 11, status: 'idle', statusSince: 0 } as Actor['info'],
  shellSince: 0, shellStage: null, chatUntil: 0, chatEmoji: '',
  ...overrides, setPose: vi.fn(),
} satisfies Actor);

describe('office idle pose', () => {
  it('uses the work posture only at a work surface or assigned standing tile', () => {
    const main = actor();
    showOfficeIdlePose(main, undefined, 0);
    expect(main.setPose).toHaveBeenLastCalledWith('stand');
    main.standTile = { x: 0, y: 0 };
    showOfficeIdlePose(main, undefined, 0);
    expect(main.setPose).toHaveBeenLastCalledWith('read', 'laptop');
    showOfficeIdlePose(main, home, 0);
    expect(main.setPose).toHaveBeenLastCalledWith('type', 'laptop');
    expect(main.dir).toBe('right');
    main.atSpot = 'visitor-seat';
    showOfficeIdlePose(main, home, 0);
    expect(main.setPose).toHaveBeenLastCalledWith('sit');
  });

  it('faces an assigned standing spot and preserves the hand signal', () => {
    const waiting = actor({ mode: 'wait' });
    showOfficeIdlePose(waiting, { kind:'stand', dir:'up', seated:false }, 0);
    expect(waiting.dir).toBe('up');
    expect(waiting.setPose).toHaveBeenCalledWith('raise_hand');
    showOfficeIdlePose(waiting, { ...home, seated:false }, 0);
    expect(waiting.setPose).toHaveBeenLastCalledWith('stand');
  });

  it('projects the existing shell countdown without using unrelated desk modes', () => {
    const waiting = actor({ mode: 'shell' });
    showOfficeIdlePose(waiting, home, SHELL_RESTLESS_MS - 1);
    expect(waiting.setPose).toHaveBeenLastCalledWith('wait', 'popcorn');
    showOfficeIdlePose(waiting, home, SHELL_RESTLESS_MS);
    expect(waiting.dir).toBe(spinDir(spinPhase(SHELL_RESTLESS_MS, 11), home.dir));
    expect(waiting.setPose).toHaveBeenLastCalledWith('wait');
    showOfficeIdlePose(waiting, home, SHELL_NAP_MS);
    expect(waiting.setPose).toHaveBeenLastCalledWith('sleep');
  });

  it('does not replace a currently visible message with a yawn', () => {
    let at = SHELL_COBWEB_MS;
    while (at < SHELL_NAP_MS && yawnPhase(at, 11) < 0) at += 100;
    expect(at).toBeLessThan(SHELL_NAP_MS);
    const waiting = actor({ mode:'shell',chatEmoji:'💡',chatUntil:at });
    showOfficeIdlePose(waiting,home,at);
    expect(waiting.chatEmoji).toBe('💡');
    expect(waiting.setPose).toHaveBeenCalledWith('sleep');
    showOfficeIdlePose(waiting,home,at+1);
    expect(waiting.chatEmoji).toBe('🥱');
    expect(waiting.chatUntil).toBe(at+1301);
  });
});
