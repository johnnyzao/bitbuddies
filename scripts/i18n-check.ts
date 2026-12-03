import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseSync } from 'vite';
import { DICTIONARIES } from '../shared/locales/all';

const ROOT = join(import.meta.dirname, '..');
const scanRoots = ['bitbuddies-frontend/src', 'bitbuddies-frontend/tools', 'shared', 'scripts', 'mod'];
const ignored = new Set(['dist', 'locales', 'node_modules']);

type Syntax = {
  type: string;
  start: number;
  name?: string;
  value?: string;
  computed?: boolean;
  property?: Syntax;
  callee?: Syntax;
  arguments?: Syntax[];
  expressions?: Syntax[];
  quasis?: { value: { cooked: string | null } }[];
};

function translationReference(callee: Syntax): Syntax | undefined {
  const name = callee.type === 'MemberExpression' && !callee.computed ? callee.property : callee;
  return name?.type === 'Identifier' && name.name === 'tr' ? name : undefined;
}

function sourceMessage(node: Syntax | undefined): string | undefined {
  if (node?.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node?.type === 'TemplateLiteral' && node.expressions?.length === 0) {
    return node.quasis?.[0]?.value.cooked ?? undefined;
  }
}

export function translationCalls(filename: string, text: string): { key: string; line: number }[] {
  const { program } = parseSync(filename, text, { lang: 'ts' });
  const calls: { key: string; start: number }[] = [];
  function visit(value: unknown): void {
    if (Array.isArray(value)) {
      for (const child of value) visit(child);
    } else if (value && typeof value === 'object' && 'type' in value && 'start' in value) {
      const node = value as Syntax;
      if (node.type === 'CallExpression' && node.callee) {
        const name = translationReference(node.callee);
        const key = sourceMessage(node.arguments?.[0]);
        if (name && key !== undefined) calls.push({ key, start: name.start });
      }
      for (const child of Object.values(value)) visit(child);
    }
  }
  visit(program);
  return calls.sort((a, b) => a.start - b.start).map(({ key, start }) => ({
    key,
    line: text.slice(0, start).split('\n').length,
  }));
}

export function collectKeys(root = ROOT): Map<string, string[]> {
  const inventory = new Map<string, string[]>();
  function scan(dir: string): void {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const file = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!ignored.has(entry.name)) scan(file);
      } else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts') && entry.name !== 'i18n-check.ts') {
        const text = readFileSync(file, 'utf8').replace(/\r\n?/g, '\n');
        for (const { key, line } of translationCalls(file, text)) {
          if (!inventory.has(key)) inventory.set(key, []);
          inventory.get(key)!.push(`${relative(root, file)}:${line}`);
        }
      }
    }
  }
  for (const dir of scanRoots) scan(join(root, dir));
  return inventory;
}

export function* coverageReport(
  keys: ReadonlyMap<string, readonly string[]>,
  only?: string,
  dictionaries: Record<string, Readonly<Record<string, string>>> = DICTIONARIES,
): Iterable<string> {
  if (!only || only === 'en') yield `en: ${keys.size} source messages`;
  for (const [language, entries] of Object.entries(dictionaries)) {
    if (only && language !== only) continue;
    const gaps = [...keys].filter(([key]) => !Object.hasOwn(entries, key));
    yield `${language}: ${keys.size - gaps.length}/${keys.size} messages translated`;
    for (const [key, [location]] of gaps) yield `  missing: ${JSON.stringify(key)} (${location})`;
    for (const key of Object.keys(entries)) {
      if (!keys.has(key)) yield `  unused:  ${JSON.stringify(key)}`;
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  for (const line of coverageReport(collectKeys(), process.argv[2])) console.log(line);
}
