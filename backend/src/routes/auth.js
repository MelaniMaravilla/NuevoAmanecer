const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { queryOne } = require('../db');
const config = require('../config');
const { authenticate, requireStaff } = require('../middleware/auth');
const { audit } = require('../utils/audit');
const loginThrottle = require('../middleware/loginThrottle');

const router = express.Router();

router.post('/login', (req, res) => {
  const username = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '');
  if (!username || !password) {
    return res.status(400).json({ error: 'Usuario y contraseña requeridos' });
  }
  const attempt = loginThrottle.check(username);
  if (attempt.blocked) return loginThrottle.sendBlocked(res);
  const user = queryOne(
    'SELECT * FROM users WHERE lower(username) = lower(?)',
    [username]
  );
  if (!user || !user.active || !bcrypt.compareSync(password, user.password_hash)) {
    loginThrottle.failed(attempt.key);
    return res.status(401).json({ error: 'Credenciales inválidas' });
  }
  loginThrottle.succeeded(attempt.key);
  const token = jwt.sign(
    { sub: user.id, role: user.role, username: user.username },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn }
  );
  audit(user.id, 'login', 'user', user.id, null);
  return res.json({
    token,
    user: {
      id: user.id,
      username: user.username,
      fullName: user.full_name,
      role: user.role
    }
  });
});

router.get('/me', authenticate, requireStaff, (req, res) => {
  res.json({
    id: req.user.id,
    username: req.user.username,
    fullName: req.user.full_name,
    role: req.user.role
  });
});

module.exports = router;
