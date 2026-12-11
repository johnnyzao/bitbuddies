/* Persistent state for the Dot relay. The OAuth and office credentials are separate. */
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const CODE_CHARS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const PAIR_TTL = 5 * 60_000;
const ONLINE = 30_000;
const MAX_WAIT_TO_START = 10 * 60_000;
const RETENTION = 24 * 60 * 60_000;
const digest = value => createHash('sha256').update(value, 'utf8').digest('hex');
const secret = (bytes = 32) => randomBytes(bytes).toString('hex');
const displayCode = () => Array.from({ length: 8 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join('');
const final = new Set(['completed', 'failed', 'canceled']);
const clip = (value, limit) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
const validId = x => typeof x === 'string' && /^[a-zA-Z0-9._:-]{1,100}$/.test(x);
const cleanProjects = list => {
  if (!Array.isArray(list) || list.length > 200) return undefined;
  if (list.some(it => !it || Object.keys(it).sort().join(',') !== 'id,label' || !validId(it.id) ||
      typeof it.label !== 'string' || !it.label.trim() || it.label.length > 100)) return undefined;
  if (new Set(list.map(it => it.id)).size !== list.length) return undefined;
  return list.map(it => ({ id: it.id, label: it.label.trim() }));
};

export class DotRelayError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const reject = (status, message) => { throw new DotRelayError(status, message); };

export class DotPairingStore {
  #db;
  #now;

  constructor(file, now = Date.now) {
    this.#db = new DatabaseSync(file);
    this.#now = now;
    this.#db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 2500;
      CREATE TABLE IF NOT EXISTS offices (
        id TEXT PRIMARY KEY, credential TEXT NOT NULL UNIQUE, code TEXT UNIQUE, expires INTEGER NOT NULL,
        owner TEXT, fingerprint TEXT, linked INTEGER, seen INTEGER, projects TEXT NOT NULL DEFAULT '[]'
      );
      CREATE UNIQUE INDEX IF NOT EXISTS one_active_office_per_subject ON offices(owner) WHERE linked IS NOT NULL;
      CREATE TABLE IF NOT EXISTS jobs (
        id TEXT PRIMARY KEY, office TEXT NOT NULL REFERENCES offices(id) ON DELETE CASCADE,
        operation TEXT NOT NULL, project TEXT NOT NULL, task TEXT NOT NULL, created INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'queued', session TEXT, result TEXT, UNIQUE(office, operation)
      );
      CREATE INDEX IF NOT EXISTS jobs_office_created ON jobs(office, created);
      CREATE TABLE IF NOT EXISTS budgets (bucket TEXT PRIMARY KEY, window INTEGER NOT NULL, hits INTEGER NOT NULL);
    `);
  }

  close() { this.#db.close(); }
  #get(sql, ...params) { return this.#db.prepare(sql).get(...params); }
  #run(sql, ...params) { return this.#db.prepare(sql).run(...params); }
  #all(sql, ...params) { return this.#db.prepare(sql).all(...params); }

  #budget(bucket, duration, max) {
    const now = this.#now(), from = now - duration;
    const row = this.#get(`INSERT INTO budgets VALUES (?, ?, 1)
      ON CONFLICT(bucket) DO UPDATE SET hits = CASE WHEN window <= ? THEN 1 ELSE hits + 1 END,
      window = CASE WHEN window <= ? THEN excluded.window ELSE window END RETURNING hits`, bucket, now, from, from);
    if (row.hits > max) reject(429, 'Too many requests. Try again later.');
  }

  #sweep() {
    const now = this.#now();
    this.#run('DELETE FROM offices WHERE linked IS NULL AND expires <= ?', now);
    this.#run('DELETE FROM jobs WHERE created <= ?', now - RETENTION);
    this.#run("UPDATE jobs SET status = 'failed', result = 'The office did not pick up this request in time.' WHERE status = 'queued' AND created <= ?", now - MAX_WAIT_TO_START);
    this.#run('DELETE FROM budgets WHERE window <= ?', now - RETENTION);
  }

  prune() { this.#sweep(); }

  open() {
    this.#sweep();
    this.#budget('pairing:global:open', PAIR_TTL, 90);
    const id = secret(16), key = secret(), expiresAt = this.#now() + PAIR_TTL;
    for (let attempt = 0; attempt < 4; attempt++) {
      const code = displayCode();
      if (this.#run('INSERT OR IGNORE INTO offices (id, credential, code, expires) VALUES (?, ?, ?, ?)',
        id, digest(key), digest(code), expiresAt).changes) return { id, key, code, expiresAt };
    }
    reject(503, 'Could not open a pairing.');
  }

  claim(owner, code) {
    this.#budget(`pairing:claim:${digest(owner)}`, PAIR_TTL, 8);
    this.#budget('pairing:global:claim', PAIR_TTL, 150);
    if (typeof code !== 'string' || !/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{8}$/.test(code)) reject(404, 'Code not available.');
    const fingerprint = secret(3).toUpperCase();
    const hit = this.#get(`UPDATE offices SET owner = ?, fingerprint = ?, code = NULL
      WHERE code = ? AND expires > ? AND owner IS NULL AND linked IS NULL RETURNING fingerprint`, owner, fingerprint, digest(code), this.#now());
    if (!hit) reject(404, 'Code not available.');
    return { status: 'awaiting_office_confirmation', fingerprint };
  }

  #machine(key) {
    if (typeof key !== 'string' || !/^[0-9a-f]{64}$/.test(key)) reject(401, 'Invalid office credential.');
    const office = this.#get('SELECT * FROM offices WHERE credential = ? AND (linked IS NOT NULL OR expires > ?)', digest(key), this.#now());
    if (!office) reject(401, 'Invalid office credential.');
    return office;
  }

  #owner(owner) {
    const office = this.#get('SELECT * FROM offices WHERE owner = ? AND linked IS NOT NULL', owner);
    if (!office) reject(409, 'Connect your BitBuddies office first.');
    return office;
  }

  pollPairing(key) {
    const office = this.#machine(key);
    return { status: office.linked !== null ? 'linked' : office.owner ? 'claimed' : 'waiting',
      fingerprint: office.fingerprint, expiresAt: office.expires };
  }

  approve(key, fingerprint) {
    const office = this.#machine(key);
    if (office.linked !== null) return { profileId: digest(office.owner), linkedAt: office.linked };
    if (!office.owner || fingerprint !== office.fingerprint) reject(409, 'Pairing is not ready to confirm.');
    const now = this.#now();
    const changed = this.#run(`UPDATE offices SET linked = ? WHERE id = ? AND linked IS NULL AND expires > ?
      AND NOT EXISTS (SELECT 1 FROM offices WHERE owner = ? AND linked IS NOT NULL)`, now, office.id, now, office.owner);
    if (!changed.changes) reject(409, 'The account already has an office or the code expired.');
    return { profileId: digest(office.owner), linkedAt: now };
  }

  revoke(key) {
    const office = this.#machine(key);
    this.#run('DELETE FROM offices WHERE id = ?', office.id);
    return { status: 'revoked' };
  }

  pollWork(key, projects) {
    const office = this.#machine(key);
    if (office.linked === null) reject(403, 'Confirm the pairing in the office first.');
    const clean = cleanProjects(projects);
    if (!clean) reject(400, 'Invalid project catalog.');
    this.#sweep();
    this.#run('UPDATE offices SET seen = ?, projects = ? WHERE id = ?', this.#now(), JSON.stringify(clean), office.id);
    return { jobs: this.#all(`SELECT id, project, task, created FROM jobs WHERE office = ? AND status IN ('queued', 'running')
      ORDER BY created LIMIT 3`, office.id) };
  }

  catalog(owner) {
    const office = this.#owner(owner);
    const online = office.seen !== null && this.#now() - office.seen <= ONLINE;
    return { online, projects: online ? JSON.parse(office.projects) : [] };
  }

  delegate(owner, { operation, project, task }) {
    const office = this.#owner(owner);
    if (!validId(operation) || !validId(project) || typeof task !== 'string' || task.length > 8000 || !task.trim()) reject(400, 'Invalid delegation.');
    this.#sweep();
    const old = this.#get('SELECT * FROM jobs WHERE office = ? AND operation = ?', office.id, operation);
    if (old) {
      if (old.project !== project || old.task !== task) reject(409, 'The operation identifier is already in use.');
      return this.result(owner, old.id);
    }
    if (office.seen === null || this.#now() - office.seen > ONLINE) reject(409, 'The linked office is offline.');
    if (!JSON.parse(office.projects).some(p => p.id === project)) reject(404, 'Project is not shared with your Dot.');
    const id = 'dot_' + secret(12), now = this.#now();
    const enqueued = this.#run(`INSERT INTO jobs(id,office,operation,project,task,created)
      SELECT ?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM jobs WHERE office=? AND status IN ('queued','running')) < 3
      AND (SELECT COUNT(*) FROM jobs WHERE office=? AND created>?) < 20`,
      id, office.id, operation, project, task, now, office.id, office.id, now - 60 * 60_000);
    if (!enqueued.changes) reject(429, 'There are too many requests for this office.');
    return this.result(owner, id);
  }

  result(owner, id) {
    const office = this.#owner(owner);
    const job = typeof id === 'string' && this.#get('SELECT id, status, session, result FROM jobs WHERE office = ? AND id = ? AND created > ?', office.id, id, this.#now() - RETENTION);
    if (!job) reject(404, 'Request not found.');
    return { requestId: job.id, status: job.status, sessionId: job.session, result: job.result };
  }

  report(key, id, update) {
    const office = this.#machine(key);
    if (office.linked === null) reject(403, 'Confirm the pairing in the office first.');
    const status = update?.status, session = clip(update?.sessionId, 120), outcome = clip(update?.result, 6000);
    if (!['running', 'completed', 'failed', 'canceled'].includes(status) || (status === 'completed' && !session)) reject(400, 'Invalid result.');
    const job = this.#get('SELECT status, session FROM jobs WHERE office=? AND id=?', office.id, id);
    if (!job) reject(404, 'Request not found.');
    if (final.has(job.status)) return { status: job.status };
    if (job.session && session && job.session !== session) reject(409, 'This request already has a session.');
    this.#run('UPDATE jobs SET status=?, session=COALESCE(session,?), result=? WHERE office=? AND id=?',
      status, session || null, final.has(status) ? outcome || null : null, office.id, id);
    return { status };
  }
}
