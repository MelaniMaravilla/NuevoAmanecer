import { Navigate } from 'react-router-dom';

/** Redirige al módulo unificado Reclamos. */
export default function Cancellations() {
  return <Navigate to="/portal-reclamos" replace />;
}
