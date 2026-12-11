import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync, unlinkSync } from 'node:fs';

const minute = 60_000;
export const codeLifetime = 10 * minute;
export const sessionLifetime = 30 * 24 * 60 * minute;
const secret = /^[A-Za-z0-9_-]{43}$/;
const namePattern = /^[a-zA-Z0-9][a-zA-Z0-9_-]{2,19}$/;
const googleId = /^[\x21-\x7e]{1,255}$/;
const hexColor = /^#[0-9a-fA-F]{6}$/;
const looks = new Set(['f', 'm']);
const hairStyles = new Set(['short', 'buzz', 'spiky', 'side_part', 'curly', 'afro', 'bob', 'long', 'ponytail', 'bun', 'pigtails', 'mohawk', 'bald', 'wavy']);
const topStyles = new Set(['tshirt', 'hoodie', 'shirt_tie', 'sweater', 'jacket', 'blouse', 'polo']);
const bottomStyles = new Set(['pants', 'shorts', 'skirt']);
const accessories = new Set(['none', 'glasses', 'sunglasses', 'headphones', 'cap', 'beanie', 'earrings', 'bow']);
const facialHairs = new Set(['none', 'stubble', 'beard', 'mustache', 'goatee']);
const appearanceEnums = {
  look: looks,
  hairStyle: hairStyles,
  topStyle: topStyles,
  bottomStyle: bottomStyles,
  accessory: accessories,
  facialHair: facialHairs,
};
const appearanceColors = ['skin', 'hair', 'eyes', 'top', 'topAccent', 'bottom', 'shoes', 'accessoryColor'];
const appearanceKeys = ['look', 'skin', 'hair', 'hairStyle', 'eyes', 'top', 'topAccent', 'topStyle', 'bottom', 'bottomStyle', 'shoes', 'accessory', 'accessoryColor', 'facialHair'];
const appearanceKeySet = new Set(appearanceKeys);
const plainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export function validateAppearance(raw) {
  if (!plainObject(raw)) return null;
  const keys = Object.keys(raw);
  if (keys.length !== appearanceKeys.length || keys.some(key => !appearanceKeySet.has(key))) return null;
  const out = {};
  for (const key of appearanceKeys) {
    const value = raw[key];
    if (typeof value !== 'string') return null;
    const allowed = appearanceEnums[key];
    if (allowed) {
      if (!allowed.has(value)) return null;
      out[key] = value;
    } else if (appearanceColors.includes(key)) {
      if (!hexColor.test(value)) return null;
      out[key] = value.toLowerCase();
    } else {
      return null;
    }
  }
  return out;
}

export function validateWardrobe(raw) {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 8) return null;
  const out = [];
  for (const entry of raw) {
    if (entry === null) {
      out.push(null);
      continue;
    }
    if (!plainObject(entry) || !exact(entry, 'name', 'appearance') || typeof entry.name !== 'string') return null;
    const name = entry.name.trim();
    if (name.length < 1 || name.length > 32 || /\p{Cc}/u.test(name)) return null;
    const appearance = validateAppearance(entry.appearance);
    if (!appearance) return null;
    out.push({ name, appearance });
  }
  return out;
}

function validateBio(raw) {
  if (!plainObject(raw) || !exact(raw, 'hobbies', 'phrases')) return null;
  const bio = {};
  for (const [field, count, length] of [['hobbies', 5, 28], ['phrases', 3, 80]]) {
    if (!Array.isArray(raw[field]) || raw[field].length > count) return null;
    const values = raw[field].map(value => typeof value === 'string' ? value.trim() : '');
    if (values.some(value => !value || value.length > length || /\p{Cc}/u.test(value))) return null;
    bio[field] = [...new Set(values)];
  }
  return bio;
}
const digest = value => createHash('sha256').update(value).digest('hex');
const token = () => randomBytes(32).toString('base64url');
const failure = (status, error) => ({ status, body: { error } });
const success = body => ({ status: 200, body });
const exact = (input, ...keys) => Object.keys(input).length === keys.length && keys.every(key => Object.hasOwn(input, key));
export function normalizeEmail(value) {
  if (typeof value !== 'string' || value.length > 254) return null;
  const email = value.trim().toLowerCase();
  return /^[a-z0-9_+%-]+(?:\.[a-z0-9_+%-]+)*@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(email)
    && email.indexOf('@') <= 64 ? email : null;
}

