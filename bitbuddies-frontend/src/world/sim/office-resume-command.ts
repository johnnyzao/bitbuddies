import type { Character } from './character';
import type { SpotDef } from '../layout/types';
import type { Step } from './steps';

interface RecoveryDesk {
  fixture(id: string | null): SpotDef | undefined | null;
  elevator(index: number): SpotDef | undefined | null;
  occupy(actor: Character, fixture: SpotDef): void;
  light(step: Extract<Step, {t: 'switch'}>, actor: Character): void;
}

type Tile = Pick<SpotDef, 'tx' | 'ty'>;
function place(actor: Character, tile: Tile | undefined | null): void {
  if (tile) actor.placeAtTile(tile.tx, tile.ty);
}

/** Apply a command's durable result when the office catches up after being paused. */
export function finishOfficeCommand(actor: Character, step: Step, office: RecoveryDesk): void {
  if (step.t === 'act' || step.t === 'until' || step.t === 'gather') return;
  if (step.t === 'do') { step.fn(); return; }
  if (step.t === 'remove' || step.t === 'elevIn') { actor.gone = true; return; }
  if (step.t === 'switch') { office.light(step, actor); return; }
  if (step.t === 'enter') {
    const fixture = office.fixture(step.spot);
    if (fixture) office.occupy(actor, fixture);
    return;
  }

  const destination = step.t === 'go' ? step
    : step.t === 'elevOut' ? office.elevator(step.elev)
    : office.fixture(step.t === 'exit' ? actor.atSpot : step.spot);
  place(actor, destination);
  if (step.t === 'go') {
    const { fx, fy, dir } = step;
    if (fx !== undefined && fy !== undefined) Object.assign(actor, { x: fx, y: fy });
    if (dir !== undefined) actor.dir = dir;
  } else if (step.t === 'exit') {
    Object.assign(actor, { atSpot: null, seated: false, sortY: null });
  }
}
