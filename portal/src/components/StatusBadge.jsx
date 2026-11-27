const MAP = {
  applied: ['ok', 'Aplicada'],
  pending_validation: ['warn', 'Pendiente'],
  processing: ['warn', 'Procesando'],
  error: ['err', 'Error'],
  cancelled: ['ok', 'Devuelto'],
  reverted: ['ok', 'Devuelto'],
  pending: ['warn', 'Pendiente'],
  approved: ['ok', 'Aceptado'],
  rejected: ['err', 'Rechazado'],
  resolved: ['ok', 'Resuelto'],
  refunded: ['ok', 'Devuelto'],
  refund_pending: ['warn', 'Devolución pendiente'],
  needs_intervention: ['err', 'Intervención'],
  needs_cancellation_review: ['warn', 'Revisión'],
  pending_authorization: ['warn', 'Pendiente autorización'],
  executed: ['ok', 'Ejecutada']
};

/** Estado visible del reclamo según claim + cancelación + movimiento. */
export function claimDisplayStatus(claim) {
  if (!claim) return null;
  if (claim.status === 'pending') return 'pending';
  if (claim.status === 'rejected') return 'rejected';
  if (claim.status === 'approved') {
    const mov = claim.movement_status;
    const can = claim.cancellation_status;
    if (['cancelled', 'reverted'].includes(mov) || can === 'executed') return 'refunded';
    if (can === 'pending_authorization') return 'refund_pending';
    if (can === 'needs_intervention' || mov === 'needs_intervention') return 'needs_intervention';
    return 'approved';
  }
  return claim.status;
}

export function claimStatusHint(claim) {
  const key = claimDisplayStatus(claim);
  if (key === 'refunded') {
    return 'El importe ya no se incluye en tu gasto acumulado.';
  }
  if (key === 'refund_pending') {
    return 'Reclamo aceptado; la cancelación espera una segunda autorización. El movimiento aún cuenta en tu gasto acumulado.';
  }
  if (key === 'approved' && !claim.movement_id) {
    return 'Reclamo aceptado.';
  }
  if (key === 'approved') {
    return 'Reclamo aceptado. Si aplica cancelar el descuento, se gestiona aparte.';
  }
  if (key === 'needs_intervention') {
    return 'Requiere intervención manual en nómina; el gasto se actualizará cuando se resuelva.';
  }
  return null;
}

export default function StatusBadge({ status }) {
  const [cls, label] = MAP[status] || ['muted', status || '—'];
  return <span className={`badge ${cls}`}>{label}</span>;
}
