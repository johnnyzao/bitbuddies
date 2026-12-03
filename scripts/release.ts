import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const usage = 'Usage: npm run release [-- --dry-run]\nPublishes the version from package.json to GitHub with the notes of CHANGELOG.md.';

function isVersionHeading(line: string, version: string): boolean {
  if (!line.startsWith('## ')) return false;
  const heading = line.slice(3);
  return ['', '[', 'v', '[v'].some(prefix => {
    const title = prefix + version;
    return heading.startsWith(title) && /^\]?(?:\s|$)/.test(heading.slice(title.length));
  });
}

export function changelogSection(markdown: string, version: string): string | undefined {
  const lines = markdown.split(/\r?\n/);
  const title = lines.findIndex(line => isVersionHeading(line, version));
  if (title < 0) return;
  const end = lines.findIndex((line, i) => i > title && (line.startsWith('## ') || /^\[[^\]]+\]:\s/.test(line)));
  return lines.slice(title + 1, end === -1 ? lines.length : end).join('\n').trim() || undefined;
}

const heading = /^#{1,6}\s/;
const block = /^(?:#{1,6}\s|[-*+]\s|\d+[.)]\s|[>|])/;

export function unwrapMarkdown(markdown: string): string {
  const groups: { parts: string[]; wrap: boolean }[] = [];
  let inFence = false;
  for (const source of markdown.split('\n')) {
    const trimmed = source.trim();
    const fenceLine = trimmed.startsWith('```') || trimmed.startsWith('~~~');
    const previous = groups.at(-1);
    if (!inFence && !fenceLine && trimmed && !block.test(trimmed) && previous?.wrap) {
      previous.parts.push(trimmed);
    } else {
      groups.push({
        parts: [source],
        wrap: !inFence && !fenceLine && !!trimmed && !trimmed.startsWith('|') && !heading.test(trimmed),
      });
    }
    if (fenceLine) inFence = !inFence;
  }
  return groups.map(group => group.parts.join(' ')).join('\n');
}

export interface ReleaseEnvironment {
  version(): string;
  changelog(): string;
  run(command: 'git' | 'gh', args: string[], quiet?: boolean): string;
  withNotes<T>(notes: string, useFile: (path: string) => T): T;
  print(text: string): void;
  error(text: string): void;
}

export function releaseCommand(args: string[], io: ReleaseEnvironment): number {
  const fail = (message: string) => {
    io.error(`✗ ${message}`);
    return 1;
  };
  const unknown = args.find(arg => arg !== '--dry-run' && arg !== '-h' && arg !== '--help');
  if (unknown !== undefined) return fail(`unknown option: ${unknown}`);
  if (args.includes('-h') || args.includes('--help')) {
    io.print(usage);
    return 0;
  }
  const version = io.version();
  const section = changelogSection(io.changelog(), version);
  if (!section) return fail(`CHANGELOG.md does not have the section "## [${version}]" (or it is empty): add the release notes for this version.`);

  const git = (...args: string[]) => io.run('git', args);
  const branch = git('rev-parse', '--abbrev-ref', 'HEAD');
  if (branch !== 'main') return fail(`publish from main (you are in ${branch}).`);
  if (git('status', '--porcelain')) return fail('Commit the pending changes before publishing.');
  git('fetch', '--quiet', '--tags', 'origin');
  if (git('rev-parse', 'HEAD') !== git('rev-parse', 'origin/main')) {
    return fail('Local main differs from origin/main. Pull or push to synchronize it.');
  }

  const tag = `v${version}`;
  const title = `BitBuddies ${tag}`;
  let existing = true;
  try {
    io.run('git', ['rev-parse', '--quiet', '--verify', `refs/tags/${tag}`], true);
  } catch {
    existing = false;
  }
  if (existing) return fail(`Tag ${tag} already exists. Bump the version in package.json first.`);

  const notes = unwrapMarkdown(section);
  io.print(`${title}\n\n${notes}\n`);
  if (args.includes('--dry-run')) {
    io.print('(--dry-run: nothing was published)');
    return 0;
  }

  const url = io.withNotes(notes + '\n', file => {
    git('tag', '-a', tag, '-m', title);
    git('push', 'origin', tag);
    return io.run('gh', ['release', 'create', tag, '--verify-tag', '--title', title, '--notes-file', file]);
  });
  io.print(`✓ Published release: ${url}`);
  return 0;
}

const environment: ReleaseEnvironment = {
  version: () => (JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string }).version,
  changelog: () => readFileSync(join(root, 'CHANGELOG.md'), 'utf8'),
  run: (command, args, quiet) => execFileSync(command, args, {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', quiet ? 'ignore' : 'inherit'],
  }).trim(),
  withNotes(notes, useFile) {
    const scratch = mkdtempSync(join(tmpdir(), 'bitbuddies-release-'));
    try {
      const file = join(scratch, 'notes.md');
      writeFileSync(file, notes);
      return useFile(file);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  },
  print: console.log,
  error: console.error,
};

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = releaseCommand(process.argv.slice(2), environment);
}
