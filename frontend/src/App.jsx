import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth';
import Layout from './components/Layout';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Movements from './pages/Movements';
import Employees from './pages/Employees';
import Settings from './pages/Settings';
import Users from './pages/Users';
import PortalAccounts from './pages/PortalAccounts';
import PortalClaims from './pages/PortalClaims';

function PrivateRoute({ children, roles }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="login-page"><div className="login-card">Cargando…</div></div>;
  if (!user) return <Navigate to="/login" replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to="/" replace />;
  return children;
}

export default function App() {
  const { user, loading } = useAuth();
  if (loading) {
    return <div className="login-page"><div className="login-card">Cargando…</div></div>;
  }

  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/" replace /> : <Login />} />
      <Route
        path="/"
        element={
          <PrivateRoute>
            <Layout />
          </PrivateRoute>
        }
      >
        <Route index element={<Dashboard />} />
        <Route path="movimientos" element={<Movements />} />
        <Route path="empleados" element={<Employees />} />
        <Route path="gastos" element={<PortalAccounts />} />
        <Route path="portal-reclamos" element={<PortalClaims />} />
        <Route path="cancelaciones" element={<Navigate to="/portal-reclamos" replace />} />
        <Route path="sincronizaciones" element={<Navigate to="/" replace />} />
        <Route
          path="configuracion"
          element={
            <PrivateRoute roles={['admin', 'autorizador']}>
              <Settings />
            </PrivateRoute>
          }
        />
        <Route
          path="usuarios"
          element={
            <PrivateRoute roles={['admin', 'autorizador']}>
              <Users />
            </PrivateRoute>
          }
        />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
