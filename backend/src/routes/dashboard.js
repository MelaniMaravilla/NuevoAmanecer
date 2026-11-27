const express = require('express');
const { authenticate, requireStaff } = require('../middleware/auth');
const { queryOne, queryAll } = require('../db');
const settings = require('../services/settingsService');

const router = express.Router();

router.get('/', authenticate, requireStaff, (req, res) => {
  const cfg = settings.getPublicConnectionConfig();
  const lastSync = queryOne(
    `SELECT * FROM sync_runs ORDER BY id DESC LIMIT 1`
  );
  const stats = queryOne(`
    SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN status IN ('applied','pending_validation') THEN 1 ELSE 0 END) AS deductions,
      SUM(CASE WHEN status IN ('applied','pending_validation') THEN amount ELSE 0 END) AS total_amount,
      SUM(CASE WHEN status IN ('pending_validation','needs_intervention','needs_cancellation_review') THEN 1 ELSE 0 END) AS pending,
      SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END) AS errors,
      SUM(CASE WHEN status IN ('applied','pending_validation','error','duplicate') THEN 1 ELSE 0 END) AS detected
    FROM movements
  `);

  const recentErrors = queryAll(
    `SELECT id, loyverse_receipt_number, employee_code, amount, status, last_error, status_detail, created_at
     FROM movements
     WHERE status IN ('error','needs_intervention')
     ORDER BY id DESC LIMIT 8`
  );

  const pendingClaims = queryOne(
    `SELECT COUNT(*) AS n FROM refund_claims WHERE status = 'pending'`
  );
  const pendingCancellations = queryOne(
    `SELECT COUNT(*) AS n FROM cancellation_requests WHERE status = 'pending_authorization'`
  );

  let lastSyncAgoSec = null;
  if (lastSync?.started_at) {
    const t = new Date(lastSync.started_at).getTime();
    if (!Number.isNaN(t)) lastSyncAgoSec = Math.max(0, Math.round((Date.now() - t) / 1000));
  }

  res.json({
    connections: {
      loyverse: {
        configured: cfg.loyverse.tokenConfigured,
        ok: cfg.loyverse.lastTestOk,
        lastTestAt: cfg.loyverse.lastTestAt,
        message: cfg.loyverse.lastTestMessage,
        syncSeconds: cfg.loyverse.syncSeconds
      },
      contpaqi: {
        configured: Boolean(cfg.contpaqi.server && cfg.contpaqi.database && cfg.contpaqi.passwordConfigured),
        ok: cfg.contpaqi.lastTestOk,
        lastTestAt: cfg.contpaqi.lastTestAt,
        message: cfg.contpaqi.lastTestMessage,
        periodo: cfg.contpaqi.periodo,
        payrollCuts: cfg.contpaqi.payrollCuts,
        concepto: cfg.contpaqi.concepto
      }
    },
    lastSync,
    lastSyncAgoSec,
    inbox: {
      reclamosPendientes: Number(pendingClaims?.n || 0),
      cancelacionesPendientes: Number(pendingCancellations?.n || 0)
    },
    metrics: {
      ventasDetectadas: Number(stats?.detected || 0),
      deduccionesAplicadas: Number(stats?.deductions || 0),
      importeTotal: Number(stats?.total_amount || 0),
      pendientes: Number(stats?.pending || 0),
      errores: Number(stats?.errors || 0)
    },
    recentErrors
  });
});

module.exports = router;
