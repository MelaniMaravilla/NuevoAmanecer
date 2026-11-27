import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth';
import Shell from './components/Shell';
import Login from './pages/Login';
import Home from './pages/Home';
import History from './pages/History';
import Profile from './pages/Profile';

function Private({ children }) {
  const { account, loading } = useAuth();
  if (loading) return <div className="center-screen">Cargando…</div>;
  if (!account) return <Navigate to="/login" replace />;
  return children;
}

export default function App() {
  const { account, loading } = useAuth();
  if (loading) return <div className="center-screen">Cargando…</div>;

  return (
    <Routes>
      <Route path="/login" element={account ? <Navigate to="/" replace /> : <Login />} />
      <Route
        path="/"
        element={
          <Private>
            <Shell />
          </Private>
        }
      >
        <Route index element={<Home />} />
        <Route path="historial" element={<History />} />
        <Route path="reclamos" element={<Navigate to="/historial?vista=reclamos" replace />} />
        <Route path="perfil" element={<Profile />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
