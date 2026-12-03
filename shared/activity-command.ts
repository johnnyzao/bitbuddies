import type { ActivityKind } from './types';
import { basename, caption, safeLabel, type ActivityDescription } from './activity-caption';
import { shellWords, splitShell } from './activity-shell';
import { tr } from './i18n';

type Command = { path: string; args: string[] };
type Cue = readonly [kind: ActivityKind, icon: string, text: string];
const names = (list: string): Set<string> => new Set(list.split(' '));

const variable = /^[a-z_]\w*(?:=|$)/i;
const wrappers = new Map([
  ['sudo', names('-u -g -p -C -h -U')], ['time', new Set<string>()], ['nohup', new Set<string>()],
  ['exec', names('-a')], ['builtin', new Set<string>()], ['nice', names('-n')],
  ['caffeinate', names('-t -w')], ['stdbuf', new Set<string>()], ['unbuffer', new Set<string>()],
  ['command', new Set<string>()], ['npx', names('-p --package -c --call')], ['bunx', names('-p --package')],
  ['env', names('-u -C -S --unset --chdir')], ['timeout', names('-s -k --signal --kill-after')],
  ['gtimeout', names('-s -k --signal --kill-after')],
]);
const packageRunners = new Map([
  ['npm', names('exec')], ['pnpm', names('exec dlx')], ['yarn', names('exec dlx')],
]);

function unwrap(source: string): Command | undefined {
  const argv = shellWords(source);
  let stop = argv.length;
  while (stop && (argv[stop - 1] === '}' || argv[stop - 1] === ')')) stop--;
  let cursor = 0;
  while (cursor < stop) {
    const name = argv[cursor];
    const next = argv[cursor + 1];
    if ((name.includes('=') && variable.test(name)) || name === '!' || name === '{') {
      cursor++;
      continue;
    }
    if (packageRunners.get(name)?.has(next)) {
      cursor += 2;
      if (argv[cursor] === '--') cursor++;
      continue;
    }
    const flags = wrappers.get(name);
    if (!flags || cursor + 1 >= stop || (name === 'command' && (next === '-v' || next === '-V'))) break;
    cursor++;
    while (cursor < stop && argv[cursor].startsWith('-')) {
      const option = argv[cursor++];
      if (option === '--') break;
      if (flags.has(option)) cursor++;
    }
    if (name === 'timeout' || name === 'gtimeout') cursor++;
  }
  return cursor < stop ? { path: argv[cursor], args: argv.slice(cursor + 1, stop) } : undefined;
}

const redirected = /^\d*(?:&>>?|>>?(?:&)?|<<<|<<|<)(.*)$/;
const stdout = /^1?(>>?)([^>].*|)$/;

function redirectOutput(args: readonly string[]): string | undefined {
  for (const [index, word] of args.entries()) {
    const match = stdout.exec(word);
    if (match) return match[2] || args[index + 1];
  }
}

function* cleanArgs(args: readonly string[]): Generator<string> {
  let redirectValue = false;
  for (const arg of args) {
    if (redirectValue) {
      redirectValue = false;
      continue;
    }
    const redirection = redirected.exec(arg);
    if (!redirection) yield arg;
    else redirectValue = redirection[1] === '';
  }
}

function operands(args: readonly string[], options: ReadonlyMap<string, number> = new Map()): string[] {
  const out: string[] = [];
  let optionMode = true;
  let omit = 0;
  for (const arg of cleanArgs(args)) {
    if (omit) omit--;
    else if (!optionMode || arg === '-' || !arg.startsWith('-')) out.push(arg);
    else if (arg === '--') optionMode = false;
    else omit = options.get(arg) ?? 0;
  }
  return out;
}

const arity = (list: string): Map<string, number> => new Map(list.split(' ').map(key => [key, 1]));
const preparation = names('cd pushd popd set shopt source . true false : trap ulimit umask clear sleep echo printf do done then fi else esac');
const environment = names('export unset local readonly');

function preparatory({ path, args }: Command): boolean {
  if (environment.has(path)) return args.every(arg => arg.startsWith('-') || variable.test(arg));
  if (path === 'echo' || path === 'printf') return !redirectOutput(args);
  return preparation.has(path);
}

const portuguese = names('de da do das dos para pra com em no na nos nas um uma os as que por sem ao aos pelo pela e o');
const english = names('the of to for with and in on from an by into all its is are run check start stop show list get read count find kill build test verify wait open print fetch install update create remove screenshot');
export function looksPortuguese(value: string): boolean {
  let votes = 0;
  for (const word of value.toLowerCase().match(/[a-z_]\w*/g) ?? []) {
    if (portuguese.has(word)) votes++;
    if (english.has(word)) votes--;
    if (word.length > 4 && /(?:ando|endo|indo)$/.test(word)) votes++;
  }
  const accents = value.match(/[ãõçáéíóúâêôà]/gi)?.length ?? 0;
  return votes + 2 * accents > 0;
}

