const express = require('express');
const { authenticate, requireStaff, requirePanel } = require('../middleware/auth');
const cancellationService = require('../services/cancellationService');

const router = express.Router();
router.use(authenticate, requireStaff);

router.get('/', requirePanel(), (req, res) => {
  const rows = cancellationService.listCancellations({ status: req.query.status });
  res.json({ requests: rows });
});

router.post('/', requirePanel(), (req, res) => {
  try {
    const { movementId, reason } = req.body || {};
    if (!movementId || !reason || !String(reason).trim()) {
      return res.status(400).json({ error: 'movementId y reason son obligatorios' });
    }
    const request = cancellationService.requestCancellation({
      movementId: Number(movementId),
      reason: String(reason),
      user: req.user
    });
    res.status(201).json({ request });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

router.post('/:id/decide', requirePanel(), async (req, res) => {
  try {
    const approve = Boolean(req.body?.approve);
    const note = req.body?.note || null;
    const request = await cancellationService.decideCancellation({
      requestId: Number(req.params.id),
      approve,
      note,
      user: req.user
    });
    res.json({ request });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

module.exports = router;
