import { tr } from '../i18n';

export interface DemoProject {
  name: string;
  files: string[];
  prompts: string[];
  tasks: string[];
  queries: string[];
  commands: string[];
  greps: string[];
  root: string;
}

const workspaces = [
  { name: 'loja-virtual', files: ['src/catalogue/StockCard.tsx', 'src/catalogue/reservations.ts', 'tests/reserve-stock.test.ts'],
    topics: ['warehouse availability', 'basket reservations'], flags: ['reserveStock', 'stockCount'], checks: ['npm run check:catalogue', 'npx vitest run tests/reserve-stock.test.ts'] },
  { name: 'api-pagamentos', files: ['service/receipts.ts', 'service/ledger/events.ts', 'tests/receipt-replay.test.ts'],
    topics: ['ledger audit trail', 'receipt rendering'], flags: ['receiptId', 'ledgerEntry'], checks: ['npm run check:ledger', 'npx vitest run tests/receipt-replay.test.ts'] },
  { name: 'app-mobile', files: ['app/inbox/ArchiveView.tsx', 'app/inbox/offline.ts', 'spec/inbox-archive.spec.ts'],
    topics: ['offline inbox', 'message archive'], flags: ['openArchive', 'syncQueue'], checks: ['npm run check:mobile', 'npx vitest run spec/inbox-archive.spec.ts'] },
  { name: 'data-pipeline', files: ['jobs/normalize_columns.py', 'jobs/csv_checks.py', 'tests/test_csv_checks.py'],
    topics: ['survey columns', 'empty rows'], flags: ['normalize_columns', 'row_schema'], checks: ['python -m pytest tests/test_csv_checks.py', 'python -m compileall jobs'] },
  { name: 'site-institucional', files: ['src/content/accessibility.mdx', 'src/components/SkipLink.astro', 'tests/skip-link.spec.ts'],
    topics: ['keyboard navigation', 'community handbook'], flags: ['SkipLink', 'sectionId'], checks: ['npm run check:site', 'npx playwright test tests/skip-link.spec.ts'] },
  { name: 'chatbot-suporte', files: ['support/routing/Triage.ts', 'support/routing/handoff.ts', 'tests/routing-policy.test.ts'],
    topics: ['triage queue', 'handoff notes'], flags: ['routeTicket', 'triageRules'], checks: ['npm run check:routing', 'npx vitest run tests/routing-policy.test.ts'] },
] as const;

export const DEMO_PROJECT_NAMES: readonly string[] = workspaces.map(room => room.name);
export const DEMO_ROOT = '/workspace/bitbuddies-demo';

export const PROJECTS: DemoProject[] = workspaces.map(({ name, files, topics, flags, checks }) => ({
  name,
  root: DEMO_ROOT + '/' + name,
  files: Array.from(files),
  tasks: [
    tr("Mark the entry point on the project board") + ' · ' + files[0],
    tr("Read the route before the first change") + ' · ' + files[1],
    tr("Pick one edge case the tests don't cover") + ' · ' + files[2],
    tr("Check the change in a clean run"),
  ],
  prompts: [
    tr("Read the route before the first change") + ' · ' + topics[0],
    tr("Sketch the smallest step we can ship") + ' · ' + topics[1],
    tr("Pick one edge case the tests don't cover") + ' · ' + files[2],
  ],
  queries: Array.from(topics),
  commands: ['git diff --stat', 'git log -3 --oneline', ...checks],
  greps: Array.from(flags),
}));

export const backgroundJobs = () => [
  { description: tr("Run the workspace checks together"), command: 'npx vitest run --pool=forks' },
  { description: tr("Production build"), command: 'npm run build:production' },
  { description: tr("Verify the endpoints against their contracts"), command: 'python -m pytest tests/contract' },
  { description: tr("Write the verification summary to JSON"), command: 'python -m reports.verify --format json' },
  { description: tr("End-to-end tests"), command: 'npx playwright test --project=desktop' },
  { description: tr("Performance audit"), command: 'npm run bench:workspace' },
];

export const foregroundJobs = () => [
  { description: tr("Set up the locked workspace"), command: 'npm ci --prefer-offline' },
  { description: tr("Check the contracts for this module"), command: 'npm run test:contracts' },
  { description: tr("Build the TypeScript workspace"), command: 'npx tsc --build' },
  { description: tr("Fetch the workspace database container"), command: 'docker compose pull db' },
];
