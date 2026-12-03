import { describe, expect, it } from 'vitest';
import { replayPosition } from './replay-readout';

describe('replayPosition', () => {
  const span = { day: '2026-12-03', from: 360_100, to: 480_600 };

  it('uses the same recording origin for the slider and the progress rail', () => {
    expect(replayPosition(span, 390_225)).toEqual({ slider: 30, maximum: 121, position: '25.00%' });
    expect(replayPosition(span, span.to)).toEqual({ slider: 121, maximum: 121, position: '100.00%' });
  });

  it('clamps both ends and handles recordings without duration', () => {
    expect(replayPosition(span, span.from - 1)).toEqual({ slider: 0, maximum: 121, position: '0.00%' });
    expect(replayPosition(span, span.to + 1)).toEqual(replayPosition(span, span.to));
    expect(replayPosition({ ...span, to: span.from }, span.to)).toEqual({ slider: 0, maximum: 0, position: '0.00%' });
  });
});
