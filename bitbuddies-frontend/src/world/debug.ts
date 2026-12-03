// Visual test controls exposed through the local office console.
import type { AgentStatus, ShellJob } from '../../../shared/types';
import type { Camera } from './camera';
import { DebugScenarios } from './debug-scenarios';
import { spawnJobInputs } from './debug-shells';
import { DebugShellConsole } from './debug-shell-console';
import { OfficeDebugScene } from './office-debug-scene';
import type { Renderer } from './render/renderer';
import type { Sim } from './sim/sim';
import type { GatherKind } from './social/gathering';

/** A shell for debugging scenarios: optional ShellJob fields + relative age. */
export interface ShellJobInput extends Partial<ShellJob> {
  /** How many minutes ago the command began (ignored if `startedAt` comes). */
  ageMinutes?: number;
  ageSeconds?: number;
}

export interface SpawnOptions {
  /** Project name (room). Pattern: a new name; if the room exists, reuse. */
  project?: string;
  name?: string;
  /** Account ID ( AccountInfo .id). */
  account?: string;
  status?: AgentStatus;
  /** How many sub-agents (working) shoot together. */
  subs?: number;
  /**
   * Already starts waiting shell(s): shell status (or working with `background: false`, a long foreground
   * command). `count` > 1 creates several (the "×N" of the hourglass).
   */
  shell?: { label?: string; command?: string; ageMinutes?: number; count?: number; background?: boolean; kind?: 'shell' | 'monitor' };
}

export interface WorldDebug {
  /** Summary of the state: rooms (phase, light) and characters (mode, step, position). */
  state(): unknown;
  /** Opens a simulated session (new room if needed). Returns the main agent id. */
  spawnSession(opts?: SpawnOptions): string;
  /** Changes the status of a simulated session (e.g. waiting, idle) or a simulated subagent. */
  setStatus(agentId: string, status: AgentStatus, waitingFor?: string): void;
  /** Closes a simulated session (the agent disappears from snapshot; the subagents too). */
  endSession(agentId: string): void;
  /** Simulate the closure of a real session (go away; if it is the last one, turn off the light). */
  closeSession(agentId: string): void;
  /** Simulate the end of every session in a room: everyone leaves and the room disappears from the snapshot. */
  closeRoom(roomId: string): void;
  /** Undo the simulated closures and remove the simulated sessions. */
  reset(): void;
  /** Forces the time of day ( 0–24 ) to the dia/noite cycle ; null returns to the local time. */
  setHour(hour: number | null): void;
  /** Centralize the camera at a point (tiles) with optional zoom, without animation. */
  lookAt(tx: number, ty: number, zoom?: number): void;
  /** Centralize the camera in a room (id or name). */
  lookAtRoom(idOrName: string, zoom?: number): void;
  /** Advances all behaviors to the destination (such as coming back from a hidden tab). */
  fastForward(): void;
  /** Make all the idle go for a walk now. */
  wanderNow(): void;
  /**
   * Starts a wheel now with whoever is ocioso/esperando shell (or with `ids`): everyone returns to the table on
   * time and leaves together. Returns the names of the attendees or null.
   */
  socialize(kind: GatherKind, ids?: string[]): string[] | null;
  /** Wheels in progress: type, phase, participants, score and bet. */
  gatherings(): unknown;
  /** Add (or strip) coins from an agent's wallet. Returns the balance. */
  coins(agentId: string, delta: number): number;
  /**
   * Sets the shells that an agent expects (simulated session or real agent; the real is superimposed until
   * reset()). Some in the background -> shell status; only in the foreground -> working; empty list -> idle (if
   * shell).
   */
  setShells(agentId: string, jobs: ShellJobInput[]): void;
  /** Shift the age of one actor's jobs, or of all jobs staged in this console. */
  ageShells(minutes: number, agentId?: string): void;
  /** Record a synthetic exit for the first job in the queue, or for the whole queue. */
  finishShell(agentId: string, result?: 'completed' | 'failed' | 'killed', opts?: { all?: boolean; then?: AgentStatus }): void;
  /** Rehearse a repository signal in the scene. Clear it by passing null. */
  roomEffect(idOrName: string, kind: 'party' | 'alarm' | null, opts?: { text?: string; agentId?: string }): void;
  readonly sim: Sim;
  readonly camera: Camera;
}

export function createDebug(sim: Sim, renderer: Renderer, camera: Camera, onCameraMoved: () => void): WorldDebug {
  const now = () => Date.now();
  const scenarios = new DebugScenarios(sim, now);
  const scene = new OfficeDebugScene(sim, camera, now, onCameraMoved);
  const reapply = () => sim.reapply(now());

  const shells = new DebugShellConsole(sim, scenarios, now);
  const settleOffice = (at = now()) => sim.fastForward(at);

  return {
    state: () => scene.inspect(),

    spawnSession: (opts = {}) => {
      const at = now();
      const id = scenarios.spawn(opts, (agent, shell) => shells.stage(agent, spawnJobInputs(shell), at));
      sim.reapply(at);
      return id;
    },

    setStatus: (id, status, waitingFor) => {
      if (scenarios.status(id, status, waitingFor)) reapply();
    },

    endSession: (id) => {
      scenarios.end(id);
      reapply();
    },

    closeSession: id => scene.rehearseDeparture({ kind: 'session', id }),
    closeRoom: id => scene.rehearseDeparture({ kind: 'room', id }),
    reset: () => scene.restoreRoster(),

    setHour: (h) => {
      renderer.hourOverride = h;
    },

    lookAt: (tx, ty, zoom) => scene.frameGrid(tx, ty, zoom),
    lookAtRoom: (room, zoom) => scene.frameRoom(room, zoom),

    fastForward: settleOffice,

    wanderNow: () => {
      const due = Math.max(1, sim.now - 1);
      for (const actor of sim.chars.values()) actor.nextOutingAt = due;
    },

    socialize: (kind, ids) => {
      const at = now();
      settleOffice(at);
      return sim.social.force(kind, at, ids);
    },

    gatherings: () => {
      return Array.from(sim.social.gatherings, group => {
        const { kind, phase, program, bet, score } = group;
        const members = group.members.map(({ id, role, arrived, left, pose }) =>
          ({ name: sim.chars.get(id)?.info.name ?? id, role, arrived, left, pose }));
        return { kind, phase, program, bet, score, members };
      });
    },

    coins: (id, delta) => {
      const w = sim.social.wallets.get(id);
      if (!w) return 0;
      if (delta > 0) sim.social.wallets.credit(id, delta, '🛠️', 'Adjustment (debugging)', now());
      else w.coins = Math.max(0, w.coins + delta);
      return w.coins;
    },

    setShells: (id, jobs) => shells.set(id, jobs),
    ageShells: (minutes, id) => shells.age(minutes, id),
    finishShell: (id, result, opts) => shells.finish(id, result, opts),

    roomEffect: (room, signal, detail) => scene.signalRoom(room, signal, detail),

    sim,
    camera,
  };
}
