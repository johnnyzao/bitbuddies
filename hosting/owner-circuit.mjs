import { resolve } from 'node:path';
import { createCircuitServer } from '../circuit/service.mjs';
import { circuitGoogle } from '../circuit/google.mjs';
import { circuitMail } from '../circuit/mail.mjs';

const env = process.env;
const host = env.BITBUDDIES_OWNER_CIRCUIT_BIND ?? '127.0.0.1';
const port = Number(env.BITBUDDIES_CIRCUIT_PORT ?? 23546);
const accountPath = env.BITBUDDIES_CIRCUIT_ACCOUNTS;
const ledgerPath = env.BITBUDDIES_CIRCUIT_LEDGER;
const google = circuitGoogle({
  clientId: env.BITBUDDIES_CIRCUIT_GOOGLE_CLIENT_ID,
  clientSecret: env.BITBUDDIES_CIRCUIT_GOOGLE_CLIENT_SECRET,
  origins: env.BITBUDDIES_CIRCUIT_GOOGLE_ORIGINS,
});
const mailKey = env.BITBUDDIES_CIRCUIT_RESEND_KEY;
const mailFrom = env.BITBUDDIES_CIRCUIT_MAIL_FROM;
const sendCode = mailKey || mailFrom ? circuitMail({ key: mailKey, from: mailFrom, host }) : undefined;

if (!['127.0.0.1', '172.30.235.4'].includes(host) || !Number.isInteger(port) || port < 1 || port > 65535 || !accountPath || !ledgerPath
    || resolve(accountPath) === resolve(ledgerPath) || !google) {
  throw new Error('Set a pilot port, separate account and ledger paths, and Google OAuth settings');
}

// Owner authority listens on native loopback or the dedicated Docker network.
createCircuitServer({ accountPath, ledgerPath, google, sendCode }).listen(port, host, () => {
  process.stdout.write(`Owner Circuit ready on ${host}:${port}\n`);
});