const localHosts = names('localhost 0.0.0.0 ::1');
const urlShape = /^(?:https?:\/\/)?(?:localhost|\[[a-f\d:]+\]|[\w-]+(?:\.[\w-]+)+)(?::\d+)?(?:[/?#]\S*)?$/i;
const httpOperands = arity([
  '-H -d -X -o -u -A -e -b -c -F -T -w -m -x -K -r -E -U -Y -y -z -P -Q -O -t',
  '--header --data --data-raw --data-binary --data-urlencode --json --request --output --user --user-agent',
  '--referer --cookie --cookie-jar --form --upload-file --write-out --max-time --connect-timeout --proxy',
  '--retry --retry-delay --cacert --cert --key --resolve --interface --limit-rate --range --config',
  '--output-document --directory-prefix --tries --timeout --password --http-user --http-password',
].join(' '));

function httpCaption(args: readonly string[]): Cue {
  const tokens = Array.from(cleanArgs(args));
  const explicit = tokens.findIndex(arg => arg === '--url' || arg.startsWith('--url='));
  const target = explicit < 0 ? operands(tokens, httpOperands).find(arg => urlShape.test(arg))
    : tokens[explicit] === '--url' ? tokens[explicit + 1] : tokens[explicit].slice(6);
  if (target) try {
    const link = new URL(/^https?:\/\//i.test(target) ? target : 'http://' + target);
    const host = link.hostname.startsWith('[') ? link.hostname.slice(1, -1) : link.hostname;
    const local = localHosts.has(host) || host.startsWith('127.');
    if (!local) return ['web', '🌐', tr("Calling {0}", [host.replace(/^www\./, '')])];
    const label = link.pathname.startsWith('/api') ? tr("Testing the local API") : tr("Testing the local server");
    return ['web', '🌐', label + ' (' + safeLabel((link.port ? ':' + link.port : '') + link.pathname, 22) + ')'];
  } catch { /* Leave a generic caption for a malformed target. */ }
  return ['web', '🌐', tr("Making an HTTP request")];
}

const gitOps = new Map<string, () => Cue>([
  ['add', () => ['git', '🌿', tr("Staging files (git add)")]],
  ['blame', () => ['git', '🌿', tr("Seeing who changed each line")]],
  ['branch', () => ['git', '🌿', tr("Checking branches")]],
  ['checkout', () => ['git', '🌿', tr("Switching branches")]],
  ['cherry-pick', () => ['git', '🍒', tr("Picking a commit (cherry-pick)")]],
  ['clone', () => ['git', '⬇️', tr("Cloning a repository")]],
  ['commit', () => ['git', '📦', tr("Committing")]],
  ['diff', () => ['git', '🌿', tr("Reviewing changes (diff)")]],
  ['fetch', () => ['git', '⬇️', tr("Fetching from remote (git fetch)")]],
  ['log', () => ['git', '🌿', tr("Reading git history")]],
  ['merge', () => ['git', '🔀', tr("Merging")]],
  ['pull', () => ['git', '⬇️', tr("Pulling from remote (git pull)")]],
  ['push', () => ['git', '🚀', tr("Pushing commits (git push)")]],
  ['rebase', () => ['git', '🔀', tr("Rebasing")]],
  ['reset', () => ['git', '🌿', tr("Undoing changes (git reset)")]],
  ['restore', () => ['git', '🌿', tr("Restoring files (git restore)")]],
  ['show', () => ['git', '🌿', tr("Looking at a commit (git show)")]],
  ['stash', () => ['git', '🌿', tr("Stashing changes (stash)")]],
  ['status', () => ['git', '🌿', tr("Checking git status")]],
  ['switch', () => ['git', '🌿', tr("Switching branches")]],
  ['tag', () => ['git', '🏷️', tr("Working with tags")]],
  ['worktree', () => ['git', '🌿', tr("Working with worktrees")]],
]);
const gitFlags = arity('-C -c --git-dir --work-tree --namespace');
const gitCaption = (args: readonly string[]): Cue => {
  const [action] = operands(args, gitFlags);
  return gitOps.get(action)?.() ?? ['git', '🌿', action ? 'git ' + action : tr("Using git")];
};

const summaryForProgram: Array<[ReadonlySet<string>, () => Cue]> = [
  [names('ls find tree fd du df eza exa'), () => ['read', '📂', tr("Exploring folders")]],
  [names('pushd cd'), () => ['read', '📂', tr("Changing folders")]],
  [names('psql mysql sqlite3 redis-cli mongosh mongo duckdb'), () => ['run', '🗄️', tr("Querying the database")]],
  [names('ln rm mv cp mkdir rmdir touch chmod chown rsync tar zip unzip gzip gunzip xattr'), () => ['run', '🗂️', tr("Organizing files")]],
  [names('wait sleep'), () => ['wait', '⏳', tr("Waiting a bit")]],
  [names('xdg-open open'), () => ['run', '🖥️', tr("Opening on the computer")]],
  [names('code cursor subl vim nvim nano emacs'), () => ['edit', '✏️', tr("Opening in the editor")]],
  [names('kill killall pkill'), () => ['run', '🛑', tr("Stopping a process")]],
  [names('jobs ps pgrep top htop'), () => ['run', '🔍', tr("Checking processes")]],
  [names('command which whereis type'), () => ['search', '🔎', tr("Looking for a program")]],
  [names('diff cmp comm colordiff delta'), () => ['read', '🔀', tr("Comparing files")]],
  [names('date'), () => ['run', '🕒', tr("Checking the date and time")]],
  [names('env printenv'), () => ['run', '🔍', tr("Checking environment variables")]],
  [names('stat file md5 md5sum shasum sha256sum realpath readlink'), () => ['read', '🔍', tr("Checking a file")]],
  [names('claude'), () => ['run', '🤖', tr("Running Claude Code")]],
  [names('pbcopy pbpaste'), () => ['run', '📋', tr("Using the clipboard")]],
];
const staticCues = new Map([...summaryForProgram].flatMap(([group, translate]) =>
  Array.from(group, name => [name, translate] as const)));

const buildTools = names('vite tsc webpack make gradle mvn esbuild rollup');
const packageScripts = names('npm pnpm yarn bun');
const lints = names('eslint prettier ruff black biome rubocop phpcs stylelint oxlint');
const tests = names('vitest jest pytest phpunit mocha ava rspec');
const compilerFamily = names('cargo go deno bun');
const installers = new Map([
  ['pip', names('install')], ['pip3', names('install')], ['brew', names('install')],
  ['composer', names('install require')], ['poetry', names('add install')],
  ['cargo', names('add')], ['go', names('get')], ['uv', names('add sync pip')],
]);
const scripts = new Map([
  ['node', 'Node'], ['python', 'Python'], ['python3', 'Python'], ['ruby', 'Ruby'],
  ['php', 'PHP'], ['deno', 'Deno'], ['bun', 'Bun'], ['tsx', 'TypeScript'], ['ts-node', 'TypeScript'], ['perl', 'Perl'],
  ['java', 'java'], ['go', 'go'],
]);

function projectCue(program: string, args: readonly string[]): Cue | undefined {
  const first = args[0];
  const pkg = packageScripts.has(program);
  const script = pkg ? (first === 'run' ? args[1] : first) : '';
  if (tests.has(program) || (compilerFamily.has(program) && first === 'test') ||
      (program === 'playwright' && first === 'test') || (program === 'node' && args.includes('--test')) ||
      script === 'test' || (first === '-m' && (args[1] === 'pytest' || args[1] === 'unittest'))) {
    return ['test', '🧪', tr("Running tests")];
  }
  if ((pkg && ['i', 'install', 'add', 'ci'].includes(first)) ||
      (installers.get(program)?.has(first) && !(program === 'uv' && first === 'pip' && args[1] !== 'install'))) {
    return ['run', '📦', tr("Installing dependencies")];
  }
  if ((program === 'tsc' && args.includes('--noEmit')) || ['typecheck', 'type-check', 'check-types'].includes(script)) {
    return ['run', '🔍', tr("Checking types (TypeScript)")];
  }
  if (script === 'build' || (buildTools.has(program) && (program !== 'vite' || first === 'build')) ||
      (['go', 'cargo'].includes(program) && first === 'build')) {
    return ['run', '🏗️', tr("Building the project")];
  }
  if (['dev', 'start', 'serve', 'preview'].includes(script) || program === 'vite' || program === 'nodemon' ||
      (['next', 'nuxt', 'astro'].includes(program) && first === 'dev') ||
      (program === 'expo' && first === 'start') || (program === 'tsx' && first === 'watch')) {
    return ['run', '▶️', script === 'preview' || first === 'preview' ? tr("Starting the build preview") : tr("Starting the dev server")];
  }
  if (lints.has(program) || script === 'lint' || script === 'format') return ['run', '🧹', tr("Running the linter")];
  if (pkg && first === 'run' && script) return ['run', '▶️', tr("Running script {0}", [script])];
}

const readers = names('cat head tail less more bat nl sed gsed awk gawk jq wc strings xxd od hexdump column sort uniq cut');
const filters = names('awk gawk sed gsed jq');
const needsFile = names('sort uniq cut column');
const readerFlags = new Map([
  ['head', arity('-n -c --lines --bytes')], ['tail', arity('-n -c -s --lines --bytes')],
  ['sed', arity('-e -f -l')], ['gsed', arity('-e -f -l')], ['awk', arity('-F -v -f')], ['gawk', arity('-F -v -f')],
  ['jq', new Map([...arity('-f --indent --tab'), ['--arg', 2], ['--argjson', 2], ['--rawfile', 2], ['--slurpfile', 2]])],
  ['sort', arity('-k -t -o -S -T')], ['cut', arity('-d -f -c -b')], ['column', arity('-s -c -o')],
  ['bat', arity('-l --language -r --line-range -H --highlight-line --style')], ['less', arity('-p -x -y -z')],
]);

const file = (text: string): boolean => Boolean(text) && !text.includes('$') && !/^(?:\d+|-)$/.test(text);
function readCaption(program: string, args: readonly string[]): Cue | undefined {
  const values = operands(args, readerFlags.get(program));
  const inputs = filters.has(program) && !(args.includes('-e') || args.includes('-f')) ? values.slice(1) : values;
  const paths = inputs.filter(file).map(path => basename(path) || path);
  // Maintain the existing compact two-name caption used by the office.
  const label = paths.length === 2 ? paths.join(' e ') :
    paths.length > 2 ? tr("{0} and {1} more", [paths[0], paths.length - 1]) : paths[0];
  if (program === 'wc') return ['read', '🔢', paths.length > 2 ? tr("Counting lines in {0} files", [paths.length])
    : label ? tr("Counting lines in {0}", [label]) : tr("Counting lines")];
  if (program === 'tail' && (args.includes('-F') || args.includes('-f'))) {
    return ['read', '📜', label ? tr("Following {0}", [label]) : tr("Following a log")];
  }
  if (program === 'jq' && !label) return ['read', '🔎', tr("Filtering JSON")];
  return !label && needsFile.has(program) ? undefined : ['read', '📖', label ? tr("Reading {0}", [label]) : tr("Reading a file")];
}

const searchPrograms = names('rg grep egrep fgrep ag ack git-grep');
const searchOptions = arity('-e -f -A -B -C -m -d -D --regexp --file --max-count --context --include --exclude --exclude-dir -g -t -T --glob --type --type-not -j --threads -M --max-columns');
const cloud = names('kubectl helm terraform aws gcloud az flyctl fly vercel wrangler netlify railway');
const sourceOutputs = names('tee cat echo printf');
const inlineScript = names('-e -c -p -r --eval --print --import --require --loader');

const controlWords = names('for while until if select');
const endWords = /^(?:done|fi|else|esac)\b/;
const startBody = /^(?:do|then)\b\s*/;
const shell = names('sh bash zsh fish');

function forCommand(command: Command, depth: number): Cue | undefined {
  const { args, path } = command;
  const program = basename(path);
  if (program === 'git') return gitCaption(args);
  if (program === 'gh') return ['git', '🐙', tr("GitHub CLI: gh {0}", [args.slice(0, 2).join(' ')]).trim()];
  const build = projectCue(program, args);
  if (build) return build;
  if (program === 'docker' || program === 'docker-compose') {
    return ['run', '🐳', tr("Docker: {0}", [args.filter(arg => arg[0] !== '-').slice(0, 2).join(' ')]).trim()];
  }
  if (cloud.has(program)) return ['run', '☁️', tr("Working in the cloud ({0})", [program])];
  if (['curl', 'wget', 'http', 'https', 'xh'].includes(program)) return httpCaption(args);
  if (searchPrograms.has(program)) {
    const explicit = args.findIndex(arg => arg === '-e' || arg === '--regexp');
    const pattern = explicit < 0 ? operands(args, searchOptions)[0] : args[explicit + 1];
    const display = pattern?.replace(/\\\|/g, ' | ').replace(/\\([.()[\]{}+?*^$])/g, '$1');
    return ['search', '🔎', display ? tr("Searching for “{0}”", [safeLabel(display, 24)]) : tr("Searching the code")];
  }
  if (sourceOutputs.has(program)) {
    const output = program === 'tee' ? operands(args)[0] : redirectOutput(args);
    if (output && file(output) && output !== '/dev/null') return ['write', '📝', tr("Writing {0}", [basename(output)])];
    if (program === 'tee') return ['write', '📝', tr("Writing a file")];
    if (program !== 'cat') return ['run', '💬', tr("Printing text to the terminal")];
  }
  if (['sed', 'gsed', 'perl'].includes(program) && args.some(arg => /^-(?:i|pi)|^--in-place/.test(arg))) {
    const output = operands(args, arity('-e -f')).at(-1);
    return ['edit', '✏️', output && file(output) && /[./]/.test(output) ? tr("Editing {0}", [basename(output)]) : tr("Editing via the terminal")];
  }
  if (readers.has(program)) return readCaption(program, args);
  if (program === 'lsof') {
    const port = args.map(arg => /^(?:-i)?(?:tcp)?:(\d{2,5})$/i.exec(arg)?.[1]).find(Boolean);
    return ['run', '🔌', port ? tr("Checking who's using port {0}", [port]) : tr("Checking processes and ports")];
  }
  const fixed = staticCues.get(program);
  if (fixed) return fixed();
  if (shell.has(program)) {
    const option = args.findIndex(arg => /^-[a-z]*c$/.test(arg));
    if (option >= 0 && args[option + 1] && depth > 0) return summarize(args[option + 1], depth - 1).cue;
    const entry = operands(args).find(file);
    return ['run', '▶️', entry ? tr("Running {0}", [basename(entry)]) : tr("Running a shell script")];
  }
  const runtime = scripts.get(program);
  if (runtime && (program !== 'go' || args[0] === 'run')) {
    const values = Array.from(cleanArgs(program === 'go' ? args.slice(1) : args));
    if (values[0] === '-m' && values[1]) return ['run', '▶️', tr("Running module {0}", [values[1]])];
    if (values[0] !== '-m' && values[0] !== '-c') {
      const entry = values.find((arg, index) =>
        !arg.startsWith('-') && !inlineScript.has(values[index - 1]) && /[./]/.test(arg) && !/^\d+(?:\.\d+)*$/.test(arg));
      if (entry) return ['run', '▶️', tr("Running {0}", [basename(entry)])];
    }
    return ['run', '▶️', tr("Running a {0} script", [runtime])];
  }
  if (/^(?:\/|\.\/|\.\.\/|~\/)/.test(path) || /\.(?:sh|bash|zsh|py|rb|mjs|js|ts)$/.test(path)) {
    return ['run', '▶️', tr("Running {0}", [program])];
  }
}

function commandLines(text: string): string[] {
  return text.replaceAll(/\\\r?\n/g, ' ').split(/\r?\n/).map(line => line.trim())
    .filter(line => line !== '' && line[0] !== '#');
}

function summarize(text: string, depth: number): { cue?: Cue; program?: string } {
  const lines = commandLines(text);
  let fallback: Command | undefined;
  for (const [index, line] of lines.entries()) {
    const parts = splitShell(line);
    fallback = undefined;
    for (const [position, part] of parts.entries()) {
      if (depth && part.startsWith('(') && part.endsWith(')')) {
        const match = summarize(part.slice(1, -1), depth - 1);
        if (match.cue || match.program) return match;
        continue;
      }
      const command = unwrap(part.replace(startBody, ''));
      if (!command) continue;
      fallback ??= command;
      if (preparatory(command)) continue;
      if (depth && controlWords.has(command.path)) {
        const tail = parts.slice(position + 1);
        const firstBody = tail.findIndex(fragment => startBody.test(fragment));
        const body = firstBody < 0 ? [] : tail.slice(firstBody);
        const nested = body.concat(lines.slice(index + 1)).filter(fragment => !endWords.test(fragment)).join('\n');
        const result = nested ? summarize(nested, depth - 1) : {};
        return result.cue ? result : { cue: ['run', '🔁', tr("Repeating a command in batch")] };
      }
      return { program: command.path, cue: forCommand(command, depth) };
    }
  }
  return fallback ? { program: fallback.path, cue: forCommand(fallback, depth) } : {};
}

export function describeCommand(command: string, suppliedDescription?: string): ActivityDescription {
  const detail = command.trim();
  const result = summarize(detail.slice(0, 8000), 3);
  if (result.cue) return caption(...result.cue, detail);
  const note = suppliedDescription?.trim();
  if (note && looksPortuguese(note)) return caption('run', '💻', note, detail);
  const program = basename(result.program ?? '');
  const text = /^[a-z][\w.+-]{0,23}$/i.test(program) ? tr("Executing {0}", [program]) : tr("Running a command in the terminal");
  return caption('run', '💻', text, note ? note + ' — ' + detail : detail);
}
