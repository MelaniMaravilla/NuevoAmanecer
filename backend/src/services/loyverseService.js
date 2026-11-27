const { getDecryptedSecrets, setLoyverseTestResult, setWebhookId } = require('./settingsService');
const config = require('../config');

const BASE_URL = 'https://api.loyverse.com/v1.0';

async function loyverseFetch(pathname, options = {}) {
  const { loyverseToken } = getDecryptedSecrets();
  if (!loyverseToken) {
    const err = new Error('Token de Loyverse no configurado');
    err.code = 'LOYVERSE_TOKEN_MISSING';
    throw err;
  }
  const url = pathname.startsWith('http') ? pathname : `${BASE_URL}${pathname}`;
  const res = await fetch(url, {
    ...options,
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: `Bearer ${loyverseToken}`,
      ...(options.headers || {})
    }
  });
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = { raw: text };
  }
  if (!res.ok) {
    const err = new Error(body?.errors?.[0]?.details || body?.message || `Loyverse HTTP ${res.status}`);
    err.status = res.status;
    err.body = body;
    throw err;
  }
  return body;
}

async function testConnection() {
  try {
    const stores = await loyverseFetch('/stores?limit=1');
    setLoyverseTestResult(true, `Conexión OK. Tiendas visibles: ${(stores.stores || []).length}`);
    return { ok: true, message: 'Conexión Loyverse válida', stores: stores.stores || [] };
  } catch (err) {
    setLoyverseTestResult(false, err.message);
    return { ok: false, message: err.message };
  }
}

async function getCustomer(customerId) {
  if (!customerId) return null;
  return loyverseFetch(`/customers/${customerId}`);
}

async function listCustomers({ limit = 50, cursor, email, customerCode } = {}) {
  const params = new URLSearchParams();
  params.set('limit', String(Math.min(limit, 250)));
  if (cursor) params.set('cursor', cursor);
  // La API oficial lista clientes; filtramos en cliente si se pide código
  const page = await loyverseFetch(`/customers?${params.toString()}`);
  let customers = page.customers || [];
  if (customerCode) {
    const code = String(customerCode).trim().toLowerCase();
    customers = customers.filter(
      (c) => String(c.customer_code || c.code || '').trim().toLowerCase() === code
    );
  }
  if (email) {
    const e = String(email).trim().toLowerCase();
    customers = customers.filter((c) => String(c.email || '').toLowerCase() === e);
  }
  return { customers, cursor: page.cursor };
}

async function findCustomerByCode(customerCode) {
  const code = String(customerCode || '').trim();
  if (!code) return null;
  // Recorre páginas hasta encontrar (límite práctico)
  let cursor;
  let guard = 0;
  do {
    const page = await listCustomers({ limit: 250, cursor });
    const hit = (page.customers || []).find(
      (c) => String(c.customer_code || c.code || '').trim() === code
    );
    if (hit) return hit;
    cursor = page.cursor;
    guard += 1;
  } while (cursor && guard < 20);
  return null;
}

async function listReceipts({ createdAtMin, createdAtMax, updatedAtMin, updatedAtMax, limit = 50, cursor } = {}) {
  const params = new URLSearchParams();
  params.set('limit', String(Math.min(limit, 250)));
  if (createdAtMin) params.set('created_at_min', createdAtMin);
  if (createdAtMax) params.set('created_at_max', createdAtMax);
  if (updatedAtMin) params.set('updated_at_min', updatedAtMin);
  if (updatedAtMax) params.set('updated_at_max', updatedAtMax);
  if (cursor) params.set('cursor', cursor);
  return loyverseFetch(`/receipts?${params.toString()}`);
}

async function getReceipt(receiptNumber) {
  return loyverseFetch(`/receipts/${encodeURIComponent(receiptNumber)}`);
}

async function listAllReceiptsInRange(options = {}) {
  const all = [];
  let cursor;
  do {
    const page = await listReceipts({ ...options, cursor, limit: 250 });
    all.push(...(page.receipts || []));
    cursor = page.cursor;
  } while (cursor);
  return all;
}

async function listPaymentTypes() {
  const page = await loyverseFetch('/payment_types?limit=250');
  return {
    paymentTypes: (page.payment_types || []).map((p) => ({
      id: p.id,
      name: p.name,
      type: p.type,
      stores: p.stores || []
    }))
  };
}

/** Loyverse usa money_amount en receipts; payment_amount aparece en algunos mocks/docs. */
function paymentMoney(payment) {
  if (!payment) return 0;
  const n = Number(
    payment.money_amount ?? payment.payment_amount ?? payment.amount ?? 0
  );
  return Number.isFinite(n) ? n : 0;
}

function normalizeLabel(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Importe realmente cobrado: suma de payments (si existen),
 * con fallback a total_money.
 */
function getCollectedAmount(receipt) {
  const totalFallback = Number(receipt?.total_money ?? receipt?.total ?? 0);
  if (Array.isArray(receipt?.payments) && receipt.payments.length > 0) {
    const sum = receipt.payments.reduce((acc, p) => acc + paymentMoney(p), 0);
    // Si la API trae payments sin importe usable, no descartar la venta
    if (sum > 0) return sum;
    if (totalFallback > 0) return totalFallback;
    return 0;
  }
  return Number.isFinite(totalFallback) ? totalFallback : 0;
}

function paymentMatchesType(payment, paymentTypeId, paymentTypeName) {
  if (!payment) return false;
  const id = String(payment.payment_type_id || payment.paymentTypeId || '').trim();
  const name = normalizeLabel(payment.name || payment.payment_type || '');
  if (paymentTypeId && id && id === String(paymentTypeId).trim()) return true;
  if (paymentTypeName && name && name === normalizeLabel(paymentTypeName)) return true;
  return false;
}

/**
 * Si hay tipo de pago de nómina configurado, solo suma esos pagos.
 * Si no hay configuración, usa el cobro total (compatibilidad).
 */
function getPayrollDeductionAmount(receipt, paymentType) {
  const total = getCollectedAmount(receipt);
  if (!paymentType?.id && !paymentType?.name) {
    return { amount: total, filtered: false, matchedPayments: 0 };
  }
  const payments = Array.isArray(receipt.payments) ? receipt.payments : [];
  const matched = payments.filter((p) => paymentMatchesType(p, paymentType.id, paymentType.name));
  let amount = matched.reduce((sum, p) => sum + paymentMoney(p), 0);
  // Si coincidió por tipo pero el payment vino sin money_amount, usar total
  if (matched.length > 0 && !(amount > 0) && total > 0) amount = total;
  return { amount, filtered: true, matchedPayments: matched.length };
}

function isRefundOrCancellation(receipt) {
  const type = String(receipt.receipt_type || '').toLowerCase();
  if (type.includes('refund') || type.includes('return')) return true;
  if (receipt.refund_for || Number(receipt.total_money) < 0) return true;
  if (Array.isArray(receipt.payments) && receipt.payments.some((p) => paymentMoney(p) < 0)) {
    return true;
  }
  return false;
}

function describeInvalidSale(receipt) {
  if (!receipt) return 'Ticket vacío';
  if (isRefundOrCancellation(receipt)) return 'Es devolución/cancelación, no una venta cobrada';
  if (!receipt.customer_id) {
    return 'La venta no tiene cliente asignado en Loyverse (elija el colaborador en caja)';
  }
  if (!(getCollectedAmount(receipt) > 0)) {
    return 'La venta no tiene importe cobrado (money_amount / total_money)';
  }
  return 'Venta no válida para descuento a nómina';
}

function isValidChargedSale(receipt) {
  if (!receipt) return false;
  if (isRefundOrCancellation(receipt)) return false;
  if (!(getCollectedAmount(receipt) > 0)) return false;
  // Sin customer_id no se puede aplicar deducción al comprador
  if (!receipt.customer_id) return false;
  return true;
}

async function ensureWebhook() {
  if (!config.webhookBaseUrl) {
    return { ok: false, message: 'WEBHOOK_BASE_URL no configurada; use sincronización periódica' };
  }
  const url = `${config.webhookBaseUrl.replace(/\/$/, '')}/api/webhooks/loyverse`;
  try {
    const merchant = await loyverseFetch('/merchant');
    const merchantId = merchant.id || merchant.merchant_id;
    const created = await loyverseFetch('/webhooks/', {
      method: 'POST',
      body: JSON.stringify({
        merchant_id: merchantId,
        url,
        type: 'receipts.update',
        status: 'ENABLED'
      })
    });
    setWebhookId(created.id);
    return { ok: true, webhook: created };
  } catch (err) {
    return { ok: false, message: err.message };
  }
}

module.exports = {
  testConnection,
  getCustomer,
  listCustomers,
  findCustomerByCode,
  listPaymentTypes,
  getPayrollDeductionAmount,
  paymentMatchesType,
  listReceipts,
  getReceipt,
  listAllReceiptsInRange,
  getCollectedAmount,
  isRefundOrCancellation,
  isValidChargedSale,
  describeInvalidSale,
  normalizeLabel,
  paymentMoney,
  ensureWebhook,
  loyverseFetch
};
