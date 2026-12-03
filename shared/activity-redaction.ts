import { tr } from './i18n';

// Keeping masking separate from display budgets lets callers shorten text only after removing credentials.
const pem = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g;
const headers = /\b((?:proxy-)?authorization|(?:set-)?cookie|(?:x-)?api-key|(?:x-auth|private)-token)(\s*:\s*)[^'"\n]+/gi;
const fields = /\b([\w.-]*(?:token|secret|passw(?:or)?d|pwd|api[_-]?key|access[_-]?key|private[_-]?key|_key|credentials?))(["']?\s*[=:]\s*)(?:(["'])(.*?)\3|([^ \t\r\n"'&;|,}]+))/gi;
const switches = /(^|\s)(--?(?:access-token|auth-token|token|password|passwd|pass|secret|api-key|apikey))(=|\s+)(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s'"]+)/gi;
const basicAuth = /((?:^|\s)(?:-u|--user)\s+["']?[^:'"\s]+:)[^'"\s]+/g;

function hideHeaderValue(text: string): string {
  return text.replace(headers, '$1$2***');
}

function hideNamedFields(text: string): string {
  return text.replace(fields, (_, name: string, separator: string, quote?: string) =>
    name + separator + (quote ?? '') + '***' + (quote ?? ''));
}

function hideUrlCredentials(text: string): string {
  return text.replace(/\b[a-z][a-z\d+.-]*:\/\/[^\s"'<>]+/gi, url => {
    const protocolEnd = url.indexOf('://') + 3;
    const prefix = url.slice(0, protocolEnd);
    const rest = url.slice(protocolEnd);
    const service = /^(hooks\.slack\.com\/services\/)(T[A-Z0-9]+\/B[A-Z0-9]+\/[a-z0-9]+)/i.exec(rest)
      ?? /^((?:discordapp|discord)\.com\/api\/webhooks\/)(\d+\/[\w-]+)/i.exec(rest)
      ?? /^(api\.telegram\.org\/bot)(\d+:[\w-]+)/i.exec(rest);
    if (service) return prefix + service[1] + '***' + rest.slice(service[0].length);
    return prefix + rest.replace(/^([^:@/]+:)([^@/]+)@/, '$1***@');
  });
}

const tokenFamilies: ReadonlyArray<readonly [RegExp, string]> = [
  [/^sk-[\w-]{8,}/, 'sk-***'],
  [/^gh[pousr]_[a-z\d]{16,}/i, 'gh*_***'],
  [/^github_pat_\w{16,}/, 'github_pat_***'],
  [/^glpat-[\w-]{16,}/, 'glpat-***'],
  [/^xox[abposr]-[a-z\d-]{8,}/i, 'xox*-***'],
  [/^(?:AKIA|ASIA)[A-Z\d]{16}\b/, 'AKIA***'],
  [/^AIza[\w-]{30,}/, 'AIza***'],
  [/^(?:sk|pk|rk)_(?:live|test)_[a-zA-Z\d]{10,}/, 'sk_***'],
  [/^npm_[a-zA-Z\d]{30,}/, 'npm_***'],
  [/^hf_[a-zA-Z\d]{30,}/, 'hf_***'],
];

function hideTokenFamilies(text: string): string {
  const tokens = text.replace(/\b[\w-]{11,}/g, word => {
    let start = 0;
    while (start < word.length - 10) {
      const suffix = word.slice(start);
      for (const [family, replacement] of tokenFamilies) {
        const token = family.exec(suffix)?.[0];
        if (token) return word.slice(0, start) + replacement + suffix.slice(token.length);
      }
      const split = word.indexOf('-', start);
      if (split === -1) break;
      start = split + 1;
    }
    return word;
  });
  return tokens.replace(/\beyJ[\w-]{8,}(?:\.[\w-]{8,}){2}/g, 'eyJ***');
}

export function maskSecrets(value: string): string {
  const noKeys = value.replace(pem, () => tr("[private key]"));
  const noUrls = hideUrlCredentials(hideHeaderValue(noKeys));
  const noAuth = noUrls.replace(/\b(Bearer|Basic)\s+[a-zA-Z\d._~+/=-]{6,}/g, '$1 ***').replace(basicAuth, '$1***');
  const noFlags = noAuth.replace(switches, (original, leading: string, name: string, separator: string) => {
    const start = (leading + name + separator).length;
    const quote = /^["']/.test(original[start]) ? original[start] : '';
    return leading + name + separator + quote + '***' + quote;
  });
  return hideTokenFamilies(hideNamedFields(noFlags));
}
