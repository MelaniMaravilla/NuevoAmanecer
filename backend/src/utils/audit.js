const { run } = require('../db');

function audit(userId, action, entityType, entityId, detail) {
  run(
    `INSERT INTO audit_log (user_id, action, entity_type, entity_id, detail)
     VALUES (?, ?, ?, ?, ?)`,
    [
      userId || null,
      action,
      entityType || null,
      entityId != null ? String(entityId) : null,
      detail ? JSON.stringify(detail) : null
    ]
  );
}

module.exports = { audit };
