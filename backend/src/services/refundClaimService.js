const { queryOne, queryAll, run } = require('../db');
const { audit } = require('../utils/audit');
const cancellationService = require('./cancellationService');

function createClaim({
  account,
  movementId,
  receiptNumber,
  amount,
  reason,
  claimType = 'unrecognized'
}) {
  if (!reason || !String(reason).trim()) {
    const err = new Error('Indique el motivo del reclamo');
    err.status = 400;
    throw err;
  }

  let movement = null;
  if (movementId) {
    movement = queryOne('SELECT * FROM movements WHERE id = ?', [Number(movementId)]);
    if (!movement) {
      const err = new Error('Movimiento no encontrado');
      err.status = 404;
      throw err;
    }
    if (movement.employee_code !== account.customer_code) {
      const err = new Error('El movimiento no pertenece a su cuenta');
      err.status = 403;
      throw err;
    }
    const open = queryOne(
      `SELECT id FROM refund_claims
       WHERE movement_id = ? AND status IN ('pending','approved')`,
      [movement.id]
    );
    if (open) {
      const err = new Error('Ya existe un reclamo abierto para este movimiento');
      err.status = 409;
      throw err;
    }
  }

  const result = run(
    `INSERT INTO refund_claims (
      employee_account_id, movement_id, loyverse_receipt_number, amount,
      reason, claim_type, status
    ) VALUES (?, ?, ?, ?, ?, ?, 'pending')`,
    [
      account.id,
      movement?.id || null,
      movement?.loyverse_receipt_number || receiptNumber || null,
      movement ? Number(movement.amount) : amount != null ? Number(amount) : null,
      String(reason).trim(),
      claimType
    ]
  );

  return queryOne('SELECT * FROM refund_claims WHERE id = ?', [Number(result.lastInsertRowid)]);
}

function listClaimsForAccount(accountId) {
  return queryAll(
    `SELECT c.*,
            m.status AS movement_status,
            m.employee_name,
            cr.id AS cancellation_id,
            cr.status AS cancellation_status
     FROM refund_claims c
     LEFT JOIN movements m ON m.id = c.movement_id
     LEFT JOIN cancellation_requests cr ON cr.id = (
       SELECT MAX(cr2.id) FROM cancellation_requests cr2
       WHERE c.movement_id IS NOT NULL AND cr2.movement_id = c.movement_id
     )
     WHERE c.employee_account_id = ?
     ORDER BY c.id DESC`,
    [Number(accountId)]
  );
}

function listAllClaims({ status } = {}) {
  const where = [];
  const params = [];
  if (status) {
    where.push('c.status = ?');
    params.push(status);
  }
  return queryAll(
    `SELECT c.*,
            a.customer_code, a.full_name AS employee_name,
            m.status AS movement_status,
            ru.username AS reviewed_by_username,
            cr.id AS cancellation_id,
            cr.status AS cancellation_status,
            cr.requested_by AS cancellation_requested_by_id,
            cru.username AS cancellation_requested_by,
            cau.username AS cancellation_authorized_by
     FROM refund_claims c
     JOIN employee_accounts a ON a.id = c.employee_account_id
     LEFT JOIN movements m ON m.id = c.movement_id
     LEFT JOIN users ru ON ru.id = c.reviewed_by
     LEFT JOIN cancellation_requests cr ON cr.id = (
       SELECT MAX(cr2.id) FROM cancellation_requests cr2
       WHERE c.movement_id IS NOT NULL AND cr2.movement_id = c.movement_id
     )
     LEFT JOIN users cru ON cru.id = cr.requested_by
     LEFT JOIN users cau ON cau.id = cr.authorized_by
     ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY c.id DESC
     LIMIT 300`,
    params
  );
}

async function decideClaim({ claimId, approve, note, user }) {
  const claim = queryOne('SELECT * FROM refund_claims WHERE id = ?', [Number(claimId)]);
  if (!claim) {
    const err = new Error('Reclamo no encontrado');
    err.status = 404;
    throw err;
  }
  if (claim.status !== 'pending') {
    const err = new Error('El reclamo ya fue resuelto');
    err.status = 400;
    throw err;
  }

  if (!approve) {
    run(
      `UPDATE refund_claims SET
        status = 'rejected',
        resolution_note = ?,
        reviewed_by = ?,
        reviewed_at = datetime('now'),
        updated_at = datetime('now')
       WHERE id = ?`,
      [note || 'Rechazado', user.id, claimId]
    );
    audit(user.id, 'refund_claim_rejected', 'refund_claim', claimId, { note });
    return queryOne('SELECT * FROM refund_claims WHERE id = ?', [claimId]);
  }

  let resolution = note || 'Reclamo aprobado';
  let status = 'approved';

  // Si hay movimiento activo, solicita cancelación/reversión automática vía flujo de autorización
  if (claim.movement_id) {
    const movement = queryOne('SELECT * FROM movements WHERE id = ?', [claim.movement_id]);
    if (movement && ['applied', 'pending_validation', 'error', 'needs_cancellation_review'].includes(movement.status)) {
      try {
        const existing = queryOne(
          `SELECT id FROM cancellation_requests
           WHERE movement_id = ? AND status = 'pending_authorization'`,
          [movement.id]
        );
        if (!existing) {
          cancellationService.requestCancellation({
            movementId: movement.id,
            reason: `Reclamo portal #${claim.id}: ${claim.reason}`,
            user
          });
          resolution +=
            ' · Se generó solicitud de cancelación/reembolso pendiente de autorización.';
        } else {
          resolution += ' · Ya existía una cancelación pendiente para el movimiento.';
        }
      } catch (err) {
        status = 'approved';
        resolution += ` · No se pudo abrir cancelación automática: ${err.message}`;
      }
    }
  }

  run(
    `UPDATE refund_claims SET
      status = ?,
      resolution_note = ?,
      reviewed_by = ?,
      reviewed_at = datetime('now'),
      updated_at = datetime('now')
     WHERE id = ?`,
    [status, resolution, user.id, claimId]
  );
  audit(user.id, 'refund_claim_approved', 'refund_claim', claimId, { note: resolution });
  return queryOne('SELECT * FROM refund_claims WHERE id = ?', [claimId]);
}

module.exports = {
  createClaim,
  listClaimsForAccount,
  listAllClaims,
  decideClaim
};
