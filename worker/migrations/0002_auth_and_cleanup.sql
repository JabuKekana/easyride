-- 0002_auth_and_cleanup.sql
-- Authentication, rider access tokens, login lockout, and PIN reset workflow.

PRAGMA foreign_keys = ON;

ALTER TABLE drivers ADD COLUMN pin_salt TEXT;
ALTER TABLE drivers ADD COLUMN failed_login_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE drivers ADD COLUMN locked_until TEXT;
ALTER TABLE drivers ADD COLUMN updated_at TEXT;

ALTER TABLE jobs ADD COLUMN reference TEXT;
ALTER TABLE jobs ADD COLUMN rider_token_hash TEXT;
ALTER TABLE jobs ADD COLUMN updated_at TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_jobs_reference ON jobs (reference);
CREATE INDEX IF NOT EXISTS idx_jobs_rider_lookup ON jobs (rider_phone, reference);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  driver_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_used_at TEXT,
  FOREIGN KEY (driver_id) REFERENCES drivers(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sessions_token_expires ON sessions (token_hash, expires_at);
CREATE INDEX IF NOT EXISTS idx_sessions_driver ON sessions (driver_id);

CREATE TABLE IF NOT EXISTS pin_reset_requests (
  id TEXT PRIMARY KEY,
  driver_id TEXT NOT NULL,
  phone TEXT NOT NULL,
  plate_number TEXT,
  reset_code_hash TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'APPROVED', 'USED', 'REJECTED')),
  expires_at TEXT NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  approved_at TEXT,
  used_at TEXT,
  FOREIGN KEY (driver_id) REFERENCES drivers(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_pin_resets_status_created ON pin_reset_requests (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pin_resets_driver ON pin_reset_requests (driver_id, created_at DESC);
