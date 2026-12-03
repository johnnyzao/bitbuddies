import { describe, expect, it } from 'vitest';
import { AGENT_BIT_SLOT, LABEL_ICE, LABEL_INK, agentLabelFocus, agentLabelRect, drawAgentLabelBits, type AgentLabelFocus } from './agent-label-bits';

function pixels(focus: AgentLabelFocus, age = 120) {
  const out: { x: number; y: number; color: string }[] = [];
  const ctx = {
    fillStyle: '',
    fillRect(x: number, y: number, w: number, h: number) {
      expect([w, h]).toEqual([1, 1]);
      out.push({ x, y, color: this.fillStyle });
    },
  };
  drawAgentLabelBits(ctx, 0, 0, 15, focus, age);
  return out;
}

describe('agent label bits', () => {
  it('lets hover on one agent coexist with a persistent selection on another', () => {
    expect(agentLabelFocus('a', 'a', 'b')).toBe('selected');
    expect(agentLabelFocus('b', 'a', 'b')).toBe('hover');
    expect(agentLabelFocus('a', 'a', 'a')).toBe('selected');
    expect(agentLabelFocus('c', 'a', 'b')).toBe('idle');
  });

  it('draws only the ice zero at hover and adds the ink one on selection', () => {
    expect(pixels('idle')).toEqual([]);
    const hover = pixels('hover');
    const selected = pixels('selected');
    expect(hover.some(p => p.color === LABEL_ICE)).toBe(true);
    expect(hover.every(p => p.x < 8)).toBe(true);
    expect(selected.filter(p => p.x < 8)).toEqual(hover);
    expect(selected.some(p => p.x >= 8 && p.color === LABEL_INK)).toBe(true);
  });

  it('moves only the one in two one-pixel steps and keeps it inside the plate', () => {
    const top = (age: number) => Math.min(...pixels('selected', age).filter(p => p.x >= 8).map(p => p.y));
    expect([top(0)-top(120), top(60)-top(120)]).toEqual([2, 1]);
    expect(pixels('selected', 0).every(p => p.y >= 0 && p.y < 15)).toBe(true);
  });

  it('reserves the bit slot without moving the base label and accommodates the viewport edge', () => {
    expect(agentLabelRect(100, 60, 200)).toEqual({ x: 70, width: 60 + AGENT_BIT_SLOT });
    expect(agentLabelRect(190, 60, 200)).toEqual({ x: 118, width: 80 });
    expect(agentLabelRect(-100, 60, 200).x).toBe(-130);
  });
});
