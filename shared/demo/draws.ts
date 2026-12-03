type UnitDraw = () => number;

/** Bind the rehearsal's clock to its main random stream. Actor and repository choices may use their own stream. */
export class DemoDraws {
  constructor(private readonly draw: UnitDraw, private readonly speed: number) {}

  delay(from: number, until: number): number {
    const ticket = this.draw();
    const nativeTime = from + (until - from) * ticket;
    return nativeTime / this.speed;
  }

  choose<T>(choices: readonly T[], stream: UnitDraw = this.draw): T {
    const ticket = stream();
    return choices[Math.trunc(ticket * choices.length)];
  }
}

/** Only the names in the current roster occupy cast slots, including those on their way out. */
export function demoNamesInUse(roster: Iterable<{ info: { name: string } }>): ReadonlySet<string> {
  const occupied = new Set<string>();
  for (const { info } of roster) occupied.add(info.name);
  return occupied;
}
