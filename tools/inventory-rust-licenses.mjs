import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const workspace = fileURLToPath(new URL('../', import.meta.url));
const { values, positionals: targets } = parseArgs({ allowPositionals: true, options: {
  metadata: { type: 'string' }, 'target-file': { type: 'string' }, package: { type: 'string' }, binary: { type: 'string' },
} });
if (values['target-file']) {
  assert.equal(targets.length, 0, 'Specify either explicit targets or a target file.');
  targets.push(readFileSync(values['target-file'], 'utf8').trim());
}
if (!targets.length) targets.push('x86_64-pc-windows-gnu', 'x86_64-unknown-linux-gnu');
assert(targets.every(target => /^[a-z0-9_]+(?:-[a-z0-9_]+){2,4}$/i.test(target)), 'Invalid Cargo target.');
if (values.metadata || values.package) assert.equal(targets.length, 1, 'Use one target for a specific build.');
if (values.package) assert(values.binary, 'A notice package must identify its binary.');

const cargo = (args) => execFileSync(process.env.CARGO ?? 'cargo', args, {
  cwd: workspace, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024,
});
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const posix = path => path.split(sep).join('/');
const noticeName = /^(LICENSE|LICENCE|COPYRIGHT|COPYING|NOTICE)(?:[._-]|$)/i;

function licenseFiles(pkg) {
  const box = dirname(pkg.manifest_path);
  // The notice-only build mounts the dependency cache, not workspace sources.
  if (!pkg.source && values.metadata && !existsSync(box)) return [];
  const files = new Set(readdirSync(box, { withFileTypes: true })
    .filter(entry => entry.isFile() && noticeName.test(entry.name)).map(entry => join(box, entry.name)));
  if (pkg.license_file) files.add(resolve(box, pkg.license_file));
  return [...files].sort().map(path => {
    const file = posix(relative(box, path));
    if (!existsSync(path)) return { file, missing: true };
    const bytes = readFileSync(path);
    return { file, bytes: bytes.length, sha256: sha(bytes) };
  });
}

function resolveTarget(target) {
  const meta = JSON.parse(values.metadata ? readFileSync(values.metadata, 'utf8')
    : cargo(['metadata', '--locked', '--offline', '--format-version', '1', '--filter-platform', target]));
  const packages = new Map(meta.packages.map(pkg => [pkg.id, pkg]));
  const graph = new Map(meta.resolve.nodes.map(node => [node.id, node]));
  const roots = meta.workspace_default_members;
  const visited = new Map();
  const walk = roots.map(id => ({ id, released: true }));
  while (walk.length) {
    const { id, released } = walk.pop();
    const pkg = packages.get(id);
    const macro = pkg.targets.some(output => output.kind.includes('proc-macro'));
    const linkedCandidate = released && !macro;
    if (visited.get(id) === true || visited.get(id) === linkedCandidate) continue;
    visited.set(id, linkedCandidate);
    for (const dep of graph.get(id).deps) {
      // Cargo already filtered platform-specific dependencies. Test edges do not
      // belong to the distribution build. Build helpers and macros stay separate.
      const normal = dep.dep_kinds.some(kind => kind.kind === null);
      const built = dep.dep_kinds.some(kind => kind.kind === 'build');
      if (normal || built) walk.push({ id: dep.pkg, released: linkedCandidate && normal });
    }
  }

  const inventory = [...visited].map(([id, linkedCandidate]) => {
    const pkg = packages.get(id);
    return {
      name: pkg.name, version: pkg.version, source: pkg.source ?? 'workspace',
      license: pkg.license ?? null, linkedCandidate, noticeFiles: licenseFiles(pkg),
    };
  }).sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
  return { inventory, visited, packages, graph };
}

const scope = 'Locked package declarations and notice files. Not a binary link map.';
const resolved = new Map(targets.map(target => [target, resolveTarget(target)]));
const lockfile = readFileSync(join(workspace, 'Cargo.lock'));
const lockSha256 = sha(lockfile);

