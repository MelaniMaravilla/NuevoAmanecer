const { queryOne, queryAll, run, withTransaction } = require('../db');
const settings = require('./settingsService');
const { getConnectionConfig } = settings;
const loyverse = require('./loyverseService');
const contpaqi = require('./contpaqiService');
const portalAccounts = require('./portalAccountService');
const config = require('../config');

let syncInProgress = false;

const SKIP_STATUSES = new Set(['applied', 'pending_validation', 'duplicate', 'cancelled', 'reverted']);

function isContpaqiConfigured(cfg = getConnectionConfig()) {
  return Boolean(cfg?.sql_server && cfg?.sql_user && cfg?.sql_database);
}

function payrollCutForDate(dateValue, cuts) {
  const rawDate = String(dateValue || '');
  if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
    const parsedDate = new Date(`${rawDate}T00:00:00Z`);
    if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== rawDate) return null;
    const day = Number(rawDate.slice(8, 10));
    return (cuts || []).find((cut) => {
      const start = Number(cut.startDay);
      const end = Number(cut.endDay);
      return start <= end ? day >= start && day <= end : day >= start || day <= end;
    }) || null;
  }
  const date = new Date(dateValue);
  if (!dateValue || Number.isNaN(date.getTime())) return null;
  const day = Number(new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Mexico_City',
    day: 'numeric'
  }).format(date));
  return (cuts || []).find((cut) => {
    const start = Number(cut.startDay);
    const end = Number(cut.endDay);
    return start <= end ? day >= start && day <= end : day >= start || day <= end;
  }) || null;
}

function idempotencyKey(receipt) {
  const number = receipt.receipt_number || receipt.id || 'unknown';
  const updated = receipt.updated_at || receipt.created_at || '';
  return `loyverse:${number}:${updated}`;
}

