const origin = process.env.BITBUDDIES_WORLD_PUBLIC_ORIGIN;
const service = process.env.BITBUDDIES_WORLD_VPC_SERVICE_ID;
if (!origin || new URL(origin).origin !== origin || !origin.startsWith('https://') ||
    !service || !/^[a-f0-9-]{36}$/.test(service)) {
  throw new Error('Set the Circuit HTTPS origin and VPC service ID before deployment');
}

export default {
  worker: {
    name: new URL(origin).hostname.split('.')[0],
    entrypoint: '../circuit-world-gateway.mjs',
    compatibilityDate: '2026-12-11',
    workersDev: true,
    previewUrls: false,
    observability: { enabled: true, logs: { enabled: true, invocationLogs: false }, traces: { enabled: false } },
    env: {
      CIRCUIT_ORIGIN: { type: 'text', value: origin },
      CIRCUIT_HTTP: { type: 'vpc-service', id: service },
    },
  },
};
