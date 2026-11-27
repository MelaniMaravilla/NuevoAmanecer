const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const config = require('../config');

let db;

function getDb() {
  if (db) return db;
  const dir = path.dirname(config.dbPath);
  fs.mkdirSync(dir, { recursive: true });
  db = new DatabaseSync(config.dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  db.exec(schema);
  migrateLegacyPortalAndPeriodFields();
  ensureColumn('connection_config', 'loyverse_payment_type_id', 'TEXT');
  ensureColumn('connection_config', 'loyverse_payment_type_name', 'TEXT');
  ensureColumn('connection_config', 'loyverse_sync_seconds', 'INTEGER');
  ensureColumn('employee_accounts', 'departamento', 'TEXT');
  ensureColumn('employee_accounts', 'puesto', 'TEXT');
  ensureColumn('employee_accounts', 'birth_date', 'TEXT');
  ensureColumn('employee_accounts', 'gender', 'TEXT');
  ensureColumn('users', 'email', 'TEXT');
  migrateUsersRolesDropOperador();

  // Migración suave: si no hay segundos, usar 30s (antes el default era 15 min)
  const row = db.prepare('SELECT loyverse_sync_seconds, loyverse_sync_minutes FROM connection_config WHERE id = 1').get();
  if (row && (row.loyverse_sync_seconds == null || Number(row.loyverse_sync_seconds) <= 0)) {
    const fromMinutes = Number(row.loyverse_sync_minutes || 0);
    const seconds = fromMinutes >= 15 ? 30 : Math.max(30, fromMinutes * 60 || 30);
    db.prepare('UPDATE connection_config SET loyverse_sync_seconds = ? WHERE id = 1').run(seconds);
  }
  return db;
}

function migrateLegacyPortalAndPeriodFields() {
  db.exec('BEGIN IMMEDIATE');
  try {
    const accountColumns = db.prepare('PRAGMA table_info(employee_accounts)').all().map((column) => column.name);
    if (accountColumns.includes('pin_hash') && !accountColumns.includes('password_hash')) {
      db.exec('ALTER TABLE employee_accounts RENAME COLUMN pin_hash TO password_hash');
    } else if (accountColumns.includes('pin_hash') && accountColumns.includes('password_hash')) {
      db.exec(`UPDATE employee_accounts SET password_hash = pin_hash
               WHERE (password_hash IS NULL OR password_hash = '') AND pin_hash IS NOT NULL`);
      dropColumnIfExists('employee_accounts', 'pin_hash');
    }
    dropColumnIfExists('employee_accounts', 'must_change_pin');
    dropColumnIfExists('employee_accounts', 'balance_limit');

    for (const column of [
      'periodo_id', 'periodo_numero', 'periodo_ejercicio',
      'periodo_fecha_inicio', 'periodo_fecha_fin', 'periodo_afectado'
    ]) {
      dropColumnIfExists('connection_config', column);
    }
    db.prepare("DELETE FROM app_settings WHERE key = 'balance_over_limit_policy'").run();
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function dropColumnIfExists(table, column) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (cols.some((item) => item.name === column)) {
    db.exec(`ALTER TABLE ${table} DROP COLUMN ${column}`);
  }
}

function ensureColumn(table, column, typeSql) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${typeSql}`);
  }
}

/**
 * Rol `operador` eliminado: convierte filas existentes a `autorizador`.
 * SQLite no altera CHECK en tablas ya creadas; el schema nuevo solo aplica
 * a DBs frescas. La API rechaza altas/PATCH con `operador`. Para forzar el
 * CHECK nuevo, borrar el archivo SQLite y volver a seed.
 */
function migrateUsersRolesDropOperador() {
  try {
    db.prepare(
      `UPDATE users SET role = 'autorizador', updated_at = datetime('now') WHERE role = 'operador'`
    ).run();
  } catch {
    // Tabla users aún no existe o CHECK bloquea (DB antigua); ignorar.
  }
}

function queryAll(sql, params = []) {
  return getDb().prepare(sql).all(...params);
}

function queryOne(sql, params = []) {
  return getDb().prepare(sql).get(...params);
}

function run(sql, params = []) {
  return getDb().prepare(sql).run(...params);
}

function withTransaction(fn) {
  const database = getDb();
  database.exec('BEGIN');
  try {
    const result = fn(database);
    database.exec('COMMIT');
    return result;
  } catch (err) {
    database.exec('ROLLBACK');
    throw err;
  }
}

function closeDb() {
  if (!db) return;
  db.close();
  db = null;
}

module.exports = { getDb, queryAll, queryOne, run, withTransaction, closeDb };
