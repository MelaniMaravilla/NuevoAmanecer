const express = require('express');
const { authenticate, requireEmployee } = require('../middleware/auth');
const accounts = require('../services/portalAccountService');
const claims = require('../services/refundClaimService');

const router = express.Router();
router.use(authenticate, requireEmployee);

router.get('/dashboard', (req, res) => {
  const account = accounts.toPublicAccount(req.employee);
  const movements = accounts.listMovementsForCode(req.employee.customer_code, { limit: 20 });
  const myClaims = claims.listClaimsForAccount(req.employee.id).slice(0, 10);
  res.json({ account, movements, claims: myClaims });
});

router.patch('/profile', (req, res) => {
  try {
    const { birthDate, gender } = req.body || {};
    const account = accounts.updateProfile(req.employee.id, { birthDate, gender });
    res.json({ account });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

router.get('/movements', (req, res) => {
  const movements = accounts.listMovementsForCode(req.employee.customer_code, {
    limit: Number(req.query.limit || 100)
  });
  res.json({
    account: accounts.toPublicAccount(req.employee),
    movements
  });
});

router.get('/claims', (req, res) => {
  res.json({ claims: claims.listClaimsForAccount(req.employee.id) });
});

router.post('/claims', (req, res) => {
  try {
    const { movementId, receiptNumber, amount, reason, claimType } = req.body || {};
    const claim = claims.createClaim({
      account: req.employee,
      movementId,
      receiptNumber,
      amount,
      reason,
      claimType: claimType || (movementId ? 'unrecognized' : 'refund')
    });
    res.status(201).json({ claim });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

module.exports = router;
