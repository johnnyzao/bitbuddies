import { mkdirSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { codeLifetime, normalizeEmail } from './accounts.mjs';

export function circuitMail({ directory, key, from, host, fetcher = fetch }) {
  if (directory && !key && !from && host.startsWith('127.')) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    return ({ email, code, id, until }) => {
      if (!email.endsWith('.test')) throw new Error('Circuit test mail requires a .test address');
      for (const entry of readdirSync(directory, { withFileTypes: true })) {
        if (!entry.isFile() || !/^[A-Za-z0-9_-]{43}\.json$/.test(entry.name)) continue;
        const path = join(directory, entry.name);
        if (Date.now() - statSync(path).mtimeMs >= codeLifetime) unlinkSync(path);
      }
      writeFileSync(join(directory, id + '.json'), JSON.stringify({ email, code, until }), { flag: 'wx', mode: 0o600 });
    };
  }
  if (!directory && key && from && normalizeEmail(from)) {
    return async ({ email, code }) => {
      const response = await fetcher('https://api.resend.com/emails', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(4_000),
        headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: 'BitBuddies Circuit <' + from + '>', to: [email],
          subject: 'BitBuddies Circuit · Código de entrada / Sign-in code',
          text: 'O teu código de entrada é ' + code + '. Expira em 10 minutos. Se não o pediste, ignora este e-mail.\n\n' +
            'Your sign-in code is ' + code + '. It expires in 10 minutes. If you did not request it, ignore this email.',
        }),
      });
      await response.body?.cancel();
      if (!response.ok) throw new Error('Circuit mail delivery failed');
    };
  }
  throw new Error('Configure one Circuit mail delivery mode');
}
