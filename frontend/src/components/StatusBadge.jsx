const map = {
  applied: ['ok', 'Aplicada'],
  pending_validation: ['warn', 'Pendiente nómina'],
  pending_authorization: ['warn', 'Pendiente autorización'],
  pending: ['warn', 'Pendiente'],
  pendiente: ['warn', 'Pendiente'],
  processing: ['muted', 'Procesando'],
  error: ['err', 'Error'],
  duplicate: ['muted', 'Duplicado'],
  cancelled: ['muted', 'Cancelada'],
  reverted: ['muted', 'Revertida'],
  needs_intervention: ['err', 'Requiere revisión'],
  needs_cancellation_review: ['warn', 'Revisar cancelación'],
  executed: ['ok', 'Ejecutada'],
  approved: ['ok', 'Aceptado'],
  aceptado: ['ok', 'Aceptado'],
  rejected: ['err', 'Rechazado'],
  rechazado: ['err', 'Rechazado'],
  failed: ['err', 'Fallida'],
  success: ['ok', 'Éxito'],
  completed_with_errors: ['warn', 'Con errores']
};

export default function StatusBadge({ status }) {
  const [cls, label] = map[status] || ['muted', status || '—'];
  return <span className={`badge ${cls}`}>{label}</span>;
}
