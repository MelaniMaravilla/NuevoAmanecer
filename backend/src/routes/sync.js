const express = require('express');
const { authenticate, requireStaff, requirePanel } = require('../middleware/auth');
const { queryAll, queryOne } = require('../db');
const { runSync, simulateLoyverseSale } = require('../services/syncEngine');
const { audit } = require('../utils/audit');
const loyverse = require('../services/loyverseService');

const router = express.Router();
router.use(authenticate, requireStaff);

router.get('/runs', (req, res) => {
  const runs = queryAll(
    `SELECT id, trigger_type, started_at, finished_at, duration_ms, result,
            receipts_fetched, receipts_processed, deductions_created,
            errors_count, retries_count, date_from, date_to
     FROM sync_runs
     ORDER BY id DESC
     LIMIT 100`
  );
  res.json({ runs });
});

router.get('/runs/:id', (req, res) => {
  const run = queryOne('SELECT * FROM sync_runs WHERE id = ?', [Number(req.params.id)]);
  if (!run) return res.status(404).json({ error: 'No encontrado' });
  const incidents = queryAll(
    `SELECT * FROM sync_incidents WHERE sync_run_id = ? ORDER BY id ASC`,
    [run.id]
  );
  res.json({ run, incidents });
});

router.post('/run', requirePanel(), async (req, res) => {
  try {
    const { dateFrom, dateTo } = req.body || {};
    const result = await runSync({
      triggerType: 'manual',
      dateFrom,
      dateTo
    });
    audit(req.user.id, 'sync_manual', 'sync_run', result.syncRunId, {
      dateFrom,
      dateTo
    });
    res.json(result);
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

/**
 * Simula venta Loyverse → registra en cuenta del comprador (portal).
 * Para pruebas locales antes/durante conexión real.
 */
router.post('/simulate-sale', requirePanel(), async (req, res) => {
  try {
    const result = await simulateLoyverseSale(req.body || {});
    audit(req.user.id, 'sync_simulate_sale', 'sync_run', result.syncRunId, req.body || {});
    res.json(result);
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

router.get('/loyverse/customers', requirePanel(), async (req, res) => {
  try {
    const data = await loyverse.listCustomers({
      limit: Number(req.query.limit || 50),
      cursor: req.query.cursor,
      customerCode: req.query.code
    });
    res.json(data);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

/**
 * Perfiles Loyverse + cruce con portal (para validar conexiones).
 */
router.get('/loyverse/customer-profiles', requirePanel(), async (req, res) => {
  try {
    const accounts = require('../services/portalAccountService');
    let cursor;
    const profiles = [];
    let guard = 0;
    do {
      const page = await loyverse.listCustomers({ limit: 250, cursor });
      for (const c of page.customers || []) {
        const code = String(c.customer_code || c.code || '').trim();
        const portal = code ? accounts.getAccountByCode(code) : null;
        const publicAccount = portal ? accounts.toPublicAccount(portal) : null;
        profiles.push({
          loyverseId: c.id,
          name: c.name || c.customer_name || '—',
          customerCode: code || null,
          email: c.email || null,
          phone: c.phone_number || c.phone || null,
          totalVisits: c.total_visits ?? null,
          totalPoints: c.total_points ?? null,
          createdAt: c.created_at || null,
          updatedAt: c.updated_at || null,
          portal: publicAccount
            ? {
                linked: true,
                active: publicAccount.active,
                fullName: publicAccount.fullName,
                departamento: publicAccount.departamento,
                puesto: publicAccount.puesto,
                balance: publicAccount.balance
              }
            : { linked: false }
        });
      }
      cursor = page.cursor;
      guard += 1;
    } while (cursor && guard < 20);

    res.json({
      count: profiles.length,
      linked: profiles.filter((p) => p.portal.linked).length,
      profiles
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

module.exports = router;
