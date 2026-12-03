import { describe, expect, it } from 'vitest';
import type { AgentInfo } from '../../../shared/types';
import { hoverAgent, hoverCoordinates } from './hover-agent-view';

describe('agent tooltip projection', () => {
  it('keeps the existing side bounds and uses below only if there is not enough room above', () => {
    const box = { width: 120, height: 50 };
    const viewport = { width: 400, height: 540 };
    expect(hoverCoordinates({ x: 7, y: 25 }, box, viewport)).toEqual({ x: 8, y: 71 });
    expect(hoverCoordinates({ x: 400, y: 300 }, box, viewport)).toEqual({ x: 272, y: 240 });
    expect(hoverCoordinates({ x: 200.6, y: 132 }, box, viewport)).toEqual({ x: 141, y: 72 });
  });

  it('uses the available space above the actor when the lower edge is already occupied', () => {
    expect(hoverCoordinates({ x: 9, y: 125 }, { width: 180, height: 80 }, { width: 198, height: 178 })).toEqual({ x: 8, y: 35 });
    expect(hoverCoordinates({ x: 48, y: 60 }, { width: 70, height: 100 }, { width: 64, height: 64 })).toEqual({ x: 8, y: 8 });
  });

  it('keeps the live waiting reason and elapsed time separate from the trimmed title', () => {
    const agent = { id: 'm', kind: 'main', name: 'Fixture', status: 'waiting', statusSince: 1_000,
      title: ' Live session ', waitingFor: 'confirmation' } as AgentInfo;
    expect(hoverAgent(agent, [agent], 121_000)).toMatchObject({ status: 'waiting', title: 'Live session', since: '2 min ago', command: null });
    expect(hoverAgent(agent, [agent], 121_000).phase).toMatch(/: confirmation$/);
  });
});