function addIncident(syncRunId, movementId, receiptNumber, code, message, severity = 'error') {
  if (syncRunId == null) return;
  run(
    `INSERT INTO sync_incidents (sync_run_id, movement_id, loyverse_receipt_number, severity, code, message)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [syncRunId, movementId || null, receiptNumber || null, severity, code, message]
  );
}

/**
 * Resolución prioriza Loyverse → cuenta portal.
 * CONTPAQi es enriquecimiento opcional (puede no estar disponible aún).
 */
async function resolveBuyer(receipt, syncRunId) {
  const customerId = receipt.customer_id;
  if (!customerId) {
    addIncident(syncRunId, null, receipt.receipt_number, 'MISSING_CUSTOMER', 'Ticket sin customer_id (comprador)');
    return null;
  }

  let customer = null;
  let customerFetchError = null;
  try {
    customer = await loyverse.getCustomer(customerId);
  } catch (err) {
    customerFetchError = err.message;
    // Fallback: datos embebidos en el recibo (útil en pruebas / algunos payloads webhook)
    if (receipt.customer && (receipt.customer.customer_code || receipt.customer.code)) {
      customer = receipt.customer;
    } else if (receipt.customer_code) {
      customer = {
        id: customerId,
        customer_code: receipt.customer_code,
        name: receipt.customer_name || receipt.customer_code
      };
    } else {
      addIncident(syncRunId, null, receipt.receipt_number, 'CUSTOMER_FETCH_ERROR', err.message);
      return null;
    }
  }

  const customerCode = String(customer.customer_code || customer.code || '').trim();
  if (!customerCode) {
    addIncident(
      syncRunId,
      null,
      receipt.receipt_number,
      'MISSING_CUSTOMER_CODE',
      'Cliente Loyverse sin customer_code (código de empleado)'
    );
    return null;
  }

  const customerName = customer.name || customer.customer_name || customerCode;

  // Asegura cuenta portal ligada al código Loyverse (visible para el usuario)
  let portalAccount = portalAccounts.getAccountByCode(customerCode);
  if (!portalAccount) {
    portalAccount = portalAccounts.ensureFromLoyverseCustomer({
      customerCode,
      fullName: customerName,
      loyverseCustomerId: customer.id || customerId,
      email: customer.email || null,
      phone: customer.phone_number || customer.phone || null
    });
    addIncident(
      syncRunId,
      null,
      receipt.receipt_number,
      'PORTAL_ACCOUNT_AUTO_CREATED',
      `Cuenta portal creada automáticamente para ${customerCode}`,
      'info'
    );
  } else if (!portalAccount.loyverse_customer_id && (customer.id || customerId)) {
    portalAccounts.linkLoyverseCustomer(portalAccount.id, customer.id || customerId);
    portalAccount = portalAccounts.getAccountById(portalAccount.id);
  }

  if (!portalAccount.active) {
    addIncident(
      syncRunId,
      null,
      receipt.receipt_number,
      'PORTAL_ACCOUNT_INACTIVE',
      `Cuenta portal ${customerCode} está inactiva`,
      'warning'
    );
    return null;
  }

  // Empleado CONTPAQi: SQL real o catálogo mock (pruebas Loyverse ↔ portal)
  let employee = null;
  let contpaqiStatus = 'skipped';
  try {
    employee = await contpaqi.findEmployeeByCode(customerCode);
    if (!employee) {
      contpaqiStatus = 'not_found';
      if (isContpaqiConfigured()) {
        addIncident(
          syncRunId,
          null,
          receipt.receipt_number,
          'EMPLOYEE_NOT_FOUND_CONTPAQI',
          `Sin empleado CONTPAQi para ${customerCode}; se registra igual en portal/app`,
          'warning'
        );
      }
    } else if (String(employee.estado || '').toUpperCase() === 'B') {
      contpaqiStatus = 'inactive';
      addIncident(
        syncRunId,
        null,
        receipt.receipt_number,
        'EMPLOYEE_INACTIVE',
        `Empleado ${customerCode} de baja en CONTPAQi; se registra en portal`,
        'warning'
      );
      employee = null;
    } else {
      contpaqiStatus = employee.mock ? 'mock' : 'ok';
      if (employee.departamento || employee.puesto) {
        portalAccounts.syncOrgFromContpaqi([
          {
            codigo: customerCode,
            departamento: employee.departamento,
            puesto: employee.puesto
          }
        ]);
      }
    }
  } catch (err) {
    contpaqiStatus = 'unavailable';
    if (isContpaqiConfigured()) {
      addIncident(
        syncRunId,
        null,
        receipt.receipt_number,
        'CONTPAQI_UNAVAILABLE',
        `CONTPAQi no disponible (${err.message}); venta se registra en portal`,
        'warning'
      );
    }
  }

  if (customerFetchError) {
    addIncident(
      syncRunId,
      null,
      receipt.receipt_number,
      'CUSTOMER_FETCH_FALLBACK',
      `Loyverse customer API falló; se usó fallback (${customerFetchError})`,
      'warning'
    );
  }

  return {
    customerId,
    customerCode,
    customerName: employee?.nombre || customerName,
    employee,
    portalAccount,
    contpaqiStatus
  };
}

async function processReceipt(receipt, syncRunId, counters) {
  counters.receiptsProcessed += 1;
  const cfg = getConnectionConfig();
  const receiptNumber = receipt.receipt_number;

  if (loyverse.isRefundOrCancellation(receipt)) {
    const related = queryOne(
      `SELECT * FROM movements
       WHERE loyverse_receipt_number = ?
          OR loyverse_receipt_number = ?
       ORDER BY id DESC LIMIT 1`,
      [receiptNumber, receipt.refund_for || '']
    );
    if (related && !['cancelled', 'reverted', 'error_cancelled'].includes(related.status)) {
      run(
        `UPDATE movements
         SET status = 'needs_cancellation_review',
             status_detail = ?,
             updated_at = datetime('now')
         WHERE id = ?`,
        [
          `Detectada cancelación/devolución Loyverse (${receipt.receipt_type || 'refund'})`,
          related.id
        ]
      );
      addIncident(
        syncRunId,
        related.id,
        receiptNumber,
        'REFUND_DETECTED',
        'Se detectó devolución/cancelación; requiere flujo de autorización',
        'warning'
      );
    }
    return { skipped: true, reason: 'refund' };
  }

  if (!loyverse.isValidChargedSale(receipt)) {
    addIncident(
      syncRunId,
      null,
      receiptNumber,
      'INVALID_SALE',
      loyverse.describeInvalidSale(receipt),
      'info'
    );
    return { skipped: true, reason: 'invalid' };
  }

  const paymentTypeCfg = cfg?.loyverse_payment_type_id
    ? {
        id: cfg.loyverse_payment_type_id,
        name: cfg.loyverse_payment_type_name
      }
    : null;
  const payrollPay = loyverse.getPayrollDeductionAmount(receipt, paymentTypeCfg);
  if (paymentTypeCfg && !(payrollPay.amount > 0)) {
    addIncident(
      syncRunId,
      null,
      receiptNumber,
      'SKIP_PAYMENT_TYPE',
      `Venta con cliente pero sin tipo de pago de nómina «${paymentTypeCfg.name || paymentTypeCfg.id}» (ej. efectivo/tarjeta). No se descuenta.`,
      'info'
    );
    return { skipped: true, reason: 'payment_type' };
  }

  const key = idempotencyKey(receipt);
  const existingByKey = queryOne('SELECT * FROM movements WHERE idempotency_key = ?', [key]);
  if (existingByKey && SKIP_STATUSES.has(existingByKey.status)) {
    counters.duplicates += 1;
    return { skipped: true, reason: 'duplicate_key', movementId: existingByKey.id };
  }

  const existingReceipt = queryOne(
    `SELECT * FROM movements
     WHERE loyverse_receipt_number = ?
       AND status IN ('applied','pending_validation','processing')
     ORDER BY id DESC LIMIT 1`,
    [receiptNumber]
  );
  if (existingReceipt) {
    counters.duplicates += 1;
    if (!existingByKey) {
      run(
        `INSERT INTO movements (
          loyverse_receipt_number, loyverse_receipt_id, receipt_type, receipt_created_at,
          amount, status, status_detail, idempotency_key, raw_receipt_json,
          customer_id, customer_code, employee_code
        ) VALUES (?, ?, ?, ?, ?, 'duplicate', 'Compra ya registrada', ?, ?, ?, ?, ?)`,
        [
          receiptNumber,
          receipt.id || null,
          receipt.receipt_type || 'SALE',
          receipt.created_at || null,
          loyverse.getCollectedAmount(receipt),
          key,
          JSON.stringify(receipt),
          receipt.customer_id || null,
          existingReceipt.customer_code || null,
          existingReceipt.employee_code || null
        ]
      );
    }
    return { skipped: true, reason: 'duplicate_receipt', movementId: existingReceipt.id };
  }

  const buyer = await resolveBuyer(receipt, syncRunId);
  if (!buyer) {
    run(
      `INSERT INTO movements (
        loyverse_receipt_number, loyverse_receipt_id, receipt_type, receipt_created_at,
        customer_id, employee_cashier_id, amount, status, status_detail,
        idempotency_key, raw_receipt_json, last_error
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'error', 'Sin comprador válido (customer_code / portal)', ?, ?, ?)`,
      [
        receiptNumber,
        receipt.id || null,
        receipt.receipt_type || 'SALE',
        receipt.created_at || null,
        receipt.customer_id || null,
        receipt.employee_id || null,
        loyverse.getCollectedAmount(receipt),
        key,
        JSON.stringify(receipt),
        'Comprador no válido: falta customer_code o cuenta portal inactiva'
      ]
    );
    counters.errors += 1;
    return { skipped: true, reason: 'buyer' };
  }

  const amount = payrollPay.amount > 0 ? payrollPay.amount : loyverse.getCollectedAmount(receipt);
  if (buyer.contpaqiStatus === 'not_found' && isContpaqiConfigured(cfg)) {
    addIncident(
      syncRunId,
      null,
      receiptNumber,
      'NOMINA_CODE_MISSING',
      `Código ${buyer.customerCode} no existe en CONTPAQi: visible en portal, sin descuento en nómina hasta dar de alta el empleado.`,
      'warning'
    );
  }

  // Periodo/concepto CONTPAQi: solo si SQL está configurado
  const contpaqiReady = isContpaqiConfigured(cfg);
  const payrollCut = payrollCutForDate(receipt.created_at, settings.getPayrollCuts());
  const selectedPeriod = payrollCut?.period || null;
  let period = null;
  let periodNote = null;
  if (contpaqiReady && selectedPeriod?.id) {
    try {
      const periodCheck = await contpaqi.validatePeriodOpen(selectedPeriod.id);
      if (periodCheck.ok) {
        period = periodCheck.period;
      } else {
        periodNote = periodCheck.message;
        addIncident(syncRunId, null, receiptNumber, 'PERIOD_ISSUE', periodCheck.message, 'warning');
      }
    } catch (err) {
      periodNote = err.message;
      addIncident(syncRunId, null, receiptNumber, 'PERIOD_CHECK_ERROR', err.message, 'warning');
    }
  } else if (contpaqiReady) {
    periodNote = payrollCut
      ? `Periodo CONTPAQi sin seleccionar para ${payrollCut.name}`
      : 'La fecha de venta no pertenece a un corte de nómina configurado';
  }

  if (contpaqiReady && !cfg.concepto_id) {
    addIncident(
      syncRunId,
      null,
      receiptNumber,
      'CONCEPTO_MISSING',
      'Concepto no configurado; movimiento queda pendiente de validación nómina',
      'warning'
    );
  }

  const payload =
    contpaqiReady && period && buyer.employee && cfg.concepto_id
      ? contpaqi.buildNom10008Payload({
          periodoId: period.id,
          employeeId: buyer.employee.id,
          conceptoId: cfg.concepto_id,
          amount
        })
      : {
          table: 'NOM10008',
          fields: null,
          note: contpaqiReady
            ? `Pendiente CONTPAQi (${buyer.contpaqiStatus}). ${periodNote || ''}`.trim()
            : 'Modo portal (CONTPAQi no conectado)'
        };

  const detailParts = [
    'Registrado para el comprador (customer_code), no el cajero',
    `Portal: ${buyer.customerCode}`,
    paymentTypeCfg
      ? `Pago nómina: ${paymentTypeCfg.name || paymentTypeCfg.id}`
      : 'Tipo de pago nómina no configurado (se usó cobro total)',
    payrollCut ? `${payrollCut.name} (${payrollCut.startDay}–${payrollCut.endDay})` : null,
    buyer.contpaqiStatus === 'not_found'
      ? 'Sin empleado de nómina (código no está en CONTPAQi)'
      : null,
    contpaqiReady ? periodNote || null : 'Solo portal (sin CONTPAQi)'
  ].filter(Boolean);

  const movementId = withTransaction(() => {
    const result = run(
      `INSERT INTO movements (
        loyverse_receipt_number, loyverse_receipt_id, receipt_type, receipt_created_at,
        customer_id, customer_code, customer_name, employee_cashier_id,
        employee_code, employee_name, contpaqi_employee_id, amount,
        concepto_id, concepto_descripcion, periodo_id, periodo_numero, periodo_ejercicio,
        status, status_detail, contpaqi_payload, idempotency_key, raw_receipt_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'processing', ?, ?, ?, ?)`,
      [
        receiptNumber,
        receipt.id || null,
        receipt.receipt_type || 'SALE',
        receipt.created_at || null,
        buyer.customerId,
        buyer.customerCode,
        buyer.customerName,
        receipt.employee_id || null,
        buyer.customerCode,
        buyer.customerName,
        buyer.employee?.id || null,
        amount,
        cfg.concepto_id || null,
        cfg.concepto_descripcion || 'Deducción consumo POS',
        period?.id || null,
        period?.numero || null,
        period?.ejercicio || null,
        detailParts.join(' · '),
        JSON.stringify(payload),
        key,
        JSON.stringify(receipt)
      ]
    );
    return Number(result.lastInsertRowid);
  });

  try {
    let status = 'pending_validation';
    let statusDetail = detailParts.join(' · ');
    let writeMode = 'portal_only';
    let contpaqiMovtoId = null;

    if (payload.fields) {
      const writeResult = await contpaqi.tryInsertDeduction(payload);
      if (writeResult.written || writeResult.mode === 'already_exists') {
        status = 'applied';
        writeMode = writeResult.mode;
        contpaqiMovtoId = writeResult.contpaqiMovtoId || null;
      } else {
        status = 'pending_validation';
        writeMode = writeResult.mode;
      }
      statusDetail = `${statusDetail} · ${writeResult.message}`;
    } else if (contpaqiReady) {
      statusDetail = `${statusDetail} · Esperando CONTPAQi / validación de nómina`;
    } else {
      statusDetail = `${statusDetail} · Visible en portal`;
    }

    run(
      `UPDATE movements SET
        status = ?,
        status_detail = ?,
        contpaqi_movto_id = ?,
        contpaqi_write_mode = ?,
        updated_at = datetime('now')
       WHERE id = ?`,
      [status, statusDetail, contpaqiMovtoId, writeMode, movementId]
    );
    counters.deductionsCreated += 1;
    return { movementId, status, customerCode: buyer.customerCode, amount };
  } catch (err) {
    // Aunque falle escritura CONTPAQi, el movimiento ya existe: déjalo pendiente para el portal
    run(
      `UPDATE movements SET
        status = 'pending_validation',
        status_detail = ?,
        last_error = ?,
        contpaqi_write_mode = 'portal_only',
        retry_count = retry_count + 1,
        updated_at = datetime('now')
       WHERE id = ?`,
      [
        `${detailParts.join(' · ')} · Error CONTPAQi: ${err.message}`,
        err.message,
        movementId
      ]
    );
    counters.deductionsCreated += 1;
    addIncident(syncRunId, movementId, receiptNumber, 'WRITE_ERROR_PORTAL_KEPT', err.message, 'warning');
    return { movementId, status: 'pending_validation', customerCode: buyer.customerCode, amount };
  }
}

async function runSync({ triggerType = 'manual', dateFrom, dateTo, receipts: injected } = {}) {
  if (syncInProgress) {
    const err = new Error('Ya hay una sincronización en curso. Espera a que termine antes de iniciar otra o reiniciar la API.');
    err.status = 409;
    throw err;
  }
  syncInProgress = true;
  try {
  const started = Date.now();
  const startedAt = new Date().toISOString();
  const insert = run(
    `INSERT INTO sync_runs (trigger_type, started_at, result, date_from, date_to)
     VALUES (?, ?, 'running', ?, ?)`,
    [triggerType, startedAt, dateFrom || null, dateTo || null]
  );
  const syncRunId = Number(insert.lastInsertRowid);

  const counters = {
    receiptsFetched: 0,
    receiptsProcessed: 0,
    deductionsCreated: 0,
    errors: 0,
    duplicates: 0,
    retries: 0
  };

  try {
    let receipts = injected || [];
    if (!injected) {
      const options = {};
      if (dateFrom) options.createdAtMin = new Date(dateFrom).toISOString();
      if (dateTo) options.createdAtMax = new Date(dateTo).toISOString();
      if (!dateFrom && !dateTo) {
        const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
        options.updatedAtMin = since;
      }
      receipts = await loyverse.listAllReceiptsInRange(options);
    }
    counters.receiptsFetched = receipts.length;

    for (const receipt of receipts) {
      try {
        await processReceipt(receipt, syncRunId, counters);
      } catch (err) {
        counters.errors += 1;
        addIncident(syncRunId, null, receipt.receipt_number, 'PROCESS_ERROR', err.message);
      }
    }

    const failed = queryAll(
      `SELECT * FROM movements
       WHERE status = 'error' AND retry_count < 5
       ORDER BY id ASC LIMIT 50`
    );
    for (const mov of failed) {
      counters.retries += 1;
      try {
        const receipt = mov.raw_receipt_json ? JSON.parse(mov.raw_receipt_json) : null;
        if (!receipt) continue;
        run(`UPDATE movements SET status = 'retrying', updated_at = datetime('now') WHERE id = ?`, [
          mov.id
        ]);
        const stillOk = queryOne(
          `SELECT id FROM movements
           WHERE loyverse_receipt_number = ?
             AND status IN ('applied','pending_validation')
             AND id <> ?`,
          [mov.loyverse_receipt_number, mov.id]
        );
        if (stillOk) {
          run(
            `UPDATE movements SET status = 'duplicate', status_detail = 'Ya existe movimiento exitoso', updated_at = datetime('now') WHERE id = ?`,
            [mov.id]
          );
          continue;
        }
        await processReceipt(receipt, syncRunId, counters);
        run(
          `UPDATE movements SET status = 'superseded', updated_at = datetime('now') WHERE id = ? AND status = 'retrying'`,
          [mov.id]
        );
      } catch (err) {
        counters.errors += 1;
        run(
          `UPDATE movements SET status = 'error', last_error = ?, retry_count = retry_count + 1, updated_at = datetime('now') WHERE id = ?`,
          [err.message, mov.id]
        );
      }
    }

    const duration = Date.now() - started;
    const result = counters.errors > 0 ? 'completed_with_errors' : 'success';
    run(
      `UPDATE sync_runs SET
        finished_at = ?,
        duration_ms = ?,
        result = ?,
        receipts_fetched = ?,
        receipts_processed = ?,
        deductions_created = ?,
        errors_count = ?,
        retries_count = ?,
        detail_json = ?
       WHERE id = ?`,
      [
        new Date().toISOString(),
        duration,
        result,
        counters.receiptsFetched,
        counters.receiptsProcessed,
        counters.deductionsCreated,
        counters.errors,
        counters.retries,
        JSON.stringify(counters),
        syncRunId
      ]
    );

    return { syncRunId, result, ...counters, durationMs: duration };
  } catch (err) {
    run(
      `UPDATE sync_runs SET
        finished_at = ?,
        duration_ms = ?,
        result = 'failed',
        errors_count = ?,
        detail_json = ?
       WHERE id = ?`,
      [
        new Date().toISOString(),
        Date.now() - started,
        counters.errors + 1,
        JSON.stringify({ error: err.message, ...counters }),
        syncRunId
      ]
    );
    throw err;
  }
  } finally {
    syncInProgress = false;
  }
}

function getSyncState() {
  return { inProgress: syncInProgress };
}

async function processWebhookReceipt(receiptPayload) {
  let receipt = receiptPayload;
  if (receiptPayload?.receipt_number && !receiptPayload.total_money && !receiptPayload.payments) {
    receipt = await loyverse.getReceipt(receiptPayload.receipt_number);
  }
  // Procesa el recibo puntual (no solo sync por fechas)
  return runSync({
    triggerType: 'webhook',
    dateFrom: receipt.created_at || null,
    dateTo: receipt.created_at || null,
    receipts: [receipt]
  });
}

/**
 * Simula una venta estilo Loyverse para pruebas locales / sin token.
 * Útil antes de conectar el token real.
 */
async function simulateLoyverseSale({
  customerCode,
  customerName,
  amount,
  receiptNumber,
  customerId
}) {
  const code = String(customerCode || '').trim();
  if (!code) {
    const err = new Error('customerCode requerido');
    err.status = 400;
    throw err;
  }
  if (!(Number(amount) > 0)) {
    const err = new Error('amount debe ser > 0');
    err.status = 400;
    throw err;
  }

  const number = receiptNumber || `SIM-${Date.now()}`;
  const cfgRow = settings.getDecryptedSecrets().config;
  const payTypeId = cfgRow?.loyverse_payment_type_id || 'sim_payroll_payment';
  const payTypeName = cfgRow?.loyverse_payment_type_name || 'Descuento nómina';
  const receipt = {
    receipt_number: number,
    id: `sim_${number}`,
    receipt_type: 'SALE',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    customer_id: customerId || `sim_customer_${code}`,
    customer_code: code,
    customer_name: customerName || code,
    employee_id: 'cashier_sim_not_used',
    total_money: Number(amount),
    payments: [{
      payment_amount: Number(amount),
      payment_type_id: payTypeId,
      name: payTypeName,
      payment_type: payTypeName
    }],
    customer: {
      id: customerId || `sim_customer_${code}`,
      customer_code: code,
      name: customerName || code
    }
  };

  return runSync({
    triggerType: 'simulate',
    receipts: [receipt]
  });
}

module.exports = {
  runSync,
  processReceipt,
  processWebhookReceipt,
  simulateLoyverseSale,
  idempotencyKey,
  getSyncState,
  resolveBuyer,
  payrollCutForDate
};
