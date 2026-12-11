CREATE TABLE IF NOT EXISTS flows (
  state TEXT PRIMARY KEY, destination TEXT NOT NULL, proof TEXT NOT NULL,
  session TEXT NOT NULL, verifier TEXT NOT NULL, expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS flow_expiry ON flows(expires);
CREATE TABLE IF NOT EXISTS receipts (
  digest TEXT PRIMARY KEY, state TEXT NOT NULL, destination TEXT NOT NULL, proof TEXT NOT NULL,
  session TEXT NOT NULL, owner TEXT NOT NULL, expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS receipt_expiry ON receipts(expires);
CREATE TABLE IF NOT EXISTS sessions (
  digest TEXT PRIMARY KEY, owner TEXT NOT NULL, expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires);
CREATE TABLE IF NOT EXISTS offices (
  host TEXT PRIMARY KEY, device TEXT NOT NULL UNIQUE, owner TEXT NOT NULL, created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS offices_owner ON offices(owner);
