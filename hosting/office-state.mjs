import { createReadStream, createWriteStream } from 'node:fs';
import { cp, link, lstat, mkdir, mkdtemp, readdir, readFile, rename, rm, rmdir, unlink, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const STATE_FILES = new Set(['rooms.json', 'names.json', 'world.json', 'dismissed-sessions.json']);
const STATE_PATHS = new Map([
  ['timeline', /^\d{4}-\d{2}-\d{2}(?:-\d+)?\.jsonl$/],
  ['stats', /^\d{4}-\d{2}-\d{2}\.json$/],
  ['bitbuddies-office', /^(?:diary|hidden-projects|project-icons)\.json$/],
]);
const PORTABLE_PATH = /^[A-Za-z0-9._-]+$/;
const SESSION_LOG = /^rollout-[0-9TZ:-]+-([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\.jsonl$/i;
const CODEX_TREES = ['sessions', 'archived_sessions'];
const sessionLogMatch = name => SESSION_LOG.exec(name.replace(/\.zst$/i, ''));

async function optional(path) {
  try { return await lstat(path); } catch (error) { if (error.code !== 'ENOENT') throw error; }
}

async function transferTree(entries, source, output, accept, depth = 0) {
  if (depth > 6) throw new Error('Unsupported nesting in office data');
  for (const name of entries.sort()) {
    if (!PORTABLE_PATH.test(name)) continue;
    const from = join(source, name);
    const to = join(output, name);
    const info = await optional(from);
    if (info?.isFile() && accept(name, false, depth)) {
      await mkdir(output, { recursive: true, mode: 0o700 });
      await cp(from, to, { verbatimSymlinks: true, errorOnExist: true, force: false });
    } else if (info?.isDirectory() && accept(name, true, depth)) {
      await transferTree(await readdir(from), from, to, accept, depth + 1);
    }
  }
}

function nested(source, dest) {
  const inside = relative(source, dest);
  return inside === '' || !isAbsolute(inside) && inside !== '..' && !inside.startsWith('../') && !inside.startsWith('..\\');
}

function normalizeRoot(path) {
  const root = path.replaceAll('\\', '/').replace(/\/+$/, '');
  if (!/^(?:[a-z]:\/|\/)/i.test(root) || root.split('/').some(part => part === '..' || part === '.')) {
    throw new Error('Project roots must be absolute paths');
  }
  return root;
}

function rebase([oldRoot, newRoot]) {
  const from = normalizeRoot(oldRoot);
  const to = normalizeRoot(newRoot);
  const fold = value => /^[a-z]:\//i.test(from) ? value.toLowerCase() : value;
  return value => {
    const path = value.replaceAll('\\', '/');
    return fold(path) === fold(from) || fold(path).startsWith(fold(from) + '/') ? to + path.slice(from.length) : value;
  };
}

async function projectPaths(stage, roots) {
  const mapPath = rebase(roots);
  for (const [file, field] of [['rooms.json', 'aliases'], ['names.json', 'rooms']]) {
    const path = join(stage, file);
    if (!(await optional(path))?.isFile()) continue;
    const data = JSON.parse(await readFile(path, 'utf8'));
    if (!data[field] || typeof data[field] !== 'object' || Array.isArray(data[field])) continue;
    const entries = new Map();
    for (const [key, value] of Object.entries(data[field])) {
      const moved = mapPath(key);
      if (entries.has(moved)) throw new Error('The project root mapping would merge two rooms');
      entries.set(moved, value);
    }
    data[field] = Object.fromEntries(entries);
    await writeFile(path, JSON.stringify(data) + '\n', { mode: 0o600 });
  }
}

export async function copyOffice(source, destination, sourceCodex, roots) {
  source = resolve(source);
  destination = resolve(destination);
  if (!(await optional(source))?.isDirectory() || await optional(destination)
    || nested(source, destination) || nested(destination, source)) {
    throw new Error('Use an existing stopped office state and a fresh destination outside it');
  }
  await mkdir(dirname(destination), { recursive: true });
  const stage = await mkdtemp(join(dirname(destination), '.office-copy-'));
  try {
    await transferTree(await readdir(source), source, stage, (name, dir) => !dir && STATE_FILES.has(name));
    if (roots) await projectPaths(stage, roots);
    for (const [directory, matcher] of STATE_PATHS) {
      const path = join(source, directory);
      if (!(await optional(path))?.isDirectory()) continue;
      await transferTree(await readdir(path), path, join(stage, directory), (name, dir) => !dir && matcher.test(name));
    }
    // Export only Codex transcript data. Keep it separate from the destination's new login.
    if (sourceCodex) {
      for (const directory of CODEX_TREES) {
        const path = join(resolve(sourceCodex), directory);
        if (!(await optional(path))?.isDirectory()) continue;
        await transferTree(await readdir(path), path, join(stage, 'codex-transcripts', directory),
          (name, dir, depth) => dir ? depth < 3 && /^\d{2,4}$/.test(name) : !!sessionLogMatch(name));
      }
    }
    await writeFile(join(stage, 'office-copy.json'), '{"version":1,"copiedCredentialFiles":false}\n', { mode: 0o600 });
    await rename(stage, destination);
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

async function codexFiles(root, parts, depth = 0) {
  const directory = join(root, ...parts);
  const info = await optional(directory);
  if (!info) return [];
  if (!info.isDirectory()) throw new Error('Codex history directories must not be links or files');
  const files = [];
  for (const name of (await readdir(directory)).sort()) {
    if (!PORTABLE_PATH.test(name)) continue;
    const id = sessionLogMatch(name)?.[1].toLowerCase();
    const next = [...parts, name];
    if (id) {
      if ((await optional(join(root, ...next)))?.isFile()) files.push({ parts: next, id, compressed: /\.zst$/i.test(name) });
      else throw new Error('Codex history files must not be links or directories');
    } else if (depth < 3 && /^\d{2,4}$/.test(name)) {
      files.push(...await codexFiles(root, next, depth + 1));
    }
  }
  return files;
}

async function restoreLog(from, to, mapPath) {
  if (!mapPath) return cp(from, to, { errorOnExist: true, force: false });
  const input = createReadStream(from);
  const lines = createInterface({ input, crlfDelay: Infinity });
  async function* rewrite() {
    try {
      for await (const line of lines) {
        let data;
        try { data = JSON.parse(line); } catch { /* Preserve unreadable rows as-is. */ }
        if ((data?.type === 'session_meta' || data?.type === 'turn_context') && typeof data.payload?.cwd === 'string') {
          const current = data.payload.cwd;
          data.payload.cwd = mapPath(current);
          if (current !== data.payload.cwd) {
            yield JSON.stringify(data) + '\n';
            continue;
          }
        }
        yield line + '\n';
      }
    } finally { lines.close(); input.destroy(); }
  }
  return pipeline(rewrite(), createWriteStream(to, { flags: 'wx', mode: 0o600 }));
}

export async function importCodex(officeExport, codexHome, roots) {
  const marker = resolve(officeExport, 'office-copy.json');
  const source = resolve(officeExport, 'codex-transcripts');
  const target = resolve(codexHome);
  if (!(await optional(marker))?.isFile() || JSON.parse(await readFile(marker, 'utf8'))?.version !== 1
    || !(await optional(source))?.isDirectory() || !(await optional(target))?.isDirectory()
    || nested(source, target) || nested(target, source)) {
    throw new Error('Use an office export and an existing distinct Codex home');
  }
  const mapPath = roots && rebase(roots);
  const exported = (await Promise.all(CODEX_TREES.map(tree => codexFiles(source, [tree])))).flat();
  const occupied = new Set((await Promise.all(CODEX_TREES.map(tree => codexFiles(target, [tree])))).flat().map(row => row.id));
  for (const row of exported) {
    if (occupied.has(row.id)) throw new Error('A Codex session with the same ID already exists');
    if (row.compressed && mapPath) throw new Error('Cannot rebase compressed Codex history');
    occupied.add(row.id);
  }
  const stage = await mkdtemp(join(target, '.history-import-'));
  const linked = [];
  const createdDirs = [];
  try {
    for (const { parts } of exported) {
      const staged = join(stage, ...parts);
      await mkdir(dirname(staged), { recursive: true, mode: 0o700 });
      await restoreLog(join(source, ...parts), staged, mapPath);
    }
    for (const { parts } of exported) {
      let directory = target;
      for (const part of parts.slice(0, -1)) {
        directory = join(directory, part);
        const info = await optional(directory);
        if (!info) { await mkdir(directory, { mode: 0o700 }); createdDirs.push(directory); }
        else if (!info.isDirectory()) throw new Error('Codex history directories must not be links or files');
      }
      const staged = join(stage, ...parts);
      const written = join(target, ...parts);
      await link(staged, written);
      linked.push([staged, written]);
    }
    return linked.length;
  } catch (error) {
    for (const [staged, written] of linked.reverse()) {
      const from = await optional(staged);
      const to = await optional(written);
      if (from && to && from.dev === to.dev && from.ino === to.ino) await unlink(written);
    }
    for (const directory of createdDirs.reverse()) await rmdir(directory).catch(() => {});
    throw error;
  } finally { await rm(stage, { recursive: true, force: true }); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const restoring = argv[0] === 'import-codex';
  if (restoring) argv.shift();
  const [source, destination, ...options] = argv;
  const codex = !restoring && options[0] && options[0] !== '--project-roots' ? options.shift() : undefined;
  const roots = options.length === 3 && options[0] === '--project-roots' ? options.slice(1) : undefined;
  if (!source || !destination || (options.length && !roots)) {
    throw new Error(restoring
      ? 'Usage: node hosting/office-state.mjs import-codex OFFICE_EXPORT DESTINATION_CODEX_HOME [--project-roots OLD_ROOT NEW_ROOT]'
      : 'Usage: node hosting/office-state.mjs SOURCE_STATE NEW_STATE [SOURCE_CODEX_HOME] [--project-roots OLD_ROOT NEW_ROOT]');
  }
  if (restoring) console.log('Imported Codex transcripts:', await importCodex(source, destination, roots));
  else await copyOffice(source, destination, codex, roots);
}
