import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../auth';

const links = [
  { to: '/', label: 'Inicio', roles: ['admin', 'autorizador'] },
  { to: '/movimientos', label: 'Movimientos', roles: ['admin', 'autorizador'] },
  { to: '/gastos', label: 'Gastos', roles: ['admin', 'autorizador'] },
  { to: '/portal-reclamos', label: 'Reclamos', roles: ['admin', 'autorizador'] },
  { to: '/empleados', label: 'Empleados', roles: ['admin', 'autorizador'] },
  { to: '/configuracion', label: 'Configuración', roles: ['admin', 'autorizador'] },
  { to: '/usuarios', label: 'Usuarios', roles: ['admin', 'autorizador'] }
];

export default function Layout() {
  const { user, logout } = useAuth();
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark" aria-hidden />
          <div>
            <h1>Nuevo Amanecer</h1>
            <span>Nómina · Loyverse</span>
          </div>
        </div>
        <nav className="nav" aria-label="Principal">
          {links
            .filter((l) => l.roles.includes(user.role))
            .map((l) => (
              <NavLink key={l.to} to={l.to} end={l.to === '/'}>
                {l.label}
              </NavLink>
            ))}
        </nav>
        <div className="sidebar-foot">
          <strong>{user.fullName || user.username}</strong>
          <span className="role-chip">
            {user.role === 'admin' ? 'Administrador'
              : user.role === 'autorizador' ? 'Autorizador'
              : user.role}
          </span>
          <button className="btn secondary" type="button" onClick={logout} style={{ width: '100%' }}>
            Cerrar sesión
          </button>
        </div>
      </aside>
      <main className="main">
        <Outlet />
      </main>
    </div>
  );
}
