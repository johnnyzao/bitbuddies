import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const write = (file, value) => writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
const backend = resolve(process.env.BITBUDDIES_MARKETPLACE_TEST_BIN ??
  join(root, "target", "debug", process.platform === "win32" ? "bitbuddies-backend.exe" : "bitbuddies-backend"));
const claude = process.env.BITBUDDIES_CLAUDE_BIN || "claude";
const catalogPath = ".claude-plugin/marketplace.json";
const manifestPath = ".claude-plugin/plugin.json";
const catalog = read(join(root, catalogPath));
const plugins = catalog.plugins.map(({ name, source }) => ({ id: name + "@bitbuddies", source }));
const [observer, permissions, messages] = plugins.map(({ id }) => id);
assert.deepEqual([observer, permissions, messages], [
  "bitbuddies@bitbuddies", "bitbuddies-permissions@bitbuddies", "bitbuddies-messages@bitbuddies",
]);
assert(existsSync(backend), "Build the BitBuddies backend before running this test.");

const temp = mkdtempSync(join(tmpdir(), "bitbuddies-claude-marketplace-"));
const repository = join(temp, "catalog");
const work = join(temp, "project");
const fresh = join(temp, "fresh");
const migrate = join(temp, "migrate");
const url = "https://bitbuddies-marketplace.invalid/catalog.git";
const broken = "https://bitbuddies-marketplace.invalid/missing.git";
const env = { ...process.env };
for (const key of Object.keys(env)) {
  if (/^(CLAUDE|ANTHROPIC|CODEX_HOME|BITBUDDIES|GIT_CONFIG)/i.test(key)) delete env[key];
}
Object.assign(env, {
  HOME: temp, USERPROFILE: temp, XDG_CONFIG_HOME: join(temp, "xdg"),
  GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: join(temp, "gitconfig"),
  GIT_TERMINAL_PROMPT: "0", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
});
const run = (bin, args, { cwd = work, profile = fresh, fail = false, log = false } = {}) => {
  const result = spawnSync(bin, args, {
    cwd, env: { ...env, CLAUDE_CONFIG_DIR: profile }, encoding: "utf8", timeout: 170_000,
  });
  if (result.error) throw result.error;
  assert.equal(result.status === 0, !fail, [bin, ...args, result.stderr, result.stdout].join(" "));
  if (log) console.log(result.stdout.trim());
  return result.stdout.trim();
};
const git = (...args) => run("git", args, { cwd: repository });
const cc = (profile, ...args) => run(claude, args, { profile });
const install = (profile, args = [], fail = false) => run(
  backend, ["mod", "install", "--account", profile,
    ...(claude === "claude" ? [] : ["--claude", resolve(claude)]), ...args], { profile, fail },
);
const listed = (profile) => JSON.parse(cc(profile, "plugin", "list", "--json"));
const markets = (profile) => JSON.parse(cc(profile, "plugin", "marketplace", "list", "--json"));
const versions = Object.fromEntries(plugins.map(({ id, source }) => [id, read(join(root, source, manifestPath)).version]));
const previous = (version) => {
  const match = /^(\d+\.\d+\.)(\d+)$/.exec(version);
  assert(match, "The pilot expects a stable semantic version.");
  return Number(match[2]) > 0 ? match[1] + (Number(match[2]) - 1) : version + "-pilot.1";
};
const commit = (subject) => {
  git("add", ".");
  git("-c", "user.name=BitBuddies", "-c", "user.email=bitbuddies@example.invalid", "commit", "-qm", subject);
};
const verifySource = (profile, type) => {
  const entry = markets(profile).find(({ name }) => name === "bitbuddies");
  assert.equal(entry?.source, type);
  if (type === "git") assert.equal(entry.url, url);
};
const verifyInstalled = (profile, expected, baseline = false) => {
  const entries = listed(profile);
  assert.deepEqual(entries.map(({ id }) => id).sort(), Object.keys(expected).sort());
  for (const { id, version, enabled, installPath, folderVersion } of entries) {
    const want = baseline ? previous(versions[id]) : versions[id];
    assert.equal(version, want, id);
    assert.equal(enabled, expected[id], id);
    const cached = read(join(installPath, manifestPath));
    assert.equal(cached.version, want, id);
    const source = plugins.find((plugin) => plugin.id === id).source;
    const expectedNotice = readFileSync(baseline ? join(root, "LICENSE") : join(root, source, "LICENSE"), "utf8");
    const installedNotice = readFileSync(join(installPath, "LICENSE"), "utf8");
    assert.equal(installedNotice.replaceAll("\r\n", "\n"), expectedNotice.replaceAll("\r\n", "\n"), id);
    if (folderVersion) assert.equal(folderVersion, want, id);
  }
};

