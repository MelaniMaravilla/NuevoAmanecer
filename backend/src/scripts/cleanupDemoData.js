require('dotenv').config({ path: require('path').resolve(__dirname, '../../../.env') });
const { getDb, queryAll, run, withTransaction } = require('../db');

/**
 * Deja solo clientes/movimientos reales de Loyverse (códigos NOM-*).
 */
getDb();

const KEEP = new Set(['NOM-001', 'NOM-082', 'NOM-877']);

function isDemoMovement(m) {
  const code = String(m.employee_code || m.customer_code || '').trim();
  const folio = String(m.loyverse_receipt_number || '');
  const key = String(m.idempotency_key || '');
  if (folio.startsWith('R-DEMO') || folio.startsWith('SIM-') || folio.startsWith('R-LIVE-CHECK')) return true;
  if (key.startsWith('demo:')) return true;
  if (!KEEP.has(code)) return true;
  return false;
}

withTransaction(() => {
  for (const m of queryAll(
    'SELECT id, loyverse_receipt_number, employee_code, customer_code, idempotency_key FROM movements'
  )) {
    if (!isDemoMovement(m)) continue;
    run('DELETE FROM cancellation_requests WHERE movement_id = ?', [m.id]);
    run('DELETE FROM refund_claims WHERE movement_id = ?', [m.id]);
    run('DELETE FROM sync_incidents WHERE movement_id = ?', [m.id]);
    run('DELETE FROM movements WHERE id = ?', [m.id]);
    console.log(`Movimiento eliminado: #${m.id} ${m.loyverse_receipt_number} (${m.employee_code || m.customer_code})`);
  }

  for (const a of queryAll('SELECT id, customer_code FROM employee_accounts')) {
    const code = String(a.customer_code || '').trim();
    if (KEEP.has(code)) continue;
    run('DELETE FROM refund_claims WHERE employee_account_id = ?', [a.id]);
    run('DELETE FROM employee_accounts WHERE id = ?', [a.id]);
    console.log(`Cuenta portal eliminada: ${code}`);
  }

  try {
    run(
      `DELETE FROM contpaqi_mock_employees
       WHERE codigo NOT IN ('NOM-001','NOM-082','NOM-877')`
    );
    console.log('Catálogo mock CONTPAQi: solo NOM-*');
  } catch (err) {
    console.log('Mock CONTPAQi:', err.message);
  }
});

console.log('--- Queda ---');
console.log(
  'Cuentas:',
  queryAll('SELECT customer_code, full_name FROM employee_accounts ORDER BY customer_code')
);
console.log(
  'Movimientos:',
  queryAll(
    'SELECT id, loyverse_receipt_number, employee_code, amount, status FROM movements ORDER BY id'
  )
);
console.log('Limpieza completada');
