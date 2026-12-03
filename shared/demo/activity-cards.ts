import { describeTool, SPECIAL, type ActivityDescription } from '../activity';
import type { TaskItem } from '../types';
import type { DemoProject } from './workloads';

type Context = {
  source: DemoProject;
  file: string;
  roll: () => number;
  tasks: readonly TaskItem[];
};
const take = <T>(list: readonly T[], roll: () => number): T => list[Math.floor(roll() * list.length)];
type Fixture = (context: Context) => ActivityDescription;
const atFile = (name: string): Fixture => ({ file }) => describeTool(name, { file_path: file });

// Buckets make it possible to extend the demo vocabulary without teaching the
// simulator how each tool's parameters or labels are shaped.
const actions: Array<[weight: number, render: Fixture]> = [
  [26, atFile('Read')],
  [18, atFile('Edit')],
  [6, atFile('Write')],
  [12, ({ source, roll }) => describeTool('Grep', { pattern: take(source.greps, roll) })],
  [4, ({ file }) => describeTool('Glob', { pattern: '**/*' + file.slice(file.lastIndexOf('.')) })],
  [16, ({ source, roll }) => describeTool('Bash', { command: take(source.commands, roll) })],
  [6, ({ source, roll }) => describeTool('WebSearch', { query: take(source.queries, roll) })],
  [3, () => describeTool('WebFetch', { url: 'https://example.invalid/office/handbook' })],
  [4, () => SPECIAL.think()],
  [5, ({ tasks }) => describeTool('TodoWrite', { todos: tasks })],
];

export function nextTool(source: DemoProject, tasks: readonly TaskItem[], roll: () => number): ActivityDescription {
  let draw = roll() * 100;
  const file = source.root + '/' + take(source.files, roll);
  const scene: Context = { source, tasks, roll, file };
  for (const [weight, render] of actions) {
    draw -= weight;
    if (draw < 0) return render(scene);
  }
  return SPECIAL.think();
}
