const express = require('express');
const { processWebhookReceipt, runSync } = require('../services/syncEngine');

const router = express.Router();

/**
 * Webhook Loyverse receipts.update
 * Si el payload no trae el recibo completo, se dispara sync de respaldo reciente.
 */
router.post('/loyverse', async (req, res) => {
  try {
    const body = req.body || {};
    const receipt = body.receipt || body.data || body;
    if (receipt?.receipt_number || receipt?.customer_id) {
      const result = await processWebhookReceipt(receipt);
      return res.json({ ok: true, result });
    }
    const result = await runSync({ triggerType: 'webhook' });
    return res.json({ ok: true, result });
  } catch (err) {
    return res.status(400).json({ ok: false, error: err.message });
  }
});

module.exports = router;
