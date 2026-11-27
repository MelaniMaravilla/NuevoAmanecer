const express = require('express');
const fs = require('fs');
const path = require('path');
const config = require('../config');
const { authenticate, requireStaff, requirePanel, requireRoles } = require('../middleware/auth');
const { queryOne, queryAll, closeDb } = require('../db');
const settings = require('../services/settingsService');
const syncEngine = require('../services/syncEngine');
const scheduler = require('../services/scheduler');
const { audit } = require('../utils/audit');

const router = express.Router();
let apiServer = null;
router.use(authenticate, requireStaff, requirePanel());

function connectionState(configured, lastTestAt, lastTestOk, message) {
  if (!configured) return { state: 'not_configured', lastTestAt: null, message: 'Falta completar la conexión.' };
  if (!lastTestAt) return { state: 'not_tested', lastTestAt: null, message: 'Aún no se ha ejecutado una prueba desde Configuración.' };
  if (!lastTestOk) return { state: 'error', lastTestAt, message: message || 'La última prueba reportó un error.' };
  const ageMs = Date.now() - new Date(lastTestAt).getTime();
  return {
    state: ageMs > 24 * 60 * 60 * 1000 ? 'stale' : 'ok',
    lastTestAt,
    message: ageMs > 24 * 60 * 60 * 1000
      ? 'La última prueba fue hace más de 24 horas; vuelve a probar si el problema continúa.'
      : 'La última prueba terminó correctamente.'
  };
}

function classifyIncident(code) {
  if (['MISSING_CUSTOMER_CODE', 'EMPLOYEE_NOT_FOUND_CONTPAQI', 'EMPLOYEE_INACTIVE', 'SKIP_PAYMENT_TYPE',
    'PERIOD_ISSUE', 'PERIOD_CHECK_ERROR', 'CONCEPTO_MISSING', 'PORTAL_ACCOUNT_AUTO_CREATED'].includes(code)) {
    return 'revisar_configuracion_o_mapeo';
  }
  if (code === 'REFUND_DETECTED') return 'requiere_revision_y_autorizacion';
  if (['CONTPAQI_UNAVAILABLE', 'CUSTOMER_FETCH_ERROR', 'LOYVERSE_UNAVAILABLE', 'WRITE_ERROR_PORTAL_KEPT'].includes(code)) {
    return 'conexion_o_sistema_externo';
  }
  return 'revisar_detalle';
}

router.get('/status', (req, res) => {
  const raw = settings.getConnectionConfig();
  const publicConfig = settings.getPublicConnectionConfig();
  const latestSyncRow = queryOne(
    `SELECT id, trigger_type, started_at, finished_at, duration_ms, result,
            receipts_fetched, receipts_processed, deductions_created,
            errors_count, retries_count
     FROM sync_runs ORDER BY id DESC LIMIT 1`
  );
  const syncActive = syncEngine.getSyncState().inProgress;
  const latestSync = latestSyncRow?.result === 'running' && !syncActive &&
    Date.now() - new Date(latestSyncRow.started_at).getTime() > 5 * 60 * 1000
    ? { ...latestSyncRow, result: 'interrupted' }
    : latestSyncRow;
  const incidents = queryAll(
    `SELECT id, sync_run_id, movement_id, loyverse_receipt_number,
            severity, code, message, created_at
     FROM sync_incidents
     WHERE created_at >= datetime('now', '-7 days')
     ORDER BY id DESC LIMIT 10`
  ).map((item) => ({ ...item, category: classifyIncident(item.code) }));
  let databaseSizeBytes = null;
  try { databaseSizeBytes = fs.statSync(config.dbPath).size; } catch { /* se informa como no disponible */ }

  const cuts = settings.getPayrollCuts();
  const checks = [
    { key: 'payment_type', label: 'Tipo de pago de nómina', state: raw?.loyverse_payment_type_id ? 'ready' : 'attention', help: 'Sin esto, la aplicación usa el cobro total; configura el tipo correcto antes de ventas reales.' },
    { key: 'employee_mapping', label: 'Mapeo de colaborador', state: 'per_sale', help: 'Se valida por venta: customer_code de Loyverse debe coincidir con el código de CONTPAQi.' },
    { key: 'payroll_concept', label: 'Concepto de descuento', state: raw?.concepto_id ? 'ready' : 'attention', help: 'Selecciona el concepto de nómina que corresponde al consumo.' },
    { key: 'payroll_periods', label: 'Periodos de los cortes', state: cuts.length === 2 && cuts.every((cut) => cut.period?.id) ? 'ready' : 'attention', help: 'Asigna a cada corte un periodo abierto de CONTPAQi.' }
  ];

  res.json({
    service: {
      state: 'available',
      version: require('../../package.json').version,
      node: process.version,
      uptimeSeconds: Math.floor(process.uptime()),
      restartEnabled: config.apiRestartEnabled && req.user.role === 'admin',
      restartConfigured: config.apiRestartEnabled,
      restartReason: !config.apiRestartEnabled
        ? 'Disponible cuando el servicio de Windows tenga reinicio automático confirmado.'
        : req.user.role !== 'admin'
          ? 'Solo una cuenta administradora puede reiniciar la API.'
          : syncActive
            ? 'Espera a que termine la sincronización.'
            : '',
      databaseSizeBytes
    },
    sync: {
      scheduler: scheduler.getSchedulerState(),
      inProgress: syncEngine.getSyncState().inProgress,
      latest: latestSync || null
    },
    connections: {
      loyverse: connectionState(
        Boolean(publicConfig.loyverse.tokenConfigured),
        publicConfig.loyverse.lastTestAt,
        publicConfig.loyverse.lastTestOk,
        publicConfig.loyverse.lastTestMessage
      ),
      contpaqi: connectionState(
        Boolean(raw?.sql_server && raw?.sql_user && raw?.sql_database),
        publicConfig.contpaqi.lastTestAt,
        publicConfig.contpaqi.lastTestOk,
        publicConfig.contpaqi.lastTestMessage
      )
    },
    checks,
    incidents
  });
});

router.post('/restart', requireRoles('admin'), (req, res) => {
  if (!config.apiRestartEnabled) {
    return res.status(409).json({ error: 'Reinicio desde el panel no habilitado. La API debe estar instalada como servicio con recuperación automática.' });
  }
  if (!apiServer) {
    return res.status(409).json({ error: 'La instancia HTTP no está disponible; reinicio cancelado.' });
  }

  scheduler.stopScheduler();
  if (syncEngine.getSyncState().inProgress) {
    scheduler.refreshScheduler();
    return res.status(409).json({ error: 'Hay una sincronización en curso. Espera a que termine antes de reiniciar.' });
  }

  audit(req.user.id, 'api_restart_requested', 'api', null, { requestedAt: new Date().toISOString() });
  res.json({ ok: true, message: 'Reinicio solicitado. La API volverá a estar disponible en unos segundos.' });
  setTimeout(() => {
    apiServer.close(() => {
      try { closeDb(); } finally { process.exit(0); }
    });
  }, 700);
});

function attachServer(server) { apiServer = server; }

module.exports = { router, attachServer };
