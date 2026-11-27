const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const dbPath = path.join(os.tmpdir(), `na-legacy-migration-${Date.now()}.sqlite`);
process.env.APP_DB_PATH = dbPath;

const fixture = new DatabaseSync(dbPath);
fixture.exec(`
  CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT NOT NULL DEFAULT (datetime('now')));
  INSERT INTO app_settings (key, value) VALUES ('balance_over_limit_policy', 'legacy');
  CREATE TABLE connection_config (
    id INTEGER PRIMARY KEY CHECK (id = 1), loyverse_sync_minutes INTEGER NOT NULL DEFAULT 15,
    sql_server TEXT, sql_user TEXT, sql_database TEXT,
    periodo_id INTEGER, periodo_numero INTEGER, periodo_ejercicio INTEGER,
    periodo_fecha_inicio TEXT, periodo_fecha_fin TEXT, periodo_afectado INTEGER,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  INSERT INTO connection_config (id, periodo_id, periodo_numero) VALUES (1, 44, 7);
  CREATE TABLE employee_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT, customer_code TEXT NOT NULL UNIQUE,
    loyverse_customer_id TEXT, full_name TEXT NOT NULL, email TEXT, phone TEXT,
    pin_hash TEXT NOT NULL, must_change_pin INTEGER NOT NULL DEFAULT 1,
    balance_limit REAL, active INTEGER NOT NULL DEFAULT 1, last_login_at TEXT,
    departamento TEXT, puesto TEXT, birth_date TEXT, gender TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  INSERT INTO employee_accounts (customer_code, full_name, pin_hash, balance_limit)
  VALUES ('LEGACY-1', 'Cuenta existente', 'hash-conservado', 500);
`);
fixture.close();

const { getDb } = require('../db');

describe('Migración de portal y configuración legado', () => {
  let db;

  before(() => {
    db = getDb();
  });

  it('conserva cuentas y hash de contraseña al retirar PIN y límite', () => {
    const account = db.prepare('SELECT * FROM employee_accounts WHERE customer_code = ?').get('LEGACY-1');
    const columns = db.prepare('PRAGMA table_info(employee_accounts)').all().map(({ name }) => name);

    assert.equal(account.password_hash, 'hash-conservado');
    assert.equal(account.full_name, 'Cuenta existente');
    assert.equal(columns.includes('pin_hash'), false);
    assert.equal(columns.includes('must_change_pin'), false);
    assert.equal(columns.includes('balance_limit'), false);
  });

  it('retira el periodo global antiguo pero conserva los periodos de movimientos', () => {
    const configColumns = db.prepare('PRAGMA table_info(connection_config)').all().map(({ name }) => name);
    const movementColumns = db.prepare('PRAGMA table_info(movements)').all().map(({ name }) => name);
    const config = db.prepare('SELECT * FROM connection_config WHERE id = 1').get();

    assert.equal(configColumns.some((name) => name.startsWith('periodo_')), false);
    assert.equal(config.sql_server, null);
    assert.equal(movementColumns.includes('periodo_id'), true);
    assert.equal(movementColumns.includes('periodo_numero'), true);
    assert.equal(db.prepare("SELECT 1 FROM app_settings WHERE key = 'balance_over_limit_policy'").get(), undefined);
  });

  after(() => {
    db?.close();
    try { fs.unlinkSync(dbPath); } catch { /* cierre temporal */ }
  });
});
