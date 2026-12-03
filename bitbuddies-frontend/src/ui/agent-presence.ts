import type { AgentStatus } from '../../../shared/types';
import { setStyleVar, setVariant } from './dom';

type Marker = { token: string; ring?: string; motion?: string };
const indicators: Record<AgentStatus, Marker> = {
  working: { token: '--st-working' },
  waiting: { token: '--st-waiting', motion: 'bb-presence-ping 1.1s ease-in-out infinite' },
  idle: { token: '--st-idle', ring: '0 0 0 2px var(--presence-idle-edge)' },
  done: { token: '--st-done' },
  offline: { token: '--st-offline', ring: 'none' },
  shell: { token: '--process-ink' },
};

/** Reuse the same palette and emphasis for the roster, agent cards and legend. */
export function paintAgentPresence(dot: HTMLElement, state: AgentStatus): void {
  setVariant(dot, 'is-', state);
  const marker = indicators[state];
  if (!marker) return;
  setStyleVar(dot, '--presence-ink', 'var(' + marker.token + ')');
  setStyleVar(dot, '--presence-ring', marker.ring ?? '');
  setStyleVar(dot, '--presence-animation', marker.motion ?? '');
}
