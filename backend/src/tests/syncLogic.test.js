const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const os = require('os');

process.env.APP_DB_PATH = path.join(os.tmpdir(), `na-test-${Date.now()}.sqlite`);
process.env.ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
process.env.JWT_SECRET = 'test-secret';

const { getDb, queryOne, run } = require('../db');
const loyverse = require('../services/loyverseService');
const { idempotencyKey } = require('../services/syncEngine');
const cancellationService = require('../services/cancellationService');
const bcrypt = require('bcryptjs');

describe('Lógica de sincronización y cancelaciones', () => {
  getDb();

  it('calcula importe cobrado desde payments', () => {
    const amount = loyverse.getCollectedAmount({
      total_money: 100,
      payments: [{ payment_amount: 40 }, { payment_amount: 35 }]
    });
    assert.equal(amount, 75);
  });

  it('acepta money_amount de Loyverse (API real)', () => {
    const amount = loyverse.getCollectedAmount({
      total_money: 20,
      payments: [{ money_amount: 20, payment_type_id: 'x', name: 'Descuento Nomina' }]
    });
    assert.equal(amount, 20);
    assert.equal(
      loyverse.isValidChargedSale({
        customer_id: 'c1',
        total_money: 20,
        payments: [{ money_amount: 20 }]
      }),
      true
    );
  });

  it('empareja tipo de pago ignorando acentos y usa total si payment viene vacío', () => {
    const receipt = {
      customer_id: 'c1',
      total_money: 35,
      payments: [{ payment_type_id: 'pt1', name: 'Descuento Nómina', money_amount: 0 }]
    };
    const pay = loyverse.getPayrollDeductionAmount(receipt, {
      id: 'pt1',
      name: 'Descuento Nomina'
    });
    assert.equal(pay.matchedPayments, 1);
    assert.equal(pay.amount, 35);
    assert.match(loyverse.describeInvalidSale({ total_money: 10 }), /cliente/i);
  });

  it('detecta devoluciones', () => {
    assert.equal(loyverse.isRefundOrCancellation({ receipt_type: 'REFUND' }), true);
    assert.equal(loyverse.isValidChargedSale({
      customer_id: 'c1',
      total_money: 50,
      payments: [{ payment_amount: 50 }]
    }), true);
    assert.equal(loyverse.isValidChargedSale({ total_money: 50 }), false);
  });

  it('genera clave idempotente estable', () => {
    const key = idempotencyKey({ receipt_number: 'R-1', updated_at: '2026-01-01T00:00:00Z' });
    assert.equal(key, 'loyverse:R-1:2026-01-01T00:00:00Z');
  });

  it('evita duplicar movimientos por idempotency_key', () => {
    run(
      `INSERT INTO movements (
        loyverse_receipt_number, amount, status, idempotency_key
      ) VALUES ('R-DUP', 10, 'pending_validation', 'loyverse:R-DUP:1')`
    );
    assert.throws(() => {
      run(
        `INSERT INTO movements (
          loyverse_receipt_number, amount, status, idempotency_key
        ) VALUES ('R-DUP', 10, 'pending_validation', 'loyverse:R-DUP:1')`
      );
    });
  });

  it('flujo de cancelación requiere autorizador distinto', async () => {
    const hash = bcrypt.hashSync('x', 4);
    run(`INSERT INTO users (username, password_hash, full_name, role) VALUES ('ad1', ?, 'Ad', 'admin')`, [hash]);
    run(`INSERT INTO users (username, password_hash, full_name, role) VALUES ('au1', ?, 'Au', 'autorizador')`, [hash]);
    const ad = queryOne(`SELECT * FROM users WHERE username = 'ad1'`);
    const au = queryOne(`SELECT * FROM users WHERE username = 'au1'`);

    run(
      `INSERT INTO movements (
        loyverse_receipt_number, amount, status, idempotency_key, employee_code
      ) VALUES ('R-CAN', 25, 'pending_validation', 'loyverse:R-CAN:1', 'E001')`
    );
    const mov = queryOne(`SELECT * FROM movements WHERE loyverse_receipt_number = 'R-CAN'`);

    const req = cancellationService.requestCancellation({
      movementId: mov.id,
      reason: 'Error de captura',
      user: ad
    });
    assert.equal(req.status, 'pending_authorization');

    await assert.rejects(
      () =>
        cancellationService.decideCancellation({
          requestId: req.id,
          approve: true,
          user: ad,
          note: 'no'
        }),
      /distinto al solicitante/
    );

    const decided = await cancellationService.decideCancellation({
      requestId: req.id,
      approve: true,
      user: au,
      note: 'ok'
    });
    assert.equal(decided.status, 'executed');
    const movAfter = queryOne('SELECT status FROM movements WHERE id = ?', [mov.id]);
    assert.equal(movAfter.status, 'cancelled');
  });

  it('no inventa escritura CONTPAQi cuando el flag está apagado', async () => {
    const contpaqi = require('../services/contpaqiService');
    const result = await contpaqi.tryInsertDeduction(
      contpaqi.buildNom10008Payload({
        periodoId: 1,
        employeeId: 2,
        conceptoId: 3,
        amount: 99
      })
    );
    assert.equal(result.written, false);
    assert.equal(result.mode, 'prepared_only');
  });
});

process.on('exit', () => {
  try {
    fs.unlinkSync(process.env.APP_DB_PATH);
  } catch {
    // ignore
  }
});