try {
  for (const dir of [repository, work, fresh, migrate]) mkdirSync(dir);
  run("git", ["config", "--file", env.GIT_CONFIG_GLOBAL, "url." + pathToFileURL(repository).href + ".insteadOf", url]);
  run("git", ["config", "--file", env.GIT_CONFIG_GLOBAL, "url." + pathToFileURL(join(temp, "missing")).href + ".insteadOf", broken]);
  for (const file of [catalogPath, "LICENSE"]) {
    mkdirSync(join(repository, file, ".."), { recursive: true });
    cpSync(join(root, file), join(repository, file));
  }
  for (const { source } of plugins) {
    for (const file of [manifestPath, "hooks", "tests", "LICENSE"]) {
      if (existsSync(join(root, source, file))) {
        mkdirSync(join(repository, source, file, ".."), { recursive: true });
        cpSync(join(root, source, file), join(repository, source, file), { recursive: true });
      }
    }
    const file = join(repository, source, manifestPath);
    const manifest = read(file);
    write(file, { ...manifest, version: previous(manifest.version) });
    cpSync(join(root, "LICENSE"), join(repository, source, "LICENSE"));
  }
  write(join(repository, catalogPath), { ...catalog, version: previous(catalog.version) });
  git("init", "-q", "-b", "claude-plugins");
  commit("BitBuddies Claude Code plugins: pilot baseline");
  run(claude, ["--version"], { log: true });
  for (const directory of [repository, ...plugins.map(({ source }) => join(repository, source))]) {
    run(claude, ["plugin", "validate", "--strict", directory]);
  }

  install(fresh, ["--marketplace", url]);
  verifySource(fresh, "git");
  verifyInstalled(fresh, { [observer]: true }, true);
  assert.equal(read(join(fresh, "settings.json")).env?.BITBUDDIES_INTEGRATION_BIN, undefined);
  install(fresh, ["--with-permissions", "--with-messages"]);
  verifyInstalled(fresh, { [observer]: true, [permissions]: true, [messages]: true }, true);
  assert.equal(resolve(read(join(fresh, "settings.json")).env.BITBUDDIES_INTEGRATION_BIN), backend);
  console.log("PASS clean Git install and explicit opt-in");

  cc(migrate, "plugin", "marketplace", "add", repository);
  for (const { id } of plugins) cc(migrate, "plugin", "install", id);
  cc(migrate, "plugin", "disable", permissions);
  cc(migrate, "plugin", "disable", messages);
  verifySource(migrate, "directory");
  install(migrate, ["--marketplace", broken], true);
  verifySource(migrate, "directory");
  verifyInstalled(migrate, { [observer]: true, [permissions]: false, [messages]: false }, true);
  assert.equal(read(join(migrate, "settings.json")).extraKnownMarketplaces.bitbuddies.source.source, "directory");
  console.log("PASS unavailable Git source leaves the local installation intact");

  for (const file of [catalogPath, ...plugins.flatMap(({ source }) => [join(source, manifestPath), join(source, "LICENSE")])]) {
    cpSync(join(root, file), join(repository, file));
  }
  commit("BitBuddies Claude Code plugins: Git distribution candidate");
  install(fresh, ["--marketplace", url]);
  verifySource(fresh, "git");
  verifyInstalled(fresh, { [observer]: true, [permissions]: true, [messages]: true });
  install(migrate, ["--marketplace", url]);
  verifySource(migrate, "git");
  verifyInstalled(migrate, { [observer]: true, [permissions]: false, [messages]: false });
  install(migrate);
  verifySource(migrate, "git");
  verifyInstalled(migrate, { [observer]: true, [permissions]: false, [messages]: false });
  console.log("PASS Git update, migration, and subsequent updates preserve activation state");

  for (const { id, source } of plugins) {
    const { installPath } = listed(fresh).find((plugin) => plugin.id === id);
    run(claude, ["plugin", "validate", "--strict", installPath]);
    if (existsSync(join(repository, source, "tests"))) run(claude, ["plugin", "test", installPath]);
  }
  console.log("PASS all three installed packages validate; both installed mods pass their tests");

  if (process.argv.includes("--runtime")) {
    run("python3", [join(root, "scripts", "test-claude-marketplace-runtime.py"), backend, claude], { log: true });
  }
  if (process.env.BITBUDDIES_MARKETPLACE_TEST_BUNDLE) {
    git("bundle", "create", resolve(process.env.BITBUDDIES_MARKETPLACE_TEST_BUNDLE), "refs/heads/claude-plugins");
  }
} finally {
  rmSync(temp, { recursive: true, force: true, maxRetries: 5 });
}
