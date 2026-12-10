import { signalMotion, type SignalBox } from './office-signal-layout';

export type WorkTransferPosition = SignalBox & { id: string; lift: number; tail: -1 | 0 | 1 };
const maxLift = (size: number) => size === 32 ? 8 : 5;

export function workTransferFootprint(x: number, y: number, size: number): SignalBox {
  const hop = maxLift(size);
  return { x: x - 2, y: y - 2 - hop, w: size + 4, h: size + 10 + hop };
}

/** Place the work signal beside an existing status, with its tail facing the Bit. */
export function workTransferPosition(
  id: string, cx: number, top: number, size: number, age: number, view: SignalBox,
  occupied: (box: SignalBox) => boolean, sameAgent?: SignalBox,
): WorkTransferPosition | undefined {
  if (cx < view.x || cx > view.x + view.w || top < view.y || top > view.y + view.h) return;
  const y = Math.round(top - size - 7);
  const middle = Math.round(cx - size / 2);
  const lift = Math.round(signalMotion(age, false).lift * maxLift(size));
  const left = sameAgent ? Math.floor(sameAgent.x - size - 6) : middle - size - 4;
  const right = sameAgent ? Math.ceil(sameAgent.x + sameAgent.w + 6) : middle + size + 4;
  const sideY = sameAgent ? Math.max(y - 8, Math.min(y + 4, Math.round(sameAgent.y + 4))) : y;
  const spots: readonly (readonly [number, number, -1 | 0 | 1])[] = [
    ...(sameAgent ? [] : [[middle, y, 0] as const]),
    [right, sideY, -1], [left, sideY, 1],
    [middle, y - size - 8, 0],
  ];
  for (const [x, base, tail] of spots) {
    const footprint = workTransferFootprint(x, base, size);
    if (footprint.x < view.x || footprint.y < view.y || footprint.x + footprint.w > view.x + view.w ||
        footprint.y + footprint.h > view.y + view.h || occupied(footprint)) continue;
    return { id, x, y: base, w: size, h: size, lift, tail };
  }
}
