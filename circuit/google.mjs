import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';

const authorizationEndpoint = 'https://accounts.google.com/o/oauth2/v2/auth';
const tokenEndpoint = 'https://oauth2.googleapis.com/token';
const issuers = ['https://accounts.google.com', 'accounts.google.com'];
const ttl = 5 * 60_000;
const secret = /^[A-Za-z0-9_-]{43}$/;
const random = () => randomBytes(32).toString('base64url');
const sha256 = input => createHash('sha256').update(input).digest();

export async function verifyGoogleToken(idToken, keys, clientId) {
  if (typeof idToken !== 'string' || idToken.length > 16_384) return null;
  const { payload } = await jwtVerify(idToken, keys, {
    algorithms: ['RS256'], issuer: issuers, audience: clientId, requiredClaims: ['iss', 'aud', 'sub', 'iat', 'exp'],
    maxTokenAge: '5 min', clockTolerance: '30 s',
  });
  if ((payload.azp && payload.azp !== clientId) || (Array.isArray(payload.aud) && payload.aud.length !== 1)) return null;
  return payload;
}

export function googleRedirects(origins = '') {
  const allowed = new Set();
  for (const raw of origins.split(',').map(value => value.trim()).filter(Boolean)) {
    const url = new URL(raw);
    const loopback = /^http:\/\/(?:127\.0\.0\.1|localhost):[0-9]+$/.test(raw) && url.port;
    if (url.origin !== raw || (!loopback && url.protocol !== 'https:')) {
      throw new Error('Invalid Circuit Google origin');
    }
    allowed.add(url.origin + '/circuit/google/');
  }
  return allowed;
}

export function circuitGoogle({ clientId, clientSecret, origins, now = Date.now, exchange }) {
  if (!clientId && !clientSecret && !origins) return undefined;
  const redirects = googleRedirects(origins);
  if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(clientId ?? '') || !clientSecret || !redirects.size) {
    throw new Error('Configure the Circuit Google OAuth client and allowed origins');
  }
  const keys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'), { timeoutDuration: 3500 });
  const verify = exchange ?? (async ({ code, redirect, verifier }) => {
    const response = await fetch(tokenEndpoint, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(4500),
      body: new URLSearchParams({
        code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirect,
        grant_type: 'authorization_code', code_verifier: verifier,
      }),
    });
    if (!response.ok) { await response.body?.cancel(); return null; }
    const { id_token: idToken } = await response.json();
    return verifyGoogleToken(idToken, keys, clientId);
  });
  const flows = new Map();
  function prune() {
    const at = now();
    for (const [state, flow] of flows) if (at >= flow.until) flows.delete(state);
    return at;
  }
  return {
    allows: redirect => redirects.has(redirect),
    start(redirect, flowProof, scope = '') {
      if (!redirects.has(redirect) || typeof flowProof !== 'string' || !secret.test(flowProof)) return null;
      const at = prune();
      if (flows.size >= 128) return null;
      const state = random(), verifier = random(), nonce = random();
      flows.set(state, { redirect, scope, proof: Buffer.from(flowProof, 'base64url'), verifier, nonce, until: at + ttl });
      const url = new URL(authorizationEndpoint);
      url.search = new URLSearchParams({
        client_id: clientId, redirect_uri: redirect, response_type: 'code', scope: 'openid email', state, nonce,
        code_challenge_method: 'S256', code_challenge: sha256(verifier).toString('base64url'),
        prompt: 'select_account',
      });
      return url.href;
    },
    async finish(redirect, state, code, flowSecret, scope = '') {
      prune();
      const flow = typeof state === 'string' && flows.get(state);
      if (!flow || redirect !== flow.redirect || scope !== flow.scope || typeof flowSecret !== 'string' || !secret.test(flowSecret) ||
          !timingSafeEqual(flow.proof, sha256(flowSecret)) || typeof code !== 'string' || !/^[\x21-\x7e]{1,2048}$/.test(code)) return null;
      flows.delete(state);
      const claims = await verify({ code, redirect, verifier: flow.verifier });
      if (claims?.nonce !== flow.nonce || claims.email_verified !== true || typeof claims.email !== 'string' ||
          typeof claims.sub !== 'string' || !/^[\x21-\x7e]{1,255}$/.test(claims.sub)) return null;
      return {
        email: claims.email, sub: claims.sub,
        authoritative: claims.email.toLowerCase().endsWith('@gmail.com') || (typeof claims.hd === 'string' && claims.hd.length > 0),
      };
    },
  };
}
