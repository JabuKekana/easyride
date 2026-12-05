-- 0003_complaints_and_polish.sql
-- Fixed-price route metadata and lightweight complaint handling.

PRAGMA foreign_keys = ON;

ALTER TABLE jobs ADD COLUMN distance_km REAL;
ALTER TABLE jobs ADD COLUMN pickup_place_name TEXT;
ALTER TABLE jobs ADD COLUMN dropoff_place_name TEXT;

CREATE TABLE IF NOT EXISTS complaints (
  id TEXT PRIMARY KEY,
  phone TEXT NOT NULL,
  trip_reference TEXT,
  job_id TEXT,
  driver_id TEXT,
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'RESOLVED')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  resolved_at TEXT,
  FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE SET NULL,
  FOREIGN KEY (driver_id) REFERENCES drivers(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_complaints_status_created
  ON complaints (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_complaints_job
  ON complaints (job_id);
