const { queryOne, queryAll, run, withTransaction } = require('../db');
const contpaqi = require('./contpaqiService');
const { audit } = require('../utils/audit');

function requestCancellation({ movementId, reason, user }) {
  const movement = queryOne('SELECT * FROM movements WHERE id = ?', [movementId]);
  if (!movement) {
    const err = new Error('Movimiento no encontrado');
    err.status = 404;
    throw err;
  }

  if (['cancelled', 'reverted'].includes(movement.status)) {
    const err = new Error('El movimiento ya está cancelado o revertido');
    err.status = 400;
    throw err;
  }

  const pending = queryOne(
    `SELECT id FROM cancellation_requests
     WHERE movement_id = ? AND status = 'pending_authorization'`,
    [movementId]
  );
  if (pending) {
    const err = new Error('Ya existe una solicitud de cancelación pendiente');
    err.status = 409;
    throw err;
  }

  let requestType;
  if (['pending_validation', 'error', 'processing', 'needs_cancellation_review'].includes(movement.status)) {
    requestType = 'cancel_pending';
  } else if (movement.status === 'applied') {
    requestType = 'revert_applied';
  } else {
    const err = new Error(`No se puede solicitar cancelación en estado ${movement.status}`);
    err.status = 400;
    throw err;
  }

  const result = run(
    `INSERT INTO cancellation_requests (movement_id, request_type, reason, requested_by)
     VALUES (?, ?, ?, ?)`,
    [movementId, requestType, reason.trim(), user.id]
  );

  audit(user.id, 'cancellation_request', 'movement', movementId, {
    requestId: Number(result.lastInsertRowid),
    requestType,
    reason
  });

  return queryOne('SELECT * FROM cancellation_requests WHERE id = ?', [Number(result.lastInsertRowid)]);
}

async function decideCancellation({ requestId, approve, note, user }) {
  if (user.role !== 'autorizador' && user.role !== 'admin') {
    const err = new Error('Solo autorizadores o administradores pueden decidir');
    err.status = 403;
    throw err;
  }

  const request = queryOne('SELECT * FROM cancellation_requests WHERE id = ?', [requestId]);
  if (!request) {
    const err = new Error('Solicitud no encontrada');
    err.status = 404;
    throw err;
  }
  if (request.status !== 'pending_authorization') {
    const err = new Error('La solicitud ya fue resuelta');
    err.status = 400;
    throw err;
  }
  if (request.requested_by === user.id) {
    const err = new Error('El autorizador debe ser distinto al solicitante');
    err.status = 400;
    throw err;
  }

  if (!approve) {
    run(
      `UPDATE cancellation_requests SET
        status = 'rejected',
        authorized_by = ?,
        authorized_at = datetime('now'),
        authorization_note = ?,
        result_message = 'Rechazada'
       WHERE id = ?`,
      [user.id, note || null, requestId]
    );
    audit(user.id, 'cancellation_rejected', 'cancellation_request', requestId, { note });
    return queryOne('SELECT * FROM cancellation_requests WHERE id = ?', [requestId]);
  }

  const movement = queryOne('SELECT * FROM movements WHERE id = ?', [request.movement_id]);
  if (!movement) {
    const err = new Error('Movimiento asociado no encontrado');
    err.status = 404;
    throw err;
  }

  // Validar periodo abierto para reversiones
  if (request.request_type === 'revert_applied') {
    const period = await contpaqi.getPeriodById(movement.periodo_id);
    if (!period || period.afectado) {
      run(
        `UPDATE cancellation_requests SET
          status = 'needs_intervention',
          authorized_by = ?,
          authorized_at = datetime('now'),
          authorization_note = ?,
          result_message = ?
         WHERE id = ?`,
        [
          user.id,
          note || null,
          'Periodo cerrado o inexistente; requiere intervención manual en CONTPAQi',
          requestId
        ]
      );
      run(
        `UPDATE movements SET status = 'needs_intervention', status_detail = ?, updated_at = datetime('now') WHERE id = ?`,
        ['Cancelación aprobada pero periodo cerrado', movement.id]
      );
      return queryOne('SELECT * FROM cancellation_requests WHERE id = ?', [requestId]);
    }
  }

  try {
    let resultMessage;
    let newMovementStatus;

    if (request.request_type === 'cancel_pending') {
      newMovementStatus = 'cancelled';
      resultMessage = 'Deducción pendiente cancelada localmente (sin escritura CONTPAQi requerida)';
    } else {
      const del = await contpaqi.tryDeleteDeduction(movement.contpaqi_movto_id, movement.periodo_id);
      if (del.written) {
        newMovementStatus = 'reverted';
        resultMessage = del.message;
      } else if (del.mode === 'prepared_only') {
        newMovementStatus = 'needs_intervention';
        resultMessage =
          'Aprobada. Reversión automática no disponible; pendiente de intervención en CONTPAQi.';
        run(
          `UPDATE cancellation_requests SET
            status = 'needs_intervention',
            authorized_by = ?,
            authorized_at = datetime('now'),
            authorization_note = ?,
            result_message = ?,
            executed_at = datetime('now')
           WHERE id = ?`,
          [user.id, note || null, resultMessage, requestId]
        );
        run(
          `UPDATE movements SET status = ?, status_detail = ?, updated_at = datetime('now') WHERE id = ?`,
          [newMovementStatus, resultMessage, movement.id]
        );
        audit(user.id, 'cancellation_needs_intervention', 'cancellation_request', requestId, {
          resultMessage
        });
        return queryOne('SELECT * FROM cancellation_requests WHERE id = ?', [requestId]);
      } else {
        newMovementStatus = 'needs_intervention';
        resultMessage = del.message;
      }
    }

    withTransaction(() => {
      run(
        `UPDATE cancellation_requests SET
          status = 'executed',
          authorized_by = ?,
          authorized_at = datetime('now'),
          authorization_note = ?,
          result_message = ?,
          executed_at = datetime('now')
         WHERE id = ?`,
        [user.id, note || null, resultMessage, requestId]
      );
      run(
        `UPDATE movements SET
          status = ?,
          status_detail = ?,
          updated_at = datetime('now')
         WHERE id = ?`,
        [newMovementStatus, resultMessage, movement.id]
      );
    });

    audit(user.id, 'cancellation_executed', 'cancellation_request', requestId, {
      movementId: movement.id,
      newMovementStatus,
      resultMessage
    });

    return queryOne('SELECT * FROM cancellation_requests WHERE id = ?', [requestId]);
  } catch (err) {
    run(
      `UPDATE cancellation_requests SET
        status = 'failed',
        authorized_by = ?,
        authorized_at = datetime('now'),
        authorization_note = ?,
        result_message = ?
       WHERE id = ?`,
      [user.id, note || null, err.message, requestId]
    );
    throw err;
  }
}

function listCancellations(filters = {}) {
  const where = [];
  const params = [];
  if (filters.status) {
    where.push('c.status = ?');
    params.push(filters.status);
  }
  const sql = `
    SELECT c.*,
           m.loyverse_receipt_number,
           m.employee_code,
           m.employee_name,
           m.amount,
           m.status AS movement_status,
           ru.username AS requested_by_username,
           au.username AS authorized_by_username
    FROM cancellation_requests c
    JOIN movements m ON m.id = c.movement_id
    JOIN users ru ON ru.id = c.requested_by
    LEFT JOIN users au ON au.id = c.authorized_by
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY c.id DESC
    LIMIT 200
  `;
  return queryAll(sql, params);
}

module.exports = {
  requestCancellation,
  decideCancellation,
  listCancellations
};
