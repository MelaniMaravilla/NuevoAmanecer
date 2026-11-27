const express = require('express');
const { authenticate, requireStaff, requirePanel, PANEL_ROLES } = require('../middleware/auth');
const { queryAll, queryOne } = require('../db');
const { processReceipt } = require('../services/syncEngine');
const { run } = require('../db');

const router = express.Router();
router.use(authenticate, requireStaff);

router.get('/', (req, res) => {
  const { from, to, employee, periodo, status, q } = req.query;
  const where = [];
  const params = [];

  if (from) {
    where.push('date(receipt_created_at) >= date(?)');
    params.push(from);
  }
  if (to) {
    where.push('date(receipt_created_at) <= date(?)');
    params.push(to);
  }
  if (employee) {
    where.push('(employee_code LIKE ? OR employee_name LIKE ?)');
    params.push(`%${employee}%`, `%${employee}%`);
  }
  if (periodo) {
    where.push('periodo_id = ?');
    params.push(Number(periodo));
  }
  if (status) {
    where.push('status = ?');
    params.push(status);
  }
  if (q) {
    where.push('(loyverse_receipt_number LIKE ? OR customer_code LIKE ?)');
    params.push(`%${q}%`, `%${q}%`);
  }

  const rows = queryAll(
    `SELECT id, loyverse_receipt_number, receipt_created_at, employee_code, employee_name,
            customer_code, amount, concepto_descripcion, periodo_numero, periodo_ejercicio,
            status, status_detail, contpaqi_write_mode, retry_count, created_at, updated_at
     FROM movements
     ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY COALESCE(receipt_created_at, created_at) DESC
     LIMIT 500`,
    params
  );
  res.json({ movements: rows });
});

router.get('/:id', (req, res) => {
  const row = queryOne('SELECT * FROM movements WHERE id = ?', [Number(req.params.id)]);
  if (!row) return res.status(404).json({ error: 'No encontrado' });
  // Raw solo para personal del panel (admin / autorizador)
  if (!PANEL_ROLES.includes(req.user.role)) {
    delete row.raw_receipt_json;
  }
  res.json({ movement: row });
});

router.post('/:id/retry', requirePanel(), async (req, res) => {
  const mov = queryOne('SELECT * FROM movements WHERE id = ?', [Number(req.params.id)]);
  if (!mov) return res.status(404).json({ error: 'No encontrado' });
  if (!['error', 'needs_intervention'].includes(mov.status)) {
    return res.status(400).json({ error: 'Solo se pueden reintentar movimientos en error' });
  }
  if (!mov.raw_receipt_json) {
    return res.status(400).json({ error: 'Sin payload de recibo para reintentar' });
  }
  try {
    const receipt = JSON.parse(mov.raw_receipt_json);
    const counters = {
      receiptsProcessed: 0,
      deductionsCreated: 0,
      errors: 0,
      duplicates: 0
    };
    run(`UPDATE movements SET status = 'retrying', updated_at = datetime('now') WHERE id = ?`, [mov.id]);
    await processReceipt(receipt, null, counters);
    run(
      `UPDATE movements SET status = 'superseded', updated_at = datetime('now')
       WHERE id = ? AND status = 'retrying'`,
      [mov.id]
    );
    res.json({ ok: true, counters });
  } catch (err) {
    run(
      `UPDATE movements SET status = 'error', last_error = ?, retry_count = retry_count + 1, updated_at = datetime('now') WHERE id = ?`,
      [err.message, mov.id]
    );
    res.status(400).json({ error: err.message });
  }
});

module.exports = router;
