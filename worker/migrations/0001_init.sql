-- 0001_init.sql

CREATE TABLE IF NOT EXISTS drivers (
  id TEXT PRIMARY KEY,
  full_name TEXT NOT NULL,
  business_name TEXT,
  phone TEXT NOT NULL UNIQUE,
  pin_hash TEXT NOT NULL,
  vehicle_make_color TEXT NOT NULL,
  plate_number TEXT NOT NULL UNIQUE,
  plate_photo_ref TEXT NOT NULL,
  is_verified INTEGER NOT NULL DEFAULT 0,
  is_online INTEGER NOT NULL DEFAULT 0,
  active_job_id TEXT,
  town TEXT NOT NULL DEFAULT 'giyani',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_drivers_town_online
  ON drivers (town, is_online);

CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  job_type TEXT NOT NULL CHECK (job_type IN ('RIDE', 'PARCEL')),
  status TEXT NOT NULL DEFAULT 'REQUESTED'
    CHECK (status IN ('REQUESTED', 'ACCEPTED', 'ARRIVED', 'COMPLETED', 'CANCELLED')),
  payment_method TEXT NOT NULL DEFAULT 'CASH',
  town TEXT NOT NULL DEFAULT 'giyani',

  rider_name TEXT NOT NULL,
  rider_phone TEXT NOT NULL,
  driver_id TEXT,

  pickup_lat REAL NOT NULL,
  pickup_lng REAL NOT NULL,
  pickup_note TEXT,

  dropoff_lat REAL NOT NULL,
  dropoff_lng REAL NOT NULL,
  dropoff_note TEXT,

  estimated_fare_zar INTEGER NOT NULL,
  eta_minutes INTEGER,

  parcel_receiver_name TEXT,
  parcel_receiver_phone TEXT,
  parcel_note TEXT,

  is_flagged INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  accepted_at TEXT,
  arrived_at TEXT,
  completed_at TEXT,

  FOREIGN KEY (driver_id) REFERENCES drivers(id)
);

CREATE INDEX IF NOT EXISTS idx_jobs_status_town
  ON jobs (town, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_jobs_driver_status
  ON jobs (driver_id, status, completed_at DESC);

CREATE TABLE IF NOT EXISTS job_messages (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL,
  sender_role TEXT NOT NULL CHECK (sender_role IN ('RIDER', 'DRIVER')),
  message TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),

  FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_job_messages_job_created
  ON job_messages (job_id, created_at ASC);