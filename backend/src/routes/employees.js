const express = require('express');
const { authenticate, requireStaff } = require('../middleware/auth');
const { queryAll, queryOne } = require('../db');
const contpaqi = require('../services/contpaqiService');
const accounts = require('../services/portalAccountService');

const router = express.Router();
router.use(authenticate, requireStaff);

function movementStatsByCode() {
  const rows = queryAll(
    `SELECT employee_code AS codigo,
            MAX(employee_name) AS nombre,
            COUNT(*) AS movimientos,
            SUM(CASE WHEN status IN ('applied','pending_validation','processing') THEN amount ELSE 0 END) AS acumulado
     FROM movements
     WHERE employee_code IS NOT NULL AND TRIM(employee_code) <> ''
     GROUP BY employee_code`
  );
  const map = new Map();
  for (const r of rows) map.set(String(r.codigo).trim(), r);
  return map;
}

function mergeEmployeeRow(base, extra = {}) {
  return {
    codigo: base.codigo,
    nombre: base.nombre || extra.nombre || base.codigo,
    departamento: base.departamento || extra.departamento || '',
    puesto: base.puesto || extra.puesto || '',
    movimientos: Number(base.movimientos || extra.movimientos || 0),
    acumulado: Number(base.acumulado || extra.acumulado || 0),
    fuente: base.fuente || extra.fuente || 'app',
    estado: base.estado || extra.estado || 'A',
    portalAccountId: base.portalAccountId ?? extra.portalAccountId ?? null
  };
}

router.get('/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  const stats = movementStatsByCode();
  const portal = accounts.listAccounts({ q: q || undefined });

  let remote = [];
  try {
    if (q) {
      remote = await contpaqi.searchEmployees(q);
    } else {
      remote = await contpaqi.listEmployeesOrg();
    }
  } catch {
    remote = [];
  }

  const byCode = new Map();

  for (const p of portal) {
    const codigo = String(p.customerCode || '').trim();
    if (!codigo) continue;
    const st = stats.get(codigo);
    byCode.set(
      codigo,
      mergeEmployeeRow({
        codigo,
        nombre: p.fullName,
        departamento: p.departamento,
        puesto: p.puesto,
        movimientos: st?.movimientos || 0,
        acumulado: st?.acumulado || 0,
        fuente: 'portal',
        estado: p.active ? 'A' : 'B',
        portalAccountId: p.id
      })
    );
  }

  for (const r of remote) {
    const codigo = String(r.codigo || '').trim();
    if (!codigo) continue;
    const prev = byCode.get(codigo);
    const st = stats.get(codigo);
    byCode.set(
      codigo,
      mergeEmployeeRow(
        {
          codigo,
          nombre: r.nombre || prev?.nombre,
          departamento: r.departamento || prev?.departamento,
          puesto: r.puesto || prev?.puesto,
          movimientos: st?.movimientos || prev?.movimientos || 0,
          acumulado: st?.acumulado || prev?.acumulado || 0,
          fuente: prev ? 'portal+nomina' : 'nomina',
          estado: r.estado || 'A',
          portalAccountId: prev?.portalAccountId ?? null
        },
        prev
      )
    );
  }

  // Incluir códigos que solo tienen movimientos
  for (const [codigo, st] of stats.entries()) {
    if (byCode.has(codigo)) continue;
    if (q && !codigo.toLowerCase().includes(q.toLowerCase()) && !String(st.nombre || '').toLowerCase().includes(q.toLowerCase())) {
      continue;
    }
    byCode.set(
      codigo,
      mergeEmployeeRow({
        codigo,
        nombre: st.nombre || codigo,
        movimientos: st.movimientos,
        acumulado: st.acumulado,
        fuente: 'movimientos'
      })
    );
  }

  let employees = [...byCode.values()];
  if (q) {
    const term = q.toLowerCase();
    employees = employees.filter(
      (e) =>
        e.codigo.toLowerCase().includes(term) ||
        String(e.nombre || '').toLowerCase().includes(term) ||
        String(e.departamento || '').toLowerCase().includes(term) ||
        String(e.puesto || '').toLowerCase().includes(term)
    );
  }

  employees.sort((a, b) => String(a.codigo).localeCompare(String(b.codigo), 'es'));

  res.json({
    employees,
    contpaqiEmployees: remote,
    mock: Boolean(contpaqi.useMockEmployees && contpaqi.useMockEmployees())
  });
});

router.get('/:code/history', (req, res) => {
  const code = String(req.params.code);
  const movements = queryAll(
    `SELECT id, loyverse_receipt_number, receipt_created_at, amount, concepto_descripcion,
            periodo_numero, periodo_ejercicio, status, status_detail, contpaqi_movto_id,
            contpaqi_write_mode, created_at
     FROM movements
     WHERE employee_code = ? OR customer_code = ?
     ORDER BY COALESCE(receipt_created_at, created_at) DESC`,
    [code, code]
  );

  const byPeriod = queryAll(
    `SELECT periodo_id, periodo_numero, periodo_ejercicio,
            SUM(CASE WHEN status IN ('applied','pending_validation') THEN amount ELSE 0 END) AS total,
            SUM(CASE WHEN status = 'applied' THEN 1 ELSE 0 END) AS aplicados,
            SUM(CASE WHEN status = 'pending_validation' THEN 1 ELSE 0 END) AS pendientes,
            SUM(CASE WHEN status IN ('cancelled','reverted') THEN 1 ELSE 0 END) AS cancelados,
            SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END) AS errores
     FROM movements
     WHERE employee_code = ? OR customer_code = ?
     GROUP BY periodo_id, periodo_numero, periodo_ejercicio
     ORDER BY periodo_ejercicio DESC, periodo_numero DESC`,
    [code, code]
  );

  let profile = queryOne(
    `SELECT employee_code, employee_name, contpaqi_employee_id
     FROM movements WHERE employee_code = ? OR customer_code = ? ORDER BY id DESC LIMIT 1`,
    [code, code]
  );

  const accountRow = accounts.getAccountByCode(code);
  const account = accountRow ? accounts.toPublicAccount(accountRow) : null;
  if (!profile && account) {
    profile = {
      employee_code: account.customerCode,
      employee_name: account.fullName,
      contpaqi_employee_id: null
    };
  }

  const counts = queryOne(
    `SELECT
       COUNT(*) AS total,
       SUM(CASE WHEN status = 'pending_validation' THEN 1 ELSE 0 END) AS pendientes,
       SUM(CASE WHEN status = 'applied' THEN 1 ELSE 0 END) AS aplicados,
       SUM(CASE WHEN status IN ('error','needs_intervention','needs_cancellation_review') THEN 1 ELSE 0 END) AS conProblema,
       SUM(CASE WHEN status IN ('applied','pending_validation','processing') THEN amount ELSE 0 END) AS acumuladoActivo,
       MAX(COALESCE(receipt_created_at, created_at)) AS ultimaCompra
     FROM movements
     WHERE employee_code = ? OR customer_code = ?`,
    [code, code]
  );

  const lastMovement = movements[0] || null;

  res.json({
    profile,
    account,
    movements,
    byPeriod,
    summary: {
      codigo: code,
      nombre: profile?.employee_name || account?.fullName || code,
      departamento: account?.departamento || '',
      puesto: account?.puesto || '',
      portalActivo: account ? account.active : false,
      tienePortal: Boolean(account),
      usado: account?.balance?.used ?? Number(counts?.acumuladoActivo || 0),
      movimientos: Number(counts?.total || 0),
      pendientes: Number(counts?.pendientes || 0),
      aplicados: Number(counts?.aplicados || 0),
      conProblema: Number(counts?.conProblema || 0),
      ultimaCompra: counts?.ultimaCompra || null,
      ultimoFolio: lastMovement?.loyverse_receipt_number || null,
      ultimoImporte: lastMovement?.amount ?? null,
      ultimoEstado: lastMovement?.status || null,
      enNomina: Boolean(profile?.contpaqi_employee_id)
    }
  });
});

module.exports = router;
