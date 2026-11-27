const express = require('express');
const jwt = require('jsonwebtoken');
const config = require('../config');
const { authenticate, requireEmployee } = require('../middleware/auth');
const accounts = require('../services/portalAccountService');
const { audit } = require('../utils/audit');
const loginThrottle = require('../middleware/loginThrottle');

const router = express.Router();

router.post('/login', (req, res) => {
  const { identifier, password } = req.body || {};
  if (!identifier || !password) {
    return res.status(400).json({ error: 'Número de empleado o correo y contraseña requeridos' });
  }
  const attempt = loginThrottle.check(identifier);
  if (attempt.blocked) return loginThrottle.sendBlocked(res);
  const account = accounts.getAccountByLogin(identifier);
  if (!account || !account.active || !accounts.verifyPassword(account, password)) {
    loginThrottle.failed(attempt.key);
    return res.status(401).json({ error: 'Número/correo o contraseña incorrectos' });
  }
  loginThrottle.succeeded(attempt.key);
  accounts.touchLogin(account.id);
  const token = jwt.sign(
    { sub: account.id, typ: 'employee', code: account.customer_code },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn }
  );
  audit(null, 'portal_login', 'employee_account', account.id, {
    customerCode: account.customer_code
  });
  return res.json({
    token,
    account: accounts.toPublicAccount(account)
  });
});

router.get('/me', authenticate, requireEmployee, (req, res) => {
  res.json({ account: accounts.toPublicAccount(req.employee) });
});

router.post('/change-password', authenticate, requireEmployee, (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    const updated = accounts.changePassword(req.employee.id, currentPassword, newPassword);
    audit(null, 'portal_change_password', 'employee_account', req.employee.id, null);
    res.json({ account: updated });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

module.exports = router;
