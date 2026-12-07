import type { AgentStatus } from '../../../shared/types';
import { applyIcon, presenceIconRef } from './circuit-icons';
import { setVariant } from './dom';

/**
 * Same presence lamp for the roster, agent cards, tabs and legend: the approved 12 × 12 px icons
 * (circuit-icon-art.ts). Each state has its own colour or shape; waiting pulses and the shell drains its sand.
 */
export function paintAgentPresence(dot: HTMLElement, state: AgentStatus): void {
  setVariant(dot, 'is-', state);
  applyIcon(dot, presenceIconRef(state));
}
