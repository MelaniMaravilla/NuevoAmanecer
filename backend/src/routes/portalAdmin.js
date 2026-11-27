const express = require('express');
const config = require('../config');
const { authenticate, requireStaff, requirePanel } = require('../middleware/auth');
const accounts = require('../services/portalAccountService');
const claims = require('../services/refundClaimService');
const { audit } = require('../utils/audit');
const loyverse = require('../services/loyverseService');
const contpaqi = require('../services/contpaqiService');

const router = express.Router();
router.use(authenticate, requireStaff);

router.get('/accounts', requirePanel(), (req, res) => {
  const list = accounts.listAccounts({
    q: req.query.q,
    departamento: req.query.departamento,
    puesto: req.query.puesto
  });
  res.json({ accounts: list, filters: accounts.listOrgFilters() });
});

router.post('/accounts/sync-org', requirePanel(), async (req, res) => {
  try {
    const employees = await contpaqi.listEmployeesOrg();
    const result = accounts.syncOrgFromContpaqi(employees);
    audit(req.user.id, 'portal_accounts_sync_org', 'employee_account', null, result);
    res.json({
      ok: true,
      message: `Depto/puesto actualizados: ${result.matched} coincidencias de ${result.portalAccounts} cuentas.`,
      ...result
    });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

router.post('/accounts', requirePanel(), (req, res) => {
  try {
    const body = req.body || {};
    const account = accounts.upsertAccount({
      customerCode: body.customerCode,
      fullName: body.fullName,
      password: body.password,
      email: body.email,
      phone: body.phone,
      loyverseCustomerId: body.loyverseCustomerId,
      active: body.active
    });
    audit(req.user.id, 'portal_account_upsert', 'employee_account', account.id, {
      customerCode: account.customerCode,
      email: account.email
    });
    res.status(201).json({ account });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

router.patch('/accounts/:id', requirePanel(), (req, res) => {
  try {
    const current = accounts.getAccountById(Number(req.params.id));
    if (!current) return res.status(404).json({ error: 'Cuenta no encontrada' });
    const body = req.body || {};
    const account = accounts.upsertAccount({
      customerCode: current.customer_code,
      fullName: body.fullName ?? current.full_name,
      password: body.password,
      email: body.email,
      phone: body.phone,
      loyverseCustomerId: body.loyverseCustomerId,
      active: body.active
    });
    audit(req.user.id, 'portal_account_update', 'employee_account', account.id, body);
    res.json({ account });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

router.post('/accounts/:id/reset-password', requirePanel(), (req, res) => {
  try {
    const password = req.body?.password;
    const account = accounts.resetPassword(Number(req.params.id), password);
    audit(req.user.id, 'portal_account_reset_password', 'employee_account', account.id, {});
    res.json({ account, message: 'Contraseña restablecida.' });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

/**
 * Intenta enriquecer desde Loyverse si hay token; no falla si no hay conexión.
 */
/**
 * Importa clientes Loyverse con customer_code a cuentas portal (sin crear duplicados).
 */
router.post('/accounts/import-loyverse', requirePanel(), async (req, res) => {
  try {
    let cursor;
    let scanned = 0;
    let created = 0;
    let updated = 0;
    let skippedNoCode = 0;
    const guardMax = 20;
    let guard = 0;
    do {
      const page = await loyverse.listCustomers({ limit: 250, cursor });
      const list = page.customers || [];
      scanned += list.length;
      for (const c of list) {
        const code = String(c.customer_code || c.code || '').trim();
        if (!code) {
          skippedNoCode += 1;
          continue;
        }
        const before = accounts.getAccountByCode(code);
        accounts.ensureFromLoyverseCustomer({
          customerCode: code,
          fullName: c.name || c.customer_name || code,
          loyverseCustomerId: c.id || null,
          email: c.email || null,
          phone: c.phone_number || c.phone || null
        });
        if (before) updated += 1;
        else created += 1;
      }
      cursor = page.cursor;
      guard += 1;
    } while (cursor && guard < guardMax);

    audit(req.user.id, 'portal_accounts_import_loyverse', 'employee_account', null, {
      scanned,
      created,
      updated,
      skippedNoCode
    });
    res.json({
      ok: true,
      scanned,
      created,
      updated,
      skippedNoCode,
      message: `Importados: ${created} nuevos, ${updated} ya existían (${scanned} clientes Loyverse).`
    });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

router.post('/accounts/from-loyverse', requirePanel(), async (req, res) => {
  const { customerId, customerCode, password } = req.body || {};
  try {
    let customer = null;
    if (customerId) {
      customer = await loyverse.getCustomer(customerId);
    }
    const code = (customer?.customer_code || customer?.code || customerCode || '').trim();
    const name = customer?.name || customer?.customer_name || req.body.fullName;
    if (!code || !name) {
      return res.status(400).json({
        error: 'Se requiere customer_code y nombre (Loyverse o captura manual)'
      });
    }
    const account = accounts.upsertAccount({
      customerCode: code,
      fullName: name,
      password: password || (config.isProduction ? undefined : config.defaultPortalPassword),
      email: customer?.email || null,
      phone: customer?.phone_number || customer?.phone || null,
      loyverseCustomerId: customer?.id || customerId || null,
    });
    res.status(201).json({
      account,
      note: customer
        ? 'Cuenta creada/actualizada desde Loyverse'
        : 'Cuenta creada manualmente (sin consulta Loyverse)'
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/claims', requirePanel(), (req, res) => {
  res.json({ claims: claims.listAllClaims({ status: req.query.status }) });
});

router.post('/claims/:id/decide', requirePanel(), async (req, res) => {
  try {
    const { approve, note } = req.body || {};
    const claim = await claims.decideClaim({
      claimId: Number(req.params.id),
      approve: Boolean(approve),
      note,
      user: req.user
    });
    res.json({ claim });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

module.exports = router;
