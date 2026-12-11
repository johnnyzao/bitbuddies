/* Generates an upload directory. The reviewed endpoints and public policies are supplied by the operator. */
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const root = resolve('.runtime');
const out = resolve(process.argv[2] || '.runtime/dot-plugin-submission');
if (dirname(out) !== root) throw new Error('Use a new child directory under .runtime');
const env = process.env;
const url = key => {
  const result = new URL(env[key]);
  if (result.protocol !== 'https:' || result.username || result.password || result.hash || result.search) throw new Error(`Use a draft-free HTTPS URL for ${key}`);
  return result.href;
};
const resource = url('BITBUDDIES_DOT_RESOURCE');
if (new URL(resource).pathname !== '/mcp') throw new Error('MCP URL must end in /mcp');
const authorizationUrl = url('BITBUDDIES_DOT_OAUTH_AUTHORIZE');
const tokenUrl = url('BITBUDDIES_DOT_OAUTH_TOKEN');
const mode = env.BITBUDDIES_DOT_OAUTH_MODE || 'cimd';
if (!['cimd', 'dcr', 'provided'].includes(mode)) throw new Error('Unknown OAuth client mode');
const client = { mode };
if (mode === 'provided') {
  if (!env.BITBUDDIES_DOT_OAUTH_CLIENT_ID) throw new Error('Supply the public OAuth client ID');
  client.clientId = env.BITBUDDIES_DOT_OAUTH_CLIENT_ID;
  client.tokenEndpointAuthMethod = 'none';
}
const auth = { type: 'oauth', authorizationUrl, tokenUrl, client, resource, baseScopes: ['bitbuddies:dot'] };
if (mode === 'dcr') auth.registrationUrl = url('BITBUDDIES_DOT_OAUTH_REGISTER');
const websiteURL = url('BITBUDDIES_DOT_WEBSITE'), supportURL = url('BITBUDDIES_DOT_SUPPORT');
const privacyPolicyURL = url('BITBUDDIES_DOT_PRIVACY'), termsOfServiceURL = url('BITBUDDIES_DOT_TERMS');
const developerName = env.BITBUDDIES_DOT_PUBLISHER;
if (!developerName?.trim() || developerName.length > 80) throw new Error('Supply the verified publisher name');
const manifest = {
  $schema: 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json', name: 'bitbuddies', version: '0.1.0',
  description: 'Connect your BitBuddies office and send tasks to local Codex in your shared projects.',
  homepage: websiteURL, repository: 'https://github.com/johnnyzao/bitbuddies',
  extensions: { 'com.openai': {
    onboardingSkill: './skills/link-office/SKILL.md', interface: { displayName: 'BitBuddies', developerName, category: 'Developer Tools',
      shortDescription: 'Connect your BitBuddies office', longDescription: 'Pair this plugin with your BitBuddies office, list projects you share, start a new local Codex session and follow its result.',
      capabilities: ['Read', 'Write'], websiteURL, supportURL, privacyPolicyURL, termsOfServiceURL,
      logo: './assets/icon.png', composerIcon: './assets/icon.png' },
  } },
};
const mcp = { $schema: 'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json', mcpServers: {
  bitbuddies: { type: 'streamable-http', url: resource, extensions: { 'com.openai': { auth } } },
} };
await mkdir(root, { recursive: true });
await mkdir(out, { mode: 0o700 });
await mkdir(resolve(out, 'assets'));
await mkdir(resolve(out, 'skills/link-office'), { recursive: true });
await copyFile('hosting/dot-plugin/skills/link-office/SKILL.md', resolve(out, 'skills/link-office/SKILL.md'));
await copyFile('bitbuddies-frontend/public/assets/brand/icon-192.png', resolve(out, 'assets/icon.png'));
for (const [file, value] of [['plugin.json', manifest], ['mcp.json', mcp]]) {
  await writeFile(resolve(out, file), `${JSON.stringify(value, null, 2)}\n`, { flag: 'wx' });
}
console.log(`Plugin upload directory: ${out}`);
