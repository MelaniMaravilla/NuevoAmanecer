const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const os = require('os');

process.env.APP_DB_PATH = path.join(os.tmpdir(), `na-loyverse-portal-${Date.now()}.sqlite`);
process.env.ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
process.env.JWT_SECRET = 'test-secret';
process.env.DEFAULT_PORTAL_PASSWORD = '1234';
process.env.ENABLE_CONTPAQI_DIRECT_WRITE = 'false';

const { getDb, queryOne, queryAll } = require('../db');
const portalAccounts = require('../services/portalAccountService');
const { simulateLoyverseSale, processReceipt, idempotencyKey } = require('../services/syncEngine');
const { listClaimsForAccount, createClaim } = require('../services/refundClaimService');
const settings = require('../services/settingsService');
const { payrollCutForDate } = require('../services/syncEngine');

describe('Flujo Loyverse → portal usuario', () => {
  before(() => {
    getDb();
  });

  it('venta simulada crea movimiento en la cuenta del comprador (no cajero)', async () => {
    const result = await simulateLoyverseSale({
      customerCode: 'E001',
      customerName: 'Ana García López',
      amount: 75.5,
      receiptNumber: 'R-TEST-SALE-1'
    });

    assert.equal(result.deductionsCreated >= 1, true);

    const mov = queryOne(
      `SELECT * FROM movements WHERE loyverse_receipt_number = 'R-TEST-SALE-1'`
    );
    assert.ok(mov);
    assert.equal(mov.customer_code, 'E001');
    assert.equal(mov.employee_code, 'E001');
    assert.equal(mov.employee_cashier_id, 'cashier_sim_not_used');
    assert.equal(mov.amount, 75.5);
    assert.equal(['pending_validation', 'applied'].includes(mov.status), true);

    const account = portalAccounts.getAccountByCode('E001');
    assert.ok(account);
    const balance = portalAccounts.getBalanceSummary(account);
    assert.equal(balance.used >= 75.5, true);

    const history = portalAccounts.listMovementsForCode('E001');
    assert.equal(history.some((h) => h.loyverse_receipt_number === 'R-TEST-SALE-1'), true);
  });

  it('no duplica la misma venta Loyverse', async () => {
    await simulateLoyverseSale({
      customerCode: 'E001',
      amount: 20,
      receiptNumber: 'R-TEST-DUP'
    });
    const second = await simulateLoyverseSale({
      customerCode: 'E001',
      amount: 20,
      receiptNumber: 'R-TEST-DUP'
    });
    assert.equal(second.duplicates >= 1, true);
    const rows = queryAll(
      `SELECT id, status FROM movements WHERE loyverse_receipt_number = 'R-TEST-DUP'`
    );
    const active = rows.filter((r) => ['applied', 'pending_validation'].includes(r.status));
    assert.equal(active.length, 1);
  });

  it('auto-crea cuenta portal si el código Loyverse no existía', async () => {
    assert.equal(portalAccounts.getAccountByCode('E999') == null, true);
    await simulateLoyverseSale({
      customerCode: 'E999',
      customerName: 'Nuevo Cliente Loyverse',
      amount: 40,
      receiptNumber: 'R-TEST-AUTO'
    });
    const account = portalAccounts.getAccountByCode('E999');
    assert.ok(account);
    assert.equal(account.full_name, 'Nuevo Cliente Loyverse');
    assert.equal(portalAccounts.getBalanceSummary(account).used >= 40, true);
  });

  it('registra venta aunque CONTPAQi no esté configurado', async () => {
    const result = await simulateLoyverseSale({
      customerCode: 'E002',
      customerName: 'Carlos',
      amount: 15,
      receiptNumber: 'R-TEST-NO-CONTPAQI'
    });
    assert.equal(result.deductionsCreated >= 1, true);
    const mov = queryOne(
      `SELECT status, contpaqi_write_mode FROM movements WHERE loyverse_receipt_number = 'R-TEST-NO-CONTPAQI'`
    );
    assert.equal(mov.status, 'pending_validation');
    assert.ok(mov.contpaqi_write_mode);
  });

  it('usuario puede reclamar un movimiento propio', async () => {
    await simulateLoyverseSale({
      customerCode: 'E001',
      amount: 12,
      receiptNumber: 'R-TEST-CLAIM'
    });
    const mov = queryOne(`SELECT * FROM movements WHERE loyverse_receipt_number = 'R-TEST-CLAIM'`);
    const account = portalAccounts.getAccountByCode('E001');
    const claim = createClaim({
      account,
      movementId: mov.id,
      reason: 'No reconozco esta compra',
      claimType: 'unrecognized'
    });
    assert.equal(claim.status, 'pending');
    const list = listClaimsForAccount(account.id);
    assert.equal(list.some((c) => c.id === claim.id), true);
  });

  it('idempotency key incluye folio y updated_at', () => {
    assert.equal(
      idempotencyKey({ receipt_number: 'A', updated_at: 't1' }),
      'loyverse:A:t1'
    );
  });

  it('permite iniciar sesión por código o correo y cambiar la contraseña', () => {
    const account = portalAccounts.upsertAccount({
      customerCode: 'E003',
      fullName: 'María López',
      email: 'Maria.Lopez@example.com',
      password: 'inicio123'
    });
    const sameCodeDifferentCase = portalAccounts.upsertAccount({
      customerCode: 'e003',
      fullName: 'María López'
    });
    assert.equal(sameCodeDifferentCase.id, account.id);
    assert.throws(
      () => portalAccounts.upsertAccount({
        customerCode: 'E004',
        fullName: 'Otra persona',
        email: 'maria.lopez@example.com',
        password: 'inicio123'
      }),
      { status: 409 }
    );
    const storedHash = portalAccounts.getAccountByCode('E003').password_hash;
    assert.throws(
      () => portalAccounts.upsertAccount({ customerCode: 'E003', fullName: 'María López', password: 'abc' }),
      { status: 400 }
    );

    assert.equal(portalAccounts.getAccountByLogin('e003').id, account.id);
    assert.equal(portalAccounts.getAccountByLogin('MARIA.LOPEZ@EXAMPLE.COM').id, account.id);
    assert.equal(portalAccounts.verifyPassword(portalAccounts.getAccountById(account.id), 'inicio123'), true);
    assert.throws(
      () => portalAccounts.changePassword(account.id, 'incorrecta', 'nuevaPass123'),
      { status: 401 }
    );
    assert.throws(
      () => portalAccounts.changePassword(account.id, 'inicio123', 'corta'),
      { status: 400 }
    );
    portalAccounts.changePassword(account.id, 'inicio123', 'nuevaPass123');
    portalAccounts.upsertAccount({
      customerCode: 'E003',
      fullName: 'María López Actualizada',
      email: 'Maria.Lopez@example.com'
    });
    const updated = portalAccounts.getAccountById(account.id);
    assert.equal(portalAccounts.verifyPassword(updated, 'nuevaPass123'), true);
    assert.equal(updated.full_name, 'María López Actualizada');
    assert.notEqual(updated.password_hash, storedHash);
    assert.deepEqual(Object.keys(portalAccounts.toPublicAccount(updated).balance), ['used']);
    assert.equal('password_hash' in portalAccounts.toPublicAccount(updated), false);
  });

  it('usa los cortes predeterminados y asigna cada fecha a un solo corte', () => {
    const cuts = settings.getPayrollCuts();
    assert.deepEqual(cuts.map(({ startDay, endDay }) => [startDay, endDay]), [[9, 20], [21, 8]]);
    assert.equal(payrollCutForDate('2026-01-08', cuts).key, 'second');
    assert.equal(payrollCutForDate('2026-01-09', cuts).key, 'first');
    assert.equal(payrollCutForDate('2026-01-20', cuts).key, 'first');
    assert.equal(payrollCutForDate('2026-01-21', cuts).key, 'second');
    assert.equal(payrollCutForDate('2026-02-31', cuts), null);
  });

  it('rechaza cortes con días solapados o sin asignar y persiste un rango válido', () => {
    const defaults = settings.getPayrollCuts();
    assert.throws(
      () => settings.updatePayrollCuts([
        { ...defaults[0], startDay: 10, endDay: 21 },
        { ...defaults[1], startDay: 21, endDay: 9 }
      ]),
      { status: 400 }
    );
    assert.throws(
      () => settings.updatePayrollCuts([
        { ...defaults[0], startDay: 10, endDay: 19 },
        { ...defaults[1], startDay: 21, endDay: 9 }
      ]),
      { status: 400 }
    );

    const saved = settings.updatePayrollCuts([
      { ...defaults[0], startDay: 10, endDay: 19 },
      { ...defaults[1], startDay: 20, endDay: 9, period: { id: 12, numero: 4, ejercicio: 2026 } }
    ]);
    assert.deepEqual(settings.getPayrollCuts(), saved);
    assert.equal(saved[1].period.id, 12);
    assert.equal(payrollCutForDate('2026-04-20', saved).key, 'second');
  });
});

process.on('exit', () => {
  try {
    fs.unlinkSync(process.env.APP_DB_PATH);
  } catch {
    // ignore
  }
});
