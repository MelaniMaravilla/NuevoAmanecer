const express = require('express');
const bcrypt = require('bcryptjs');
const { authenticate, requirePanel } = require('../middleware/auth');
const { queryAll, queryOne, run } = require('../db');
const { audit } = require('../utils/audit');
const config = require('../config');

const router = express.Router();
router.use(authenticate, requirePanel());

router.get('/', (req, res) => {
  const users = queryAll(
    `SELECT id, username, full_name, email, role, active, created_at, updated_at
     FROM users ORDER BY username`
  );
  res.json({ users });
});

router.post('/', (req, res) => {
  const { username, password, fullName, role, email } = req.body || {};
  if (!username || !password || !fullName || !role) {
    return res.status(400).json({ error: 'Datos incompletos' });
  }
  if (String(password).length < config.minPasswordLength) {
    return res.status(400).json({ error: `La contraseña debe tener al menos ${config.minPasswordLength} caracteres` });
  }
  if (!['admin', 'autorizador'].includes(role)) {
    return res.status(400).json({ error: 'Rol inválido' });
  }
  try {
    const hash = bcrypt.hashSync(password, 10);
    const emailVal = email != null && String(email).trim() ? String(email).trim() : null;
    const result = run(
      `INSERT INTO users (username, password_hash, full_name, email, role)
       VALUES (?, ?, ?, ?, ?)`,
      [username.trim(), hash, fullName.trim(), emailVal, role]
    );
    audit(req.user.id, 'user_create', 'user', Number(result.lastInsertRowid), { username, role });
    const user = queryOne(
      `SELECT id, username, full_name, email, role, active, created_at FROM users WHERE id = ?`,
      [Number(result.lastInsertRowid)]
    );
    res.status(201).json({ user });
  } catch (err) {
    res.status(400).json({ error: err.message.includes('UNIQUE') ? 'Usuario ya existe' : err.message });
  }
});

router.patch('/:id', (req, res) => {
  const id = Number(req.params.id);
  const user = queryOne('SELECT * FROM users WHERE id = ?', [id]);
  if (!user) return res.status(404).json({ error: 'No encontrado' });

  const { fullName, role, active, password, email } = req.body || {};
  if (password != null && String(password) && String(password).length < config.minPasswordLength) {
    return res.status(400).json({ error: `La contraseña debe tener al menos ${config.minPasswordLength} caracteres` });
  }
  const nextRole = role || user.role;
  if (!['admin', 'autorizador'].includes(nextRole)) {
    return res.status(400).json({ error: 'Rol inválido' });
  }

  const hash = password ? bcrypt.hashSync(password, 10) : user.password_hash;
  let nextEmail = user.email;
  if (email !== undefined) {
    nextEmail = email != null && String(email).trim() ? String(email).trim() : null;
  }

  run(
    `UPDATE users SET
      full_name = ?,
      email = ?,
      role = ?,
      active = ?,
      password_hash = ?,
      updated_at = datetime('now')
     WHERE id = ?`,
    [
      fullName || user.full_name,
      nextEmail,
      nextRole,
      active == null ? user.active : active ? 1 : 0,
      hash,
      id
    ]
  );
  audit(req.user.id, 'user_update', 'user', id, { role: nextRole, active, email: nextEmail });
  const updated = queryOne(
    `SELECT id, username, full_name, email, role, active, created_at, updated_at FROM users WHERE id = ?`,
    [id]
  );
  res.json({ user: updated });
});

module.exports = router;
