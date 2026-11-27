import { Navigate } from 'react-router-dom';

/** La página de listado completo se retiró; el resumen vive en Inicio. */
export default function SyncHistory() {
  return <Navigate to="/" replace />;
}
