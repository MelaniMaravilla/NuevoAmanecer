import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../auth';

function IconHome() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden>
      <path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1v-9.5Z" />
    </svg>
  );
}
function IconList() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden>
      <path d="M8 7h12M8 12h12M8 17h12" />
      <path d="M4 7h.01M4 12h.01M4 17h.01" />
    </svg>
  );
}
function IconProfile() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden>
      <circle cx="12" cy="8" r="3.25" />
      <path d="M5.5 19.5c1.6-3 4-4.5 6.5-4.5s4.9 1.5 6.5 4.5" />
    </svg>
  );
}

const links = [
  { to: '/', end: true, label: 'Inicio', Icon: IconHome },
  { to: '/historial', label: 'Historial', Icon: IconList },
  { to: '/perfil', label: 'Perfil', Icon: IconProfile }
];

export default function Shell() {
  const { account, logout } = useAuth();
  const firstName = account?.fullName?.split(' ')[0] || 'bienvenido/a';

  return (
    <div className="app">
      <aside className="side-nav" aria-label="Navegación escritorio">
        <div className="side-brand">
          <div className="sun" aria-hidden />
          <div>
            <strong>Nuevo Amanecer</strong>
            <span>Mi consumo</span>
          </div>
        </div>
        <nav className="side-links">
          {links.map(({ to, end, label, Icon }) => (
            <NavLink key={to} to={to} end={end}>
              <span className="nav-ico"><Icon /></span>
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="side-foot">
          <div className="side-user">
            <strong>{account?.fullName || 'Colaborador'}</strong>
            <span>{account?.customerCode || '—'}</span>
          </div>
          <button className="btn secondary" type="button" onClick={logout} style={{ width: '100%' }}>
            Salir
          </button>
        </div>
      </aside>

      <div className="app-main">
        <header className="top top-mobile">
          <div className="brand-row">
            <div className="sun" aria-hidden />
            <div>
              <h1>Nuevo Amanecer</h1>
              <span>Hola, {firstName}</span>
            </div>
          </div>
          <button className="btn-logout" type="button" onClick={logout}>
            Salir
          </button>
        </header>

        <header className="top-desktop">
          <div>
            <h2 className="page-greeting">Hola, {firstName}</h2>
            <p className="muted" style={{ margin: '0.2rem 0 0' }}>
              Consulta tus gastos y tus compras
            </p>
          </div>
        </header>

        <div className="app-content">
          <Outlet />
        </div>
      </div>

      <nav className="bottom-nav" aria-label="Navegación">
        {links.map(({ to, end, label, Icon }) => (
          <NavLink key={to} to={to} end={end}>
            <span className="nav-ico"><Icon /></span>
            {label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
