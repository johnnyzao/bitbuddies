import { describe, expect, it, vi } from 'vitest';
import { ToastDeadline } from './toast-deadline';

function fixture(lifetime = 5_000) {
  let time = 0;
  const cancel = vi.fn(), pause = vi.fn(), expire = vi.fn();
  const paint = vi.fn(() => ({ cancel, pause }));
  const alarms: { ms: number; done: () => void; clear: ReturnType<typeof vi.fn> }[] = [];
  const deadline = new ToastDeadline(lifetime, {
    now: () => time, paint, expire,
    after: (ms, done) => {
      const clear = vi.fn();
      alarms.push({ ms, done, clear });
      return clear;
    },
  });
  return { deadline, alarms, paint, pause, expire, time: (value: number) => { time = value; } };
}

describe('office notice countdown', () => {
  it('only resumes after both pointer and keyboard leave, with the time left at the first hold', () => {
    const { deadline, alarms, paint, pause, expire, time } = fixture();
    deadline.restart();
    time(2_000);
    deadline.hold('pointer', true);
    time(8_000);
    deadline.hold('keyboard', true);
    deadline.hold('pointer', false);
    expect(alarms).toHaveLength(1);
    expect(alarms[0].clear).toHaveBeenCalledOnce();
    expect(pause).toHaveBeenCalledOnce();
    deadline.hold('keyboard', false);
    expect(alarms[1].ms).toBe(3_000);
    expect(paint).toHaveBeenLastCalledWith(0.6, 3_000);
    alarms[0].done();
    alarms[1].done();
    expect(expire).toHaveBeenCalledOnce();
  });

  it('extends a repeated warning while held and invalidates callbacks when dismissed', () => {
    const { deadline, alarms, paint, expire, time } = fixture();
    deadline.restart();
    time(2_500);
    deadline.hold('keyboard', true);
    deadline.restart();
    expect(paint).toHaveBeenLastCalledWith(1, null);
    deadline.hold('keyboard', false);
    expect(alarms[1].ms).toBe(5_000);
    deadline.dispose();
    alarms[1].done();
    expect(expire).not.toHaveBeenCalled();
  });

  it('does not arm persistent requests', () => {
    const { deadline, alarms, paint } = fixture(Infinity);
    deadline.restart();
    deadline.hold('pointer', true);
    deadline.hold('pointer', false);
    expect(alarms).toHaveLength(0);
    expect(paint).not.toHaveBeenCalled();
  });
});