function safeNoticePath(file) {
  return file.split('/').every(part => /^[\w.-]+$/.test(part) && part !== '.' && part !== '..');
}

const winapiOrigin = 'https://github.com/retep998/winapi-rs';
const winapiVersion = '796a8e6c2971dc2ff1bcff166e6671284f9b5b6b';
function winapiNotices(crate, id, result) {
  if (crate.name !== 'winapi-x86_64-pc-windows-gnu' || crate.version !== '0.4.0') return;
  const origin = [...result.packages.values()].find(pkg => pkg.name === 'winapi' && pkg.version === '0.3.9'
    && pkg.repository === winapiOrigin && crate.repository === winapiOrigin && pkg.license === crate.license
    && result.graph.get(pkg.id)?.deps.some(dep => dep.pkg === id));
  if (!origin) return;
  return { origin, source: `${winapiOrigin}/tree/${winapiVersion}`, files: licenseFiles(origin).filter(f => ['LICENSE-MIT', 'LICENSE-APACHE'].includes(f.file)) };
}

function grassCompilerNotice(crate) {
  const origin = 'https://github.com/connorskees/grass';
  const revision = 'e0bb9e2eabfc3a58e42b03089cd7b22c68d09d0b';
  if (crate.name !== 'grass_compiler' || crate.version !== '0.13.4'
      || crate.repository !== origin || crate.license !== 'MIT') return;
  const directory = join(workspace, 'tools', 'rust-license-overrides', 'grass_compiler-0.13.4');
  const bytes = readFileSync(join(directory, 'LICENSE'));
  return { directory, sourceRevision: `${origin}/tree/${revision}`,
    files: [{ file: 'LICENSE', bytes: bytes.length, sha256: sha(bytes) }] };
}

function makePackage(target, result) {
  const output = resolve(values.package);
  assert(!existsSync(output), 'Use a fresh notice directory for each binary.');
  const staged = [];
  const notices = [];
  for (const [id, linked] of result.visited) {
    const crate = result.packages.get(id);
    if (!linked || !crate.source) continue;
    assert(crate.license || crate.license_file, `Missing license declaration: ${id}`);
    let files = licenseFiles(crate), source = crate, sourceRevision, noticeDirectory;
    if (!files.length) {
      const companion = winapiNotices(crate, id, result);
      if (companion) ({ files, origin: source, source: sourceRevision } = companion);
      else {
        const upstream = grassCompilerNotice(crate);
        if (upstream) ({ files, sourceRevision, directory: noticeDirectory } = upstream);
      }
    }
    assert(files.length, `No copyright or license file for ${id}`);
    const directory = `${crate.name}-${crate.version}`;
    // Cargo versions can contain a single SemVer build-metadata separator.
    assert(safeNoticePath(directory.replace('+', '-')));
    for (const file of files) {
      assert(!file.missing && safeNoticePath(file.file), `Unsafe or missing notice: ${id}/${file.file}`);
      const path = resolve(noticeDirectory ?? dirname(source.manifest_path), file.file);
      assert.equal(sha(readFileSync(path)), file.sha256, path);
      staged.push({ from: path, to: join(output, directory, file.file) });
    }
    notices.push({ name: crate.name, version: crate.version, license: crate.license, noticeFiles: files,
      ...(sourceRevision ? { noticeSource: `${source.name}-${source.version}`, sourceRevision } : {}) });
  }
  assert(notices.length > 0);
  const binarySha256 = sha(readFileSync(values.binary));
  for (const { from, to } of staged) {
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(from, to);
  }
  notices.sort((a,b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
  writeFileSync(join(output,'INDEX.json'), JSON.stringify({ target, lockSha256, binarySha256, scope, notices }, null, 2) + '\n');
}

if (values.package) makePackage(targets[0], resolved.get(targets[0]));
process.stdout.write(JSON.stringify({
  lockSha256, scope,
  targets: Object.fromEntries([...resolved].map(([target,result]) => [target,result.inventory])),
}, null, 2) + '\n');
