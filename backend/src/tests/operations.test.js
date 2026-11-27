const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const path = require('path');

process.env.APP_DB_PATH = path.join(os.tmpdir(), `na-operations-${Date.now()}.sqlite`);
process.env.ENCRYPTION_KEY = 'abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789';
process.env.JWT_SECRET = 'operations-tests-only-secret';
process.env.API_RESTART_ENABLED = 'false';

const { getDb } = require('../db');
const operations = require('../routes/operations');
const loginThrottle = require('../middleware/loginThrottle');

function routeHandler(method, routePath) {
  const layer = operations.router.stack.find((item) => item.route?.path === routePath && item.route.methods[method]);
  assert.ok(layer, `route ${method.toUpperCase()} ${routePath} exists`);
  return layer.route.stack.at(-1).handle;
}

describe('Estado y controles operativos', () => {
  before(() => getDb());

  it('expone diagnóstico del servicio y señala integraciones sin configurar', () => {
    const handler = routeHandler('get', '/status');
    const res = {
      statusCode: 200,
      status(code) { this.statusCode = code; return this; },
      json(body) { this.body = body; return this; }
    };

    handler({ user: { id: 1, role: 'admin' } }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.service.state, 'available');
    assert.equal(res.body.connections.loyverse.state, 'not_configured');
    assert.equal(res.body.connections.contpaqi.state, 'not_configured');
    assert.equal(res.body.checks.find((check) => check.key === 'employee_mapping').state, 'per_sale');
    assert.equal(res.body.service.restartEnabled, false);
  });

  it('rechaza el reinicio si no se habilitó un supervisor con recuperación automática', () => {
    const handler = routeHandler('post', '/restart');
    const res = {
      statusCode: 200,
      status(code) { this.statusCode = code; return this; },
      json(body) { this.body = body; return this; }
    };

    handler({ user: { id: 1, role: 'admin' } }, res);

    assert.equal(res.statusCode, 409);
    assert.match(res.body.error, /servicio con recuperación automática/i);
  });

  it('bloquea el identificador después de ocho intentos fallidos', () => {
    const identifier = `rate-limit-${Date.now()}`;
    for (let i = 0; i < 8; i += 1) {
      const attempt = loginThrottle.check(identifier);
      assert.equal(attempt.blocked, false);
      loginThrottle.failed(attempt.key);
    }
    assert.equal(loginThrottle.check(identifier).blocked, true);
  });
});
