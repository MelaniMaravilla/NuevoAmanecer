const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { queryOne, queryAll, run, withTransaction } = require('../db');
const config = require('../config');

const ACTIVE_STATUSES = `('applied','pending_validation','processing')`;

function getAccountByCode(customerCode) {
  return queryOne('SELECT * FROM employee_accounts WHERE customer_code = ? COLLATE NOCASE', [
    String(customerCode).trim()
  ]);
}

function getAccountByLogin(login) {
  const value = String(login || '').trim();
  if (!value) return null;
  const codeMatch = queryOne('SELECT * FROM employee_accounts WHERE customer_code = ? COLLATE NOCASE', [value]);
  if (codeMatch) return codeMatch;
  const emailMatches = queryAll('SELECT * FROM employee_accounts WHERE lower(email) = lower(?)', [value]);
  return emailMatches.length === 1 ? emailMatches[0] : null;
}

function getAccountById(id) {
  return queryOne('SELECT * FROM employee_accounts WHERE id = ?', [Number(id)]);
}

function computeUsedBalance(customerCode) {
  const code = String(customerCode).trim();
  const row = queryOne(
    `SELECT COALESCE(SUM(amount), 0) AS used
     FROM movements
     WHERE (employee_code = ? OR customer_code = ?)
       AND status IN ${ACTIVE_STATUSES}`,
    [code, code]
  );
  return Number(row?.used || 0);
}

function getBalanceSummary(account) {
  const used = computeUsedBalance(account.customer_code);
  return { used };
}

const GENDER_VALUES = new Set(['', 'mujer', 'hombre', 'otro', 'no_decir']);

function toPublicAccount(account) {
  if (!account) return null;
  const balance = getBalanceSummary(account);
  return {
    id: account.id,
    customerCode: account.customer_code,
    loyverseCustomerId: account.loyverse_customer_id,
    fullName: account.full_name,
    email: account.email,
    phone: account.phone,
    departamento: account.departamento || '',
    puesto: account.puesto || '',
    birthDate: account.birth_date || null,
    gender: account.gender || '',
    active: account.active === 1,
    lastLoginAt: account.last_login_at,
    balance,
    createdAt: account.created_at,
    updatedAt: account.updated_at
  };
}

function updateProfile(accountId, { birthDate, gender } = {}) {
  const account = getAccountById(accountId);
  if (!account) {
    const err = new Error('Cuenta no encontrada');
    err.status = 404;
    throw err;
  }

  let nextBirth = account.birth_date || null;
  if (birthDate !== undefined) {
    const raw = birthDate == null ? '' : String(birthDate).trim();
    if (!raw) {
      nextBirth = null;
    } else if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
      const err = new Error('Fecha de cumpleaños inválida');
      err.status = 400;
      throw err;
    } else {
      const d = new Date(`${raw}T00:00:00`);
      if (Number.isNaN(d.getTime()) || d > new Date()) {
        const err = new Error('Fecha de cumpleaños inválida');
        err.status = 400;
        throw err;
      }
      nextBirth = raw;
    }
  }

  let nextGender = account.gender || '';
  if (gender !== undefined) {
    const g = gender == null ? '' : String(gender).trim();
    if (!GENDER_VALUES.has(g)) {
      const err = new Error('Género no válido');
      err.status = 400;
      throw err;
    }
    nextGender = g || null;
  }

  run(
    `UPDATE employee_accounts
     SET birth_date = ?, gender = ?, updated_at = datetime('now')
     WHERE id = ?`,
    [nextBirth, nextGender, accountId]
  );
  return toPublicAccount(getAccountById(accountId));
}