function readAccounts(path, capacity) {
  let state;
  try { state = JSON.parse(readFileSync(path, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  if (state?.v !== 1 || !Array.isArray(state.accounts) || state.accounts.length > capacity) throw new Error('Invalid Circuit account store');
  const ids = new Set(), emails = new Set(), names = new Set(), googleIds = new Set();
  for (const row of state.accounts) {
    if (!row || typeof row.id !== 'string' || !/^u-[a-f0-9]{20}$/.test(row.id) ||
        typeof row.email !== 'string' || normalizeEmail(row.email) !== row.email ||
        typeof row.name !== 'string' || !namePattern.test(row.name) ||
        (row.session !== null && (!row.session || typeof row.session.hash !== 'string' ||
          !/^[a-f0-9]{64}$/.test(row.session.hash) || !Number.isSafeInteger(row.session.until))) ||
        (row.googleSub !== undefined && (typeof row.googleSub !== 'string' || !googleId.test(row.googleSub) || googleIds.has(row.googleSub))) ||
        (row.appearance !== undefined && !validateAppearance(row.appearance)) ||
        (row.wardrobe !== undefined && !validateWardrobe(row.wardrobe)) ||
        (row.bio !== undefined && !validateBio(row.bio)) ||
        ids.has(row.id) || emails.has(row.email) || names.has(row.name.toLowerCase())) {
      throw new Error('Invalid Circuit account store');
    }
    ids.add(row.id); emails.add(row.email); names.add(row.name.toLowerCase());
    if (row.googleSub) googleIds.add(row.googleSub);
  }
  return state.accounts;
}

export function createAccounts({ path, capacity, sendCode, google, members, now = Date.now }) {
  if (typeof sendCode !== 'function' && !google) throw new Error('Circuit account delivery is not configured');
  let accounts = readAccounts(path, capacity);
  const challenges = new Map(), enrollments = new Map(), mailBudget = new Map();
  let sent = [];
  const codeKey = randomBytes(32);
  const codeDigest = (id, code) => createHmac('sha256', codeKey).update(id + ':' + code).digest();
  const member = email => !members || members(email) === true;
  const profile = ({ id, name, appearance, wardrobe, bio }) => ({
    id,
    name,
    ...(appearance && { appearance }),
    ...(wardrobe && { wardrobe }),
    ...(bio && { bio }),
  });
  function save(next) {
    const temporary = path + '.' + token() + '.tmp';
    try {
      writeFileSync(temporary, JSON.stringify({ v: 1, accounts: next }), { flag: 'wx', mode: 0o600, flush: true });
      renameSync(temporary, path);
    } catch (error) {
      try { unlinkSync(temporary); } catch { /* No partial state to remove. */ }
      throw error;
    }
    accounts = next;
  }
  function authenticate(header) {
    if (typeof header !== 'string' || !header.startsWith('Bearer ') || !secret.test(header.slice(7))) return undefined;
    const hash = digest(header.slice(7));
    return accounts.find(row => row.session?.hash === hash && now() < row.session.until && member(row.email));
  }
  function logIn(account) {
    if (!member(account.email)) return failure(403, 'not_company_member');
    const session = token();
    const result = { ...account, session: { hash: digest(session), until: now() + sessionLifetime } };
    save(accounts.some(row => row.id === account.id)
      ? accounts.map(row => row.id === account.id ? result : row) : [...accounts, result]);
    return { ...success({ state: 'signed_in', profile: profile(result), token: session }), reset: account.id };
  }
  function enroll(email, at, googleSub) {
    const ticket = token();
    enrollments.set(digest(ticket), { email, googleSub, until: at + codeLifetime });
    return success({ state: 'choose_name', ticket });
  }
  function googleAccount(email, googleSub) {
    const existing = accounts.find(row => row.googleSub === googleSub) ?? accounts.find(row => row.email === email);
    if (existing?.googleSub && existing.googleSub !== googleSub) return failure(409, 'google_account_conflict');
    return existing ? logIn({ ...existing, googleSub }) : null;
  }
  function prune(at) {
    for (const store of [challenges, enrollments]) for (const [id, row] of store) if (at >= row.until) store.delete(id);
    for (const [email, times] of mailBudget) {
      const recent = times.filter(time => at - time < 15 * minute);
      if (recent.length) mailBudget.set(email, recent);
      else mailBudget.delete(email);
    }
    sent = sent.filter(time => at - time < minute);
  }
  async function handle(action, input, header) {
    const at = now();
    prune(at);
    const office = action.startsWith('office-');
    const owner = office ? authenticate(header) : null;
    if (office && !owner) return failure(401, 'invalid_credential');
    const scope = owner?.session.hash ?? '';
    if (office) action = action.slice('office-'.length);
    if (office && !['request-code', 'verify-code', 'google-available', 'google-start', 'google-finish'].includes(action)) {
      return failure(404, 'unknown_route');
    }
    switch (action) {
      case 'google-available':
        return exact(input, 'redirect') ? success({ state: 'google_available', enabled: Boolean(google?.allows(input.redirect)) }) :
          failure(400, 'invalid_account_request');
      case 'google-start': {
        if (!google?.allows(input.redirect)) return failure(404, 'google_unavailable');
        const url = exact(input, 'redirect', 'flowProof') && google.start(input.redirect, input.flowProof, scope);
        return url ? success({ state: 'google_started', url }) : failure(400, 'invalid_google_flow');
      }
      case 'google-finish': {
        if (!google?.allows(input.redirect)) return failure(404, 'google_unavailable');
        if (!exact(input, 'redirect', 'state', 'code', 'flowSecret')) return failure(400, 'invalid_google_flow');
        let identity;
        try { identity = await google.finish(input.redirect, input.state, input.code, input.flowSecret, scope); }
        catch { return failure(401, 'invalid_google_flow'); }
        const email = identity && normalizeEmail(identity.email);
        if (!email || typeof identity.sub !== 'string' || !googleId.test(identity.sub)) return failure(401, 'invalid_google_flow');
        if (office) {
          const current = authenticate(header);
          if (!current) return failure(401, 'invalid_credential');
          const linked = current.googleSub === identity.sub;
          const byEmail = !current.googleSub && identity.authoritative && current.email === email
            && !accounts.some(row => row.googleSub === identity.sub);
          return linked || byEmail ? success({ state: 'office_verified' }) : failure(403, 'not_office_owner');
        }
        if (!member(email)) return failure(403, 'not_company_member');
        const known = accounts.find(row => row.googleSub === identity.sub);
        if (known) return logIn(known);
        if (!identity.authoritative) return failure(403, 'google_email_not_authoritative');
        return googleAccount(email, identity.sub) ?? enroll(email, now(), identity.sub);
      }
      case 'request-code': {
        if (typeof sendCode !== 'function') return failure(503, 'mail_unavailable');
        const email = exact(input, 'email') && normalizeEmail(input.email);
        if (!email) return failure(400, 'invalid_email');
        // Do not disclose the linked address or deliver an office code to another account.
        if (office && email !== owner.email) return success({ state: 'code_sent', challenge: token() });
        if (!member(email)) return failure(403, 'not_company_member');
        const recent = mailBudget.get(email) ?? [];
        if (sent.length >= 12 || recent.length >= 4 || at - (recent.at(-1) ?? -Infinity) < 30_000) {
          return failure(429, 'code_rate_limited');
        }
        mailBudget.set(email, [...recent, at]); sent.push(at);
        const id = token(), code = String(randomInt(1_000_000)).padStart(6, '0');
        const row = { email, scope, until: at + codeLifetime, attempts: 5, hash: codeDigest(id, code) };
        try { await sendCode({ email, code, id, until: row.until }); }
        catch { return failure(503, 'mail_unavailable'); }
        challenges.set(id, row);
        return success({ state: 'code_sent', challenge: id });
      }
      case 'verify-code': {
        if (!exact(input, 'challenge', 'code') || typeof input.code !== 'string' || !/^\d{6}$/.test(input.code)) {
          return failure(400, 'invalid_code');
        }
        const row = typeof input.challenge === 'string' && challenges.get(input.challenge);
        if (!row || row.scope !== scope || (office && row.email !== owner.email)) return failure(401, 'invalid_code');
        if (!member(row.email)) return failure(403, 'not_company_member');
        if (!timingSafeEqual(row.hash, codeDigest(input.challenge, input.code))) {
          if (--row.attempts <= 0) challenges.delete(input.challenge);
          return failure(401, 'invalid_code');
        }
        for (const [id, other] of challenges) if (other.email === row.email && other.scope === scope) challenges.delete(id);
        if (office) return success({ state: 'office_verified' });
        const existing = accounts.find(account => account.email === row.email);
        if (existing) return logIn(existing);
        return enroll(row.email, at);
      }
      case 'choose-name': {
        if (!exact(input, 'ticket', 'name') || typeof input.name !== 'string' || !namePattern.test(input.name)) {
          return failure(400, 'invalid_name');
        }
        const key = typeof input.ticket === 'string' && secret.test(input.ticket) && digest(input.ticket);
        const row = key && enrollments.get(key);
        if (!row) return failure(401, 'enrollment_expired');
        if (!member(row.email)) { enrollments.delete(key); return failure(403, 'not_company_member'); }
        if (row.googleSub) {
          const known = googleAccount(row.email, row.googleSub);
          if (known) { enrollments.delete(key); return known; }
        }
        const existing = accounts.find(account => account.email === row.email);
        if (existing) {
          enrollments.delete(key);
          return logIn(existing);
        }
        if (accounts.some(account => account.name.toLowerCase() === input.name.toLowerCase())) return failure(409, 'name_taken');
        if (accounts.length >= capacity) return failure(409, 'circuit_full');
        const id = 'u-' + randomBytes(10).toString('hex');
        const reply = logIn({ id, email: row.email, name: input.name, ...(row.googleSub && { googleSub: row.googleSub }) });
        enrollments.delete(key);
        return reply;
      }
      case 'session':
      case 'logout': {
        if (!exact(input)) return failure(400, 'invalid_account_request');
        const account = authenticate(header);
        if (!account) return failure(401, 'invalid_credential');
        if (action === 'session') return success({ state: 'signed_in', profile: profile(account) });
        save(accounts.map(row => row.id === account.id ? { ...row, session: null } : row));
        return { ...success({ state: 'signed_out' }), reset: account.id };
      }
      case 'save-bio': {
        const account = authenticate(header);
        if (!account) return failure(401, 'invalid_credential');
        const bio = validateBio(input);
        if (!bio) return failure(400, 'invalid_bio');
        const updated = { ...account, bio };
        save(accounts.map(row => row.id === account.id ? updated : row));
        return success({ state: 'signed_in', profile: profile(updated) });
      }
      case 'import-appearance':
      case 'save-appearance': {
        const account = authenticate(header);
        if (!account) return failure(401, 'invalid_credential');
        if (action === 'import-appearance' && (account.appearance || account.wardrobe)) {
          return failure(409, 'appearance_already_saved');
        }
        const inputKeys = Object.keys(input);
        if (!inputKeys.length || inputKeys.some(key => key !== 'appearance' && key !== 'wardrobe')) {
          return failure(400, 'invalid_appearance');
        }
        let nextAppearance = account.appearance;
        let nextWardrobe = account.wardrobe;
        if (Object.hasOwn(input, 'appearance')) {
          const parsed = validateAppearance(input.appearance);
          if (!parsed) return failure(400, 'invalid_appearance');
          nextAppearance = parsed;
        }
        if (Object.hasOwn(input, 'wardrobe')) {
          const parsed = validateWardrobe(input.wardrobe);
          if (!parsed) return failure(400, 'invalid_appearance');
          nextWardrobe = parsed;
        }
        const updated = {
          ...account,
          ...(nextAppearance && { appearance: nextAppearance }),
          ...(nextWardrobe && { wardrobe: nextWardrobe }),
        };
        save(accounts.map(row => row.id === account.id ? updated : row));
        return success({ state: 'signed_in', profile: profile(updated) });
      }
      default: return failure(404, 'unknown_route');
    }
  }
  return {
    handle,
    authorize: header => authenticate(header)?.id,
    isMember: id => accounts.some(row => row.id === id && member(row.email)),
    name: id => accounts.find(row => row.id === id && member(row.email))?.name,
    appearance: id => accounts.find(row => row.id === id && member(row.email))?.appearance,
  };
}
