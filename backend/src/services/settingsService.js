const { queryOne, run } = require('../db');
const { encrypt, decrypt, maskSecret } = require('../utils/crypto');

function getConnectionConfig() {
  return queryOne('SELECT * FROM connection_config WHERE id = 1');
}

const DEFAULT_PAYROLL_CUTS = [
  { key: 'first', name: 'Primer corte', startDay: 9, endDay: 20, period: null },
  { key: 'second', name: 'Segundo corte', startDay: 21, endDay: 8, period: null }
];

function getPayrollCuts() {
  const setting = queryOne('SELECT value FROM app_settings WHERE key = ?', ['payroll_cuts']);
  if (setting?.value) {
    try {
      const parsed = JSON.parse(setting.value);
      if (Array.isArray(parsed) && parsed.length === 2) return parsed;
    } catch { /* usa valores predeterminados */ }
  }
  return DEFAULT_PAYROLL_CUTS;
}

function updatePayrollCuts(cuts) {
  if (!Array.isArray(cuts) || cuts.length !== 2) {
    const err = new Error('Configure los dos cortes de nómina');
    err.status = 400;
    throw err;
  }
  const normalized = DEFAULT_PAYROLL_CUTS.map((defaults) => {
    const cut = cuts.find((candidate) => candidate.key === defaults.key);
    const startDay = Number(cut?.startDay);
    const endDay = Number(cut?.endDay);
    if (!Number.isInteger(startDay) || startDay < 1 || startDay > 31 ||
        !Number.isInteger(endDay) || endDay < 1 || endDay > 31) {
      const err = new Error('Los días de corte deben estar entre 1 y 31');
      err.status = 400;
      throw err;
    }
    const periodId = cut?.period?.id == null ? null : Number(cut.period.id);
    if (periodId != null && (!Number.isInteger(periodId) || periodId <= 0)) {
      const err = new Error('Selecciona un periodo CONTPAQi válido');
      err.status = 400;
      throw err;
    }
    const period = periodId ? {
      id: periodId,
      numero: Number(cut.period.numero) || null,
      ejercicio: Number(cut.period.ejercicio) || null,
      fechaInicio: cut.period.fechaInicio || null,
      fechaFin: cut.period.fechaFin || null,
      afectado: Boolean(cut.period.afectado)
    } : null;
    return { ...defaults, startDay, endDay, period };
  });
  const dayCoverage = Array.from({ length: 31 }, (_, index) => {
    const day = index + 1;
    return normalized.filter(({ startDay, endDay }) => (
      startDay <= endDay ? day >= startDay && day <= endDay : day >= startDay || day <= endDay
    )).length;
  });
  if (dayCoverage.some((count) => count !== 1)) {
    const err = new Error('Los dos cortes deben cubrir todos los días del mes sin traslaparse');
    err.status = 400;
    throw err;
  }
  run(
    `INSERT INTO app_settings (key, value, updated_at)
     VALUES ('payroll_cuts', ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`,
    [JSON.stringify(normalized)]
  );
  return normalized;
}

function getPublicConnectionConfig() {
  const row = getConnectionConfig();
  if (!row) return null;
  const token = decrypt(row.loyverse_token_enc);
  const password = decrypt(row.sql_password_enc);
  return {
    loyverse: {
      tokenConfigured: Boolean(token),
      tokenMasked: maskSecret(token),
      syncMinutes: row.loyverse_sync_minutes,
      syncSeconds: row.loyverse_sync_seconds != null && Number(row.loyverse_sync_seconds) > 0
        ? Number(row.loyverse_sync_seconds)
        : Math.max(30, Number(row.loyverse_sync_minutes || 1) * 60),
      lastTestAt: row.loyverse_last_test_at,
      lastTestOk: row.loyverse_last_test_ok === 1,
      lastTestMessage: row.loyverse_last_test_message,
      webhookId: row.webhook_id,
      paymentType: row.loyverse_payment_type_id
        ? {
            id: row.loyverse_payment_type_id,
            name: row.loyverse_payment_type_name || row.loyverse_payment_type_id
          }
        : null
    },
    contpaqi: {
      server: row.sql_server,
      instance: row.sql_instance,
      user: row.sql_user,
      passwordConfigured: Boolean(password),
      passwordMasked: maskSecret(password),
      database: row.sql_database,
      encrypt: row.sql_encrypt === 1,
      trustServerCertificate: row.sql_trust_cert === 1,
      lastTestAt: row.sql_last_test_at,
      lastTestOk: row.sql_last_test_ok === 1,
      lastTestMessage: row.sql_last_test_message,
      concepto: row.concepto_id
        ? {
            id: row.concepto_id,
            numero: row.concepto_numero,
            descripcion: row.concepto_descripcion
          }
        : null,
      payrollCuts: getPayrollCuts()
    }
  };
}

