import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const [, , inventoryFile, target, binaryFile, symbolsFile, reportFile] = process.argv;
assert(reportFile, 'Usage: node tools/audit-rust-symbols.mjs <inventory.json> <target> <binary> <defined-symbols.txt> <report.json>');

function readText(path) {
  const raw = readFileSync(path);
  if (raw[0] === 255 && raw[1] === 254) return raw.subarray(2).toString('utf16le');
  return raw.toString('utf8').replace(/^\uFEFF/, '');
}

const source = JSON.parse(readText(inventoryFile));
const packages = source.targets[target];
assert(Array.isArray(packages) && packages.length, `Missing locked target ${target}`);

// Match only a leading namespace on a defined symbol. Identifiers inside a
// generic parameter, trait argument, or relocation do not establish linkage.
const namespaces = new Map();
let defined = 0;
for (const line of readText(symbolsFile).split(/\r?\n/)) {
  const symbol = line.match(/^([0-9a-f]+)\s+(\S)\s+(.+)$/i)?.[3];
  if (!symbol) continue;
  defined++;
  const namespace = symbol.match(/^([a-z][a-z0-9_]*)::/i)?.[1];
  if (!namespace) continue;
  const info = namespaces.get(namespace) ?? { count: 0, examples: [] };
  info.count++;
  if (info.examples.length < 3) info.examples.push(symbol);
  namespaces.set(namespace, info);
}
assert(defined > 0 && namespaces.size > 0, 'No demangled defined Rust symbols; use nm --defined-only --demangle=rust.');

const counts = new Map();
for (const pkg of packages) {
  const namespace = pkg.name.replaceAll('-', '_');
  counts.set(namespace, (counts.get(namespace) ?? 0) + 1);
}
const results = packages.map(({ name, version, license, linkedCandidate }) => {
  const namespace = name.replaceAll('-', '_');
  const evidence = namespaces.get(namespace);
  return { name, version, license, linkedCandidate, namespace,
    result: !evidence ? 'not-observed' : counts.get(namespace) > 1 ? 'ambiguous-locked-version' : 'namespace-observed',
    ...evidence };
});

const report = {
  target, lockSha256: source.lockSha256,
  binarySha256: createHash('sha256').update(readFileSync(binaryFile)).digest('hex'),
  symbolsSha256: createHash('sha256').update(readFileSync(symbolsFile)).digest('hex'),
  definedSymbols: defined,
  scope: 'Positive namespace observations, not a link map. Custom library names, native symbols, inlining and stripping can hide candidates. Version matches are inferred from the lock file and never used to exclude notices.',
  packages: results,
  otherNamespaces: [...namespaces.keys()].filter(name => !counts.has(name)).sort(),
};
writeFileSync(reportFile, JSON.stringify(report, null, 2) + '\n');
console.log({ target, binary: report.binarySha256, defined,
  candidates: results.filter(row => row.linkedCandidate).length,
  observed: results.filter(row => row.linkedCandidate && row.result === 'namespace-observed').length,
  ambiguous: results.filter(row => row.linkedCandidate && row.result === 'ambiguous-locked-version').length });
