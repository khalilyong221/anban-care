CREATE TABLE IF NOT EXISTS anban_devices (
  device TEXT PRIMARY KEY,
  family TEXT NOT NULL,
  role TEXT NOT NULL,
  endpoint_id TEXT NOT NULL UNIQUE,
  subscription TEXT NOT NULL,
  kinds TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 0,
  refreshed INTEGER NOT NULL,
  UNIQUE(family, role)
);
CREATE TABLE IF NOT EXISTS anban_jobs (
  tag TEXT PRIMARY KEY,
  source TEXT NOT NULL REFERENCES anban_devices(device) ON DELETE CASCADE,
  target TEXT NOT NULL,
  kind TEXT NOT NULL,
  event_at INTEGER NOT NULL,
  due INTEGER NOT NULL,
  done INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  claim TEXT
);
CREATE INDEX IF NOT EXISTS anban_jobs_source ON anban_jobs(source, done, due);
CREATE INDEX IF NOT EXISTS anban_jobs_due ON anban_jobs(done, due);
CREATE INDEX IF NOT EXISTS anban_jobs_expiry ON anban_jobs(event_at);
CREATE INDEX IF NOT EXISTS anban_devices_expiry ON anban_devices(refreshed);
CREATE TABLE IF NOT EXISTS anban_gates (
  gate TEXT PRIMARY KEY,
  started INTEGER NOT NULL,
  hits INTEGER NOT NULL
);