function getDecryptedSecrets() {
  const row = getConnectionConfig();
  return {
    loyverseToken: decrypt(row?.loyverse_token_enc),
    sqlPassword: decrypt(row?.sql_password_enc),
    config: row
  };
}

function updateLoyverseConfig({
  token,
  syncMinutes,
  syncSeconds,
  paymentTypeId,
  paymentTypeName,
  clearPaymentType
}) {
  const current = getConnectionConfig();
  const tokenEnc =
    token && token.trim() && !token.includes('*')
      ? encrypt(token.trim())
      : current.loyverse_token_enc;

  let paymentTypeIdVal = current.loyverse_payment_type_id;
  let paymentTypeNameVal = current.loyverse_payment_type_name;
  if (clearPaymentType) {
    paymentTypeIdVal = null;
    paymentTypeNameVal = null;
  } else if (paymentTypeId != null && String(paymentTypeId).trim()) {
    paymentTypeIdVal = String(paymentTypeId).trim();
    paymentTypeNameVal =
      paymentTypeName != null && String(paymentTypeName).trim()
        ? String(paymentTypeName).trim()
        : paymentTypeIdVal;
  }

  let secondsVal = null;
  let minutesVal = syncMinutes ?? null;
  if (syncSeconds != null && Number(syncSeconds) > 0) {
    secondsVal = Math.max(15, Math.min(Number(syncSeconds), 3600));
    minutesVal = Math.max(1, Math.ceil(secondsVal / 60));
  } else if (syncMinutes != null && Number(syncMinutes) > 0) {
    minutesVal = Math.max(1, Math.min(Number(syncMinutes), 1440));
    secondsVal = Math.max(15, minutesVal * 60);
  }

  run(
    `UPDATE connection_config
     SET loyverse_token_enc = ?,
         loyverse_sync_minutes = COALESCE(?, loyverse_sync_minutes),
         loyverse_sync_seconds = COALESCE(?, loyverse_sync_seconds),
         loyverse_payment_type_id = ?,
         loyverse_payment_type_name = ?,
         updated_at = datetime('now')
     WHERE id = 1`,
    [tokenEnc, minutesVal, secondsVal, paymentTypeIdVal, paymentTypeNameVal]
  );
  return getPublicConnectionConfig();
}

function updateContpaqiConfig(payload) {
  const current = getConnectionConfig();
  const passwordEnc =
    payload.password && payload.password.trim() && !payload.password.includes('*')
      ? encrypt(payload.password.trim())
      : current.sql_password_enc;

  run(
    `UPDATE connection_config SET
      sql_server = COALESCE(?, sql_server),
      sql_instance = COALESCE(?, sql_instance),
      sql_user = COALESCE(?, sql_user),
      sql_password_enc = ?,
      sql_database = COALESCE(?, sql_database),
      sql_encrypt = COALESCE(?, sql_encrypt),
      sql_trust_cert = COALESCE(?, sql_trust_cert),
      concepto_id = COALESCE(?, concepto_id),
      concepto_numero = COALESCE(?, concepto_numero),
      concepto_descripcion = COALESCE(?, concepto_descripcion),
      updated_at = datetime('now')
     WHERE id = 1`,
    [
      payload.server ?? null,
      payload.instance ?? null,
      payload.user ?? null,
      passwordEnc,
      payload.database ?? null,
      payload.encrypt == null ? null : payload.encrypt ? 1 : 0,
      payload.trustServerCertificate == null ? null : payload.trustServerCertificate ? 1 : 0,
      payload.conceptoId ?? null,
      payload.conceptoNumero ?? null,
      payload.conceptoDescripcion ?? null
    ]
  );
  return getPublicConnectionConfig();
}

function setLoyverseTestResult(ok, message) {
  run(
    `UPDATE connection_config
     SET loyverse_last_test_at = datetime('now'),
         loyverse_last_test_ok = ?,
         loyverse_last_test_message = ?,
         updated_at = datetime('now')
     WHERE id = 1`,
    [ok ? 1 : 0, message]
  );
}

function setSqlTestResult(ok, message) {
  run(
    `UPDATE connection_config
     SET sql_last_test_at = datetime('now'),
         sql_last_test_ok = ?,
         sql_last_test_message = ?,
         updated_at = datetime('now')
     WHERE id = 1`,
    [ok ? 1 : 0, message]
  );
}

function setWebhookId(webhookId) {
  run(
    `UPDATE connection_config SET webhook_id = ?, updated_at = datetime('now') WHERE id = 1`,
    [webhookId]
  );
}

module.exports = {
  getConnectionConfig,
  getPublicConnectionConfig,
  getDecryptedSecrets,
  updateLoyverseConfig,
  updateContpaqiConfig,
  setLoyverseTestResult,
  setSqlTestResult,
  setWebhookId,
  getPayrollCuts,
  updatePayrollCuts,
};
