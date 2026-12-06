-- 0004_payfast_and_ledger.sql
-- Payfast payment state, driver balances, terms acceptance, and auditable ledger entries.

PRAGMA foreign_keys = ON;

ALTER TABLE jobs ADD COLUMN payment_status TEXT NOT NULL DEFAULT 'NOT_REQUIRED'
  CHECK (payment_status IN ('NOT_REQUIRED', 'PENDING_PAYMENT', 'PAID', 'FAILED', 'REFUNDED'));
ALTER TABLE jobs ADD COLUMN processing_fee_cents INTEGER NOT NULL DEFAULT 0;
ALTER TABLE jobs ADD COLUMN platform_commission_cents INTEGER NOT NULL DEFAULT 0;
ALTER TABLE jobs ADD COLUMN driver_net_cents INTEGER NOT NULL DEFAULT 0;
ALTER TABLE jobs ADD COLUMN pf_payment_id TEXT;
ALTER TABLE jobs ADD COLUMN paid_at TEXT;

UPDATE jobs
SET platform_commission_cents = CAST(ROUND(estimated_fare_zar * 100 * 0.10) AS INTEGER),
    driver_net_cents = CAST(ROUND(estimated_fare_zar * 100 * 0.90) AS INTEGER)
WHERE platform_commission_cents = 0 AND driver_net_cents = 0;

CREATE UNIQUE INDEX IF NOT EXISTS idx_jobs_pf_payment_id
  ON jobs (pf_payment_id) WHERE pf_payment_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_jobs_payment_visibility
  ON jobs (status, payment_method, payment_status, created_at);

ALTER TABLE drivers ADD COLUMN service_fee_owed_cents INTEGER NOT NULL DEFAULT 0;
ALTER TABLE drivers ADD COLUMN payout_owed_cents INTEGER NOT NULL DEFAULT 0;
ALTER TABLE drivers ADD COLUMN oldest_unpaid_fee_at TEXT;
ALTER TABLE drivers ADD COLUMN terms_accepted_at TEXT;
ALTER TABLE drivers ADD COLUMN terms_version TEXT;
ALTER TABLE drivers ADD COLUMN status TEXT NOT NULL DEFAULT 'ACTIVE'
  CHECK (status IN ('ACTIVE', 'SUSPENDED'));

CREATE INDEX IF NOT EXISTS idx_drivers_financial_status
  ON drivers (status, service_fee_owed_cents, oldest_unpaid_fee_at);

CREATE TABLE IF NOT EXISTS driver_ledger (
  id TEXT PRIMARY KEY,
  driver_id TEXT NOT NULL,
  job_id TEXT,
  entry_type TEXT NOT NULL CHECK (entry_type IN (
    'CASH_COMMISSION_OWED',
    'ONLINE_PAYOUT_EARNED',
    'SERVICE_FEE_PAID',
    'PAYOUT_SETTLED'
  )),
  trip_amount_cents INTEGER NOT NULL DEFAULT 0,
  service_fee_cents INTEGER NOT NULL DEFAULT 0,
  driver_net_cents INTEGER NOT NULL DEFAULT 0,
  reference TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (driver_id) REFERENCES drivers(id) ON DELETE CASCADE,
  FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_driver_ledger_driver_created
  ON driver_ledger (driver_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_driver_ledger_job_entry
  ON driver_ledger (job_id, entry_type) WHERE job_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_driver_ledger_reference_entry
  ON driver_ledger (reference, entry_type);

CREATE TABLE IF NOT EXISTS payfast_payments (
  m_payment_id TEXT PRIMARY KEY,
  payment_kind TEXT NOT NULL CHECK (payment_kind IN ('TRIP', 'SERVICE_FEE')),
  job_id TEXT,
  driver_id TEXT,
  expected_amount_cents INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'COMPLETE', 'FAILED')),
  pf_payment_id TEXT UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  processed_at TEXT,
  FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE,
  FOREIGN KEY (driver_id) REFERENCES drivers(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_payfast_payments_kind_status
  ON payfast_payments (payment_kind, status, created_at DESC);
