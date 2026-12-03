import type { AgentInfo, OfficeSnapshot } from '../../../shared/types';

/** Walking and gestures use a slower clock than the recording cursor. */
export function animScale(speed: number): number {
  if (!(speed > 0 && Number.isFinite(speed))) return 0;
  const cadence = Math.round(.75 * Math.sqrt(speed));
  return cadence < 1 ? 1 : Math.min(cadence, 16);
}

/** Reconstruct the scene from the recorded ages of status changes and running commands. */
export function snapshotAtWorldTime(recording: OfficeSnapshot, sceneTime: number): OfficeSnapshot {
  if (recording.serverTime === sceneTime) return recording;
  const timeFor = (stamp: number) => sceneTime - (recording.serverTime - stamp);
  function projectAgent(agent: AgentInfo): AgentInfo {
    const statusSince = timeFor(agent.statusSince);
    if (!agent.shells?.length) return { ...agent, statusSince };
    const shells = Array.from(agent.shells, job => ({ ...job, startedAt: timeFor(job.startedAt) }));
    return { ...agent, statusSince, shells };
  }
  return { ...recording, agents: Array.from(recording.agents, projectAgent), serverTime: sceneTime };
}
