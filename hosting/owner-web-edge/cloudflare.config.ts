const office = process.env.BITBUDDIES_OWNER_WEB_HOST;
const entry = process.env.BITBUDDIES_OWNER_WORKER_HOST;
const service = process.env.BITBUDDIES_OWNER_VPC_SERVICE_ID;
const database = process.env.BITBUDDIES_OWNER_AUTH_DB;
if (!office || !/^[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(office) ||
    !entry || !(entry === office || (entry.endsWith('--' + office) && /^p[0-9]{1,5}--/.test(entry) &&
      /^p[0-9]{1,5}$/.test(entry.slice(0, -office.length - 2)))) ||
    (database ? service || entry !== office : !service) ||
    !/^[a-f0-9-]{36}$/.test(database || service || '')) throw new Error('Set the exact entry hostname and either a VPC service or the auth database');

export default {
  worker: {
    name: entry.split('.')[0],
    entrypoint: database ? './authority.mjs' : './worker.mjs',
    compatibilityDate: '2026-12-11',
    workersDev: true,
    previewUrls: false,
    // Keep Google callback URLs and private office requests out of invocation logs and traces.
    observability: { enabled: false },
    env: database ? {
      ORIGIN: { type: 'text', value: 'https://' + entry },
      DB: { type: 'd1', id: database },
    } : {
      ENTRY: { type: 'text', value: 'https://' + entry },
      OFFICE: { type: 'text', value: 'https://' + office },
      PRIVATE_ORIGIN: { type: 'vpc-service', id: service },
    },
  },
};
