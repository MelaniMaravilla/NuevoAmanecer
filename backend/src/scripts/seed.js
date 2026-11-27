require('dotenv').config({ path: require('path').resolve(__dirname, '../../../.env') });
const bcrypt = require('bcryptjs');
const { getDb, queryOne, run } = require('../db');
const config = require('../config');
const contpaqiMock = require('../services/contpaqiMock');

config.validateProduction();
getDb();

function ensureUser(username, password, fullName, role, { resetPassword = false } = {}) {
  const existing = queryOne('SELECT id FROM users WHERE lower(username) = lower(?)', [username]);
  const hash = bcrypt.hashSync(password, 10);
  if (existing) {
    if (resetPassword) {
      run(
        `UPDATE users SET password_hash = ?, full_name = ?, role = ?, active = 1, updated_at = datetime('now')
         WHERE id = ?`,
        [hash, fullName, role, existing.id]
      );
      console.log(`Usuario ${username} actualizado (${role}, password reset)`);
    } else {
      console.log(`Usuario ${username} ya existe`);
    }
    return;
  }
  run(
    `INSERT INTO users (username, password_hash, full_name, role) VALUES (?, ?, ?, ?)`,
    [username, hash, fullName, role]
  );
  console.log(`Usuario creado: ${username} (${role})`);
}

const resetPasswords = process.argv.includes('--reset-passwords');
const isProduction = process.env.NODE_ENV === 'production';
ensureUser(config.defaultAdmin.username, config.defaultAdmin.password, config.defaultAdmin.name, 'admin', {
  resetPassword: resetPasswords
});
if (isProduction) {
  console.log('Usuario demo autorizador omitido en producción; agréguelo desde el panel.');
} else {
  ensureUser('autorizador', 'Autoriza123!', 'Autorizador Demo', 'autorizador', { resetPassword: resetPasswords });
}

// Cleanup: rol operador eliminado (getDb ya convierte role→autorizador; aquí quitamos el demo)
const demoOp = queryOne(`SELECT id FROM users WHERE username = 'operador'`);
if (demoOp) {
  try {
    run(`DELETE FROM users WHERE id = ?`, [demoOp.id]);
    console.log('Usuario demo operador eliminado');
  } catch {
    run(
      `UPDATE users SET active = 0, role = 'autorizador', updated_at = datetime('now') WHERE id = ?`,
      [demoOp.id]
    );
    console.log('Usuario demo operador desactivado (tenía referencias)');
  }
}

// Solo catálogo mock alineado a clientes reales Loyverse (sin cuentas/movimientos inventados)
if (config.contpaqiMock) {
  const mockSeed = contpaqiMock.seedMockEmployees();
  console.log(`CONTPAQi mock: ${mockSeed.upserted} empleados (${mockSeed.total} en catálogo)`);
}

console.log('Seed completado (sin datos demo de empleados/movimientos)');
