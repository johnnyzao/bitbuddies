const office = process.env.BITBUDDIES_OWNER_WEB_HOST;
const entry = process.env.BITBUDDIES_OWNER_WORKER_HOST;
const service = process.env.BITBUDDIES_OWNER_VPC_SERVICE_ID;
if (!office || !/^[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(office) ||
    !entry || !(entry === office || (entry.endsWith('--' + office) && /^p[0-9]{1,5}--/.test(entry) &&
      /^p[0-9]{1,5}$/.test(entry.slice(0, -office.length - 2)))) ||
    !service || !/^[a-f0-9-]{36}$/.test(service)) throw new Error('Set the exact owner hostname, entry hostname and VPC service ID');

export default {
  worker: {
    name: entry.split('.')[0],
    entrypoint: './worker.mjs',
    compatibilityDate: '2026-12-11',
    workersDev: true,
    previewUrls: false,
    observability: { enabled: false },
    env: {
      ENTRY: { type: 'text', value: 'https://' + entry },
      OFFICE: { type: 'text', value: 'https://' + office },
      PRIVATE_ORIGIN: { type: 'vpc-service', id: service },
    },
  },
};