function listAccounts({ q, departamento, puesto } = {}) {
  const params = [];
  const clauses = [];
  if (q && String(q).trim()) {
    const like = `%${String(q).trim()}%`;
    clauses.push(`(customer_code LIKE ? OR full_name LIKE ? OR email LIKE ?)`);
    params.push(like, like, like);
  }
  if (departamento && String(departamento).trim()) {
    clauses.push(`departamento = ?`);
    params.push(String(departamento).trim());
  }
  if (puesto && String(puesto).trim()) {
    clauses.push(`puesto = ?`);
    params.push(String(puesto).trim());
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = queryAll(
    `SELECT * FROM employee_accounts ${where} ORDER BY full_name COLLATE NOCASE ASC`,
    params
  );
  return rows.map(toPublicAccount);
}

function listOrgFilters() {
  const departamentos = queryAll(
    `SELECT DISTINCT departamento AS value
     FROM employee_accounts
     WHERE departamento IS NOT NULL AND TRIM(departamento) <> ''
     ORDER BY departamento COLLATE NOCASE`
  ).map((r) => r.value);
  const puestos = queryAll(
    `SELECT DISTINCT puesto AS value
     FROM employee_accounts
     WHERE puesto IS NOT NULL AND TRIM(puesto) <> ''
     ORDER BY puesto COLLATE NOCASE`
  ).map((r) => r.value);
  return { departamentos, puestos };
}

/**
 * Cruza códigos de cuenta con CONTPAQi y guarda depto/puesto.
 * @param {Array<{codigo:string,departamento?:string,puesto?:string}>} employees
 */
function syncOrgFromContpaqi(employees) {
  const byCode = new Map();
  for (const e of employees || []) {
    const code = String(e.codigo || '').trim();
    if (!code) continue;
    byCode.set(code, {
      departamento: String(e.departamento || '').trim() || null,
      puesto: String(e.puesto || '').trim() || null
    });
  }
  const accounts = queryAll('SELECT id, customer_code FROM employee_accounts');
  let matched = 0;
  let updated = 0;
  withTransaction(() => {
    for (const a of accounts) {
      const org = byCode.get(String(a.customer_code || '').trim());
      if (!org) continue;
      matched += 1;
      const result = run(
        `UPDATE employee_accounts
         SET departamento = ?, puesto = ?, updated_at = datetime('now')
         WHERE id = ?`,
        [org.departamento, org.puesto, a.id]
      );
      if (result.changes) updated += 1;
    }
  });
  return {
    contpaqiEmployees: byCode.size,
    portalAccounts: accounts.length,
    matched,
    updated,
    ...listOrgFilters()
  };
}

function upsertAccount({
  customerCode,
  fullName,
  password,
  email,
  phone,
  loyverseCustomerId,
  active
}) {
  const code = String(customerCode || '').trim();
  if (!code) {
    const err = new Error('Código de cliente/empleado requerido');
    err.status = 400;
    throw err;
  }
  if (!fullName || !String(fullName).trim()) {
    const err = new Error('Nombre requerido');
    err.status = 400;
    throw err;
  }

  const existing = getAccountByCode(code);
  const normalizedEmail = email != null ? String(email).trim().toLowerCase() || null : null;
  if (normalizedEmail) {
    const duplicate = queryOne(
      'SELECT id FROM employee_accounts WHERE lower(email) = lower(?) AND id <> ?',
      [normalizedEmail, existing?.id || 0]
    );
    if (duplicate) {
      const err = new Error('Ese correo ya está asignado a otro colaborador');
      err.status = 409;
      throw err;
    }
  }
  if (existing) {
    if (password != null && String(password).trim() && String(password).length < config.minPasswordLength) {
      const err = new Error(`La contraseña debe tener al menos ${config.minPasswordLength} caracteres`);
      err.status = 400;
      throw err;
    }
    const passwordHash = password && String(password).trim()
      ? bcrypt.hashSync(String(password), 10)
      : existing.password_hash;
    run(
      `UPDATE employee_accounts SET
        full_name = ?,
        email = ?,
        phone = COALESCE(?, phone),
        loyverse_customer_id = COALESCE(?, loyverse_customer_id),
        password_hash = ?,
        active = COALESCE(?, active),
        updated_at = datetime('now')
       WHERE id = ?`,
      [
        String(fullName).trim(),
        email !== undefined ? normalizedEmail : existing.email,
        phone != null ? String(phone).trim() || null : null,
        loyverseCustomerId || null,
        passwordHash,
        active != null ? (active ? 1 : 0) : null,
        existing.id
      ]
    );
    return toPublicAccount(getAccountById(existing.id));
  }

  if (!password || String(password).length < config.minPasswordLength) {
    const err = new Error(`La contraseña inicial debe tener al menos ${config.minPasswordLength} caracteres`);
    err.status = 400;
    throw err;
  }

  const result = run(
    `INSERT INTO employee_accounts (
      customer_code, loyverse_customer_id, full_name, email, phone,
      password_hash, active
    ) VALUES (?, ?, ?, ?, ?, ?, ?)` ,
    [
      code,
      loyverseCustomerId || null,
      String(fullName).trim(),
      email ? String(email).trim().toLowerCase() : null,
      phone ? String(phone).trim() : null,
      bcrypt.hashSync(String(password), 10),
      active === false ? 0 : 1
    ]
  );
  return toPublicAccount(getAccountById(Number(result.lastInsertRowid)));
}

function verifyPassword(account, password) {
  if (!account || !password) return false;
  return bcrypt.compareSync(String(password), account.password_hash);
}

function changePassword(accountId, currentPassword, newPassword) {
  const account = getAccountById(accountId);
  if (!account) {
    const err = new Error('Cuenta no encontrada');
    err.status = 404;
    throw err;
  }
  if (!verifyPassword(account, currentPassword)) {
    const err = new Error('La contraseña actual es incorrecta');
    err.status = 401;
    throw err;
  }
  const minLength = Math.max(8, config.minPasswordLength);
  if (!newPassword || String(newPassword).length < minLength) {
    const err = new Error(`La nueva contraseña debe tener al menos ${minLength} caracteres`);
    err.status = 400;
    throw err;
  }
  run(
    `UPDATE employee_accounts SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`,
    [bcrypt.hashSync(String(newPassword), 10), accountId]
  );
  return toPublicAccount(getAccountById(accountId));
}

function touchLogin(accountId) {
  run(`UPDATE employee_accounts SET last_login_at = datetime('now') WHERE id = ?`, [accountId]);
}

function listMovementsForCode(customerCode, { limit = 100 } = {}) {
  return queryAll(
    `SELECT id, loyverse_receipt_number, receipt_created_at, amount,
            concepto_descripcion, periodo_numero, periodo_ejercicio,
            status, status_detail, created_at, updated_at
     FROM movements
     WHERE (employee_code = ? OR customer_code = ?)
       AND status NOT IN ('duplicate','superseded','retrying')
     ORDER BY COALESCE(receipt_created_at, created_at) DESC
     LIMIT ?`,
    [String(customerCode).trim(), String(customerCode).trim(), Number(limit)]
  );
}

/**
 * Crea cuenta portal desde cliente Loyverse si no existe.
 * Contraseña inicial configurable.
 */
function ensureFromLoyverseCustomer({
  customerCode,
  fullName,
  loyverseCustomerId,
  email,
  phone
}) {
  const existing = getAccountByCode(customerCode);
  if (existing) {
    if (email && String(email).trim()) {
      upsertAccount({
        customerCode,
        fullName: existing.full_name,
        email,
        phone,
        loyverseCustomerId
      });
    }
    if (loyverseCustomerId && !existing.loyverse_customer_id) {
      linkLoyverseCustomer(existing.id, loyverseCustomerId);
    }
    return getAccountById(existing.id);
  }
  upsertAccount({
    customerCode,
    fullName: fullName || customerCode,
    password: config.isProduction
      ? crypto.randomBytes(24).toString('base64url')
      : config.defaultPortalPassword,
    email,
    phone,
    loyverseCustomerId,
    active: true
  });
  return getAccountByCode(customerCode);
}

function linkLoyverseCustomer(accountId, loyverseCustomerId) {
  run(
    `UPDATE employee_accounts
     SET loyverse_customer_id = ?, updated_at = datetime('now')
     WHERE id = ?`,
    [loyverseCustomerId, accountId]
  );
}

function resetPassword(accountId, newPassword) {
  const account = getAccountById(accountId);
  if (!account) {
    const err = new Error('Cuenta no encontrada');
    err.status = 404;
    throw err;
  }
  const password = String(newPassword ?? (config.isProduction ? '' : config.defaultPortalPassword));
  if (password.length < config.minPasswordLength) {
    const err = new Error(`La contraseña debe tener al menos ${config.minPasswordLength} caracteres`);
    err.status = 400;
    throw err;
  }
  run(
    `UPDATE employee_accounts
     SET password_hash = ?, updated_at = datetime('now')
     WHERE id = ?`,
    [bcrypt.hashSync(password, 10), accountId]
  );
  return toPublicAccount(getAccountById(accountId));
}

module.exports = {
  getAccountByCode,
  getAccountByLogin,
  getAccountById,
  getBalanceSummary,
  toPublicAccount,
  updateProfile,
  listAccounts,
  listOrgFilters,
  syncOrgFromContpaqi,
  upsertAccount,
  verifyPassword,
  changePassword,
  touchLogin,
  listMovementsForCode,
  computeUsedBalance,
  ensureFromLoyverseCustomer,
  linkLoyverseCustomer,
  resetPassword
};
