const express = require('express');
const { authenticate, requireStaff, requirePanel } = require('../middleware/auth');
const settings = require('../services/settingsService');
const loyverse = require('../services/loyverseService');
const contpaqi = require('../services/contpaqiService');
const { audit } = require('../utils/audit');
const { refreshScheduler } = require('../services/scheduler');

const router = express.Router();

router.use(authenticate, requireStaff);

router.get('/', requirePanel(), (req, res) => {
  res.json(settings.getPublicConnectionConfig());
});

router.put('/loyverse', requirePanel(), (req, res) => {
  const { token, syncMinutes, syncSeconds, paymentTypeId, paymentTypeName, clearPaymentType } =
    req.body || {};
  const updated = settings.updateLoyverseConfig({
    token,
    syncMinutes,
    syncSeconds,
    paymentTypeId,
    paymentTypeName,
    clearPaymentType
  });
  refreshScheduler();
  audit(req.user.id, 'config_loyverse_update', 'connection_config', 1, {
    syncMinutes,
    syncSeconds,
    tokenUpdated: Boolean(token && !String(token).includes('*')),
    paymentTypeId: updated.loyverse?.paymentType?.id || null
  });
  res.json(updated);
});

router.get('/loyverse/payment-types', requirePanel(), async (req, res) => {
  try {
    const data = await loyverse.listPaymentTypes();
    res.json(data);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/loyverse/test', requirePanel(), async (req, res) => {
  const result = await loyverse.testConnection();
  res.json(result);
});

router.post('/loyverse/webhook', requirePanel(), async (req, res) => {
  const result = await loyverse.ensureWebhook();
  res.json(result);
});

router.put('/contpaqi', requirePanel(), (req, res) => {
  const body = req.body || {};
  const updated = settings.updateContpaqiConfig({
    server: body.server,
    instance: body.instance,
    user: body.user,
    password: body.password,
    database: body.database,
    encrypt: body.encrypt,
    trustServerCertificate: body.trustServerCertificate,
    conceptoId: body.conceptoId,
    conceptoNumero: body.conceptoNumero,
    conceptoDescripcion: body.conceptoDescripcion
  });
  audit(req.user.id, 'config_contpaqi_update', 'connection_config', 1, {
    server: body.server,
    database: body.database,
    conceptoId: body.conceptoId,
    passwordUpdated: Boolean(body.password && !String(body.password).includes('*'))
  });
  res.json(updated);
});

router.put('/payroll-cuts', requirePanel(), (req, res) => {
  try {
    const payrollCuts = settings.updatePayrollCuts(req.body?.cuts);
    audit(req.user.id, 'config_payroll_cuts_update', 'app_settings', 'payroll_cuts', payrollCuts);
    res.json({ ...settings.getPublicConnectionConfig(), payrollCuts });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

router.post('/contpaqi/test', requirePanel(), async (req, res) => {
  const result = await contpaqi.testConnection(req.body || {});
  res.json(result);
});

router.get('/contpaqi/databases', requirePanel(), async (req, res) => {
  try {
    const data = await contpaqi.listDatabases();
    res.json(data);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/contpaqi/concepts', requirePanel(), async (req, res) => {
  try {
    const concepts = await contpaqi.listDeductionConcepts();
    res.json({ concepts });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/contpaqi/periods', requirePanel(), async (req, res) => {
  try {
    const periods = await contpaqi.listOpenPeriods();
    res.json({ periods });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/contpaqi/period/validate', requirePanel(), async (req, res) => {
  try {
    const result = req.query.periodId
      ? await contpaqi.validatePeriodOpen(Number(req.query.periodId))
      : await contpaqi.validateConfiguredPayrollCuts();
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

module.exports = router;
