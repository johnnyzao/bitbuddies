import { describe, expect, it, vi } from 'vitest';
import { OfficeFrameLoop } from './office-frame-loop';

function framePort() {
  const slots: FrameRequestCallback[] = [];
  return { request: (run: FrameRequestCallback) => slots.push(run) - 1, cancel: vi.fn(), slots };
}

describe('office animation lifecycle', () => {
  it('keeps one frame pending and cancels it when reception hands off to the Circuit', () => {
    const port = framePort();
    const paint = vi.fn(() => frames.pause());
    const frames = new OfficeFrameLoop(port, paint);
    frames.play();
    frames.play();
    expect(port.slots).toHaveLength(1);
    port.slots[0](80);
    expect(paint).toHaveBeenCalledWith(80);
    expect(port.cancel).toHaveBeenCalledWith(1);
    port.slots[1](81);
    expect(paint).toHaveBeenCalledOnce();
    frames.play();
    port.slots[2](120);
    expect(paint).toHaveBeenLastCalledWith(120);
  });

  it('disposes even the first animation handle and refuses to start again', () => {
    const port = framePort();
    const draw = vi.fn();
    const frames = new OfficeFrameLoop(port, draw);
    frames.play();
    frames.dispose();
    frames.play();
    port.slots[0](20);
    expect(port.cancel).toHaveBeenCalledWith(0);
    expect(port.slots).toHaveLength(1);
    expect(draw).not.toHaveBeenCalled();
  });
});
