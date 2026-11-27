PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  email TEXT,
  role TEXT NOT NULL CHECK (role IN ('admin', 'autorizador')),
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS connection_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  loyverse_token_enc TEXT,
  loyverse_sync_minutes INTEGER NOT NULL DEFAULT 15,
  loyverse_last_test_at TEXT,
  loyverse_last_test_ok INTEGER,
  loyverse_last_test_message TEXT,
  sql_server TEXT,
  sql_instance TEXT,
  sql_user TEXT,
  sql_password_enc TEXT,
  sql_database TEXT,
  sql_encrypt INTEGER NOT NULL DEFAULT 0,
  sql_trust_cert INTEGER NOT NULL DEFAULT 1,
  sql_last_test_at TEXT,
  sql_last_test_ok INTEGER,
  sql_last_test_message TEXT,
  concepto_id INTEGER,
  concepto_numero INTEGER,
  concepto_descripcion TEXT,
  webhook_id TEXT,
  loyverse_payment_type_id TEXT,
  loyverse_payment_type_name TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT OR IGNORE INTO connection_config (id) VALUES (1);

CREATE TABLE IF NOT EXISTS movements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  loyverse_receipt_number TEXT NOT NULL,
  loyverse_receipt_id TEXT,
  receipt_type TEXT,
  receipt_created_at TEXT,
  customer_id TEXT,
  customer_code TEXT,
  customer_name TEXT,
  employee_cashier_id TEXT,
  employee_code TEXT,
  employee_name TEXT,
  contpaqi_employee_id INTEGER,
  amount REAL NOT NULL,
  currency TEXT DEFAULT 'MXN',
  concepto_id INTEGER,
  concepto_descripcion TEXT,
  periodo_id INTEGER,
  periodo_numero INTEGER,
  periodo_ejercicio INTEGER,
  status TEXT NOT NULL,
  status_detail TEXT,
  contpaqi_payload TEXT,
  contpaqi_movto_id INTEGER,
  contpaqi_write_mode TEXT,
  raw_receipt_json TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  last_error TEXT,
  retry_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_movements_status ON movements(status);
CREATE INDEX IF NOT EXISTS idx_movements_employee ON movements(employee_code);
CREATE INDEX IF NOT EXISTS idx_movements_periodo ON movements(periodo_id);
CREATE INDEX IF NOT EXISTS idx_movements_receipt ON movements(loyverse_receipt_number);
CREATE INDEX IF NOT EXISTS idx_movements_created ON movements(receipt_created_at);

CREATE TABLE IF NOT EXISTS sync_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  trigger_type TEXT NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  duration_ms INTEGER,
  result TEXT,
  receipts_fetched INTEGER DEFAULT 0,
  receipts_processed INTEGER DEFAULT 0,
  deductions_created INTEGER DEFAULT 0,
  errors_count INTEGER DEFAULT 0,
  retries_count INTEGER DEFAULT 0,
  date_from TEXT,
  date_to TEXT,
  detail_json TEXT
);

CREATE TABLE IF NOT EXISTS sync_incidents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sync_run_id INTEGER,
  movement_id INTEGER,
  loyverse_receipt_number TEXT,
  severity TEXT NOT NULL DEFAULT 'error',
  code TEXT,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (sync_run_id) REFERENCES sync_runs(id)
);

CREATE TABLE IF NOT EXISTS cancellation_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  movement_id INTEGER NOT NULL,
  request_type TEXT NOT NULL CHECK (request_type IN ('cancel_pending', 'revert_applied')),
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending_authorization'
    CHECK (status IN ('pending_authorization', 'approved', 'rejected', 'executed', 'failed', 'needs_intervention')),
  requested_by INTEGER NOT NULL,
  requested_at TEXT NOT NULL DEFAULT (datetime('now')),
  authorized_by INTEGER,
  authorized_at TEXT,
  authorization_note TEXT,
  executed_at TEXT,
  result_message TEXT,
  FOREIGN KEY (movement_id) REFERENCES movements(id),
  FOREIGN KEY (requested_by) REFERENCES users(id),
  FOREIGN KEY (authorized_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  action TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  detail TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Cuentas del portal PWA (clientes Loyverse / empleados)
CREATE TABLE IF NOT EXISTS employee_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_code TEXT NOT NULL UNIQUE,
  loyverse_customer_id TEXT,
  full_name TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  password_hash TEXT NOT NULL,
  departamento TEXT,
  puesto TEXT,
  birth_date TEXT,
  gender TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  last_login_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_employee_accounts_code ON employee_accounts(customer_code);

-- Reclamos / solicitudes de reembolso desde el portal
CREATE TABLE IF NOT EXISTS refund_claims (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_account_id INTEGER NOT NULL,
  movement_id INTEGER,
  loyverse_receipt_number TEXT,
  amount REAL,
  reason TEXT NOT NULL,
  claim_type TEXT NOT NULL DEFAULT 'unrecognized'
    CHECK (claim_type IN ('unrecognized', 'refund', 'other')),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'resolved', 'cancelled')),
  resolution_note TEXT,
  reviewed_by INTEGER,
  reviewed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (employee_account_id) REFERENCES employee_accounts(id),
  FOREIGN KEY (movement_id) REFERENCES movements(id),
  FOREIGN KEY (reviewed_by) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_refund_claims_status ON refund_claims(status);
CREATE INDEX IF NOT EXISTS idx_refund_claims_account ON refund_claims(employee_account_id);
