const jwt = require('jsonwebtoken');
const config = require('../config');
const { queryOne } = require('../db');

function authenticate(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) {
    return res.status(401).json({ error: 'No autenticado' });
  }
  try {
    const payload = jwt.verify(token, config.jwtSecret);

    if (payload.typ === 'employee') {
      const account = queryOne(
        `SELECT id, customer_code, full_name, email, phone, active,
                loyverse_customer_id, departamento, puesto,
                birth_date, gender, last_login_at, created_at, updated_at
         FROM employee_accounts WHERE id = ?`,
        [payload.sub]
      );
      if (!account || !account.active) {
        return res.status(401).json({ error: 'Cuenta inválida o inactiva' });
      }
      req.employee = account;
      req.authType = 'employee';
      return next();
    }

    const user = queryOne(
      'SELECT id, username, full_name, role, active FROM users WHERE id = ?',
      [payload.sub]
    );
    if (!user || !user.active) {
      return res.status(401).json({ error: 'Usuario inválido o inactivo' });
    }
    req.user = user;
    req.authType = 'staff';
    return next();
  } catch {
    return res.status(401).json({ error: 'Token inválido o expirado' });
  }
}

function requireStaff(req, res, next) {
  if (req.authType !== 'staff' || !req.user) {
    return res.status(403).json({ error: 'Solo personal administrativo' });
  }
  return next();
}

function requireEmployee(req, res, next) {
  if (req.authType !== 'employee' || !req.employee) {
    return res.status(403).json({ error: 'Solo cuentas de empleado/cliente' });
  }
  return next();
}

/** Roles con acceso completo al panel (admin y autorizador equivalen en el panel). */
const PANEL_ROLES = ['admin', 'autorizador'];

function requireRoles(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Permiso insuficiente' });
    }
    return next();
  };
}

/** Atajo: admin o autorizador (mismo acceso al panel). */
function requirePanel(...extra) {
  const roles = extra.length ? [...new Set([...PANEL_ROLES, ...extra])] : PANEL_ROLES;
  return requireRoles(...roles);
}

module.exports = {
  authenticate,
  requireRoles,
  requireStaff,
  requireEmployee,
  requirePanel,
  PANEL_ROLES
};
