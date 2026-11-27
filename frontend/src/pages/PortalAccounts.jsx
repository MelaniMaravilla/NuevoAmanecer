import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import Modal from '../components/Modal';
import Pagination, { useClientPagination } from '../components/Pagination';
import ExportMenu from '../components/ExportMenu';

function money(n) {
  return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(n || 0);
}

function IconImport() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M12 21V9" strokeLinecap="round" />
      <path d="M7 13l5-5 5 5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M5 3h14" strokeLinecap="round" />
    </svg>
  );
}

function accountToEdit(a) {
  return {
    id: a.id,
    customerCode: a.customerCode,
    fullName: a.fullName,
    used: a.balance.used,
    departamento: a.departamento || '',
    puesto: a.puesto || '',
    email: a.email || '',
    phone: a.phone || '',
    active: a.active
  };
}

export default function PortalAccounts() {
  const [accounts, setAccounts] = useState([]);
  const [orgFilters, setOrgFilters] = useState({ departamentos: [], puestos: [] });
  const [q, setQ] = useState('');
  const [departamento, setDepartamento] = useState('');
  const [puesto, setPuesto] = useState('');
  const [edit, setEdit] = useState(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState('');

  const filterKey = `${q}|${departamento}|${puesto}|${accounts.length}`;
  const { page, setPage, pageSize, total, totalPages, pageItems } = useClientPagination(accounts, {
    pageSize: 20,
    resetKey: filterKey
  });

  async function load() {
    const qs = new URLSearchParams();
    if (q.trim()) qs.set('q', q.trim());
    if (departamento) qs.set('departamento', departamento);
    if (puesto) qs.set('puesto', puesto);
    const data = await api(`/api/admin/portal/accounts?${qs}`);
    setAccounts(data.accounts || []);
    if (data.filters) setOrgFilters(data.filters);
  }

  async function importLoyverseCustomers() {
    setBusy('import');
    setError('');
    try {
      const data = await api('/api/admin/portal/accounts/import-loyverse', {
        method: 'POST',
        body: {}
      });
      setMsg(data.message || 'Clientes importados');
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  useEffect(() => { load().catch((e) => setError(e.message)); }, []);

  async function saveEdit() {
    try {
      await api(`/api/admin/portal/accounts/${edit.id}`, {
        method: 'PATCH',
        body: {
          fullName: edit.fullName,
          email: edit.email,
          phone: edit.phone,
          active: edit.active
        }
      });
      setEdit(null);
      setMsg('Cuenta actualizada');
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <>
      <div className="topbar">
        <div>
          <h2>Gastos de empleados</h2>
        </div>
      </div>

      <p className="page-tip">
        Gasto acumulado que se descontará de nómina. Edite el correo de acceso o active la cuenta.
        La contraseña se restablece en Empleados.
      </p>

      {error && <div className="alert" style={{ marginBottom: '1rem' }}>{error}</div>}
      {msg && <div className="alert info" style={{ marginBottom: '1rem' }}>{msg}</div>}

      <div className="toolbar-row" role="toolbar" aria-label="Filtros y acciones de gastos">
        <input
          className="toolbar-grow"
          placeholder="Buscar"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <select
          value={departamento}
          onChange={(e) => setDepartamento(e.target.value)}
          aria-label="Departamento"
        >
          <option value="">Todos los departamentos</option>
          {orgFilters.departamentos.map((d) => (
            <option key={d} value={d}>{d}</option>
          ))}
        </select>
        <select value={puesto} onChange={(e) => setPuesto(e.target.value)} aria-label="Puesto">
          <option value="">Todos los puestos</option>
          {orgFilters.puestos.map((p) => (
            <option key={p} value={p}>{p}</option>
          ))}
        </select>
        <button className="btn compact" type="button" onClick={() => load().catch((err) => setError(err.message))}>
          Filtrar
        </button>
        <span className="toolbar-sep" aria-hidden="true" />
        <button
          className="btn compact secondary icon"
          type="button"
          disabled={!!busy}
          onClick={importLoyverseCustomers}
          title={busy === 'import' ? 'Importando clientes Loyverse…' : 'Importar clientes Loyverse'}
          aria-label={busy === 'import' ? 'Importando clientes Loyverse' : 'Importar clientes Loyverse'}
        >
          <IconImport />
        </button>
        <ExportMenu
          title="Gastos de empleados"
          filename={`gastos-empleados-${new Date().toISOString().slice(0, 10)}`}
          rows={accounts}
          columns={[
            { label: 'Número de empleado', value: 'customerCode' },
            { label: 'Nombre', value: 'fullName' },
            { label: 'Correo', value: (a) => a.email || '' },
            { label: 'Departamento', value: (a) => a.departamento || '' },
            { label: 'Puesto', value: (a) => a.puesto || '' },
            { label: 'Gasto acumulado', value: (a) => a.balance.used, pdfValue: (a) => money(a.balance.used) },
            { label: 'Activo', value: (a) => a.active ? 'Sí' : 'No' }
          ]}
        />
      </div>

      <div className="panel">
        <div className="panel-header"><h3>Cuentas ({accounts.length})</h3></div>
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Código</th>
                <th>Nombre</th>
                <th>Correo</th>
                <th>Depto</th>
                <th>Puesto</th>
                <th>Gasto acumulado</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {accounts.length === 0 && <tr><td colSpan="7" className="empty">Sin cuentas</td></tr>}
              {pageItems.map((a) => (
                <tr
                  key={a.id}
                  className={`clickable${edit?.id === a.id ? ' is-active' : ''}`}
                  onClick={() => setEdit(accountToEdit(a))}
                >
                  <td>{a.customerCode}</td>
                  <td>{a.fullName}</td>
                  <td>{a.email || '—'}</td>
                  <td className="muted">{a.departamento || '—'}</td>
                  <td className="muted">{a.puesto || '—'}</td>
                  <td>{money(a.balance.used)}</td>
                  <td onClick={(e) => e.stopPropagation()}>
                    <button
                      className="btn compact secondary"
                      type="button"
                      onClick={() => setEdit(accountToEdit(a))}
                    >
                      Editar cuenta
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pagination
          page={page}
          totalPages={totalPages}
          total={total}
          pageSize={pageSize}
          onPageChange={setPage}
        />
      </div>

      {edit && (
        <Modal
          title={`Cuenta · ${edit.fullName}`}
          onClose={() => setEdit(null)}
          footer={
            <>
              <button className="btn secondary" type="button" onClick={() => setEdit(null)}>Cerrar</button>
              <button className="btn" type="button" onClick={saveEdit}>Guardar</button>
            </>
          }
        >
          <p style={{ marginTop: 0 }}>
            <strong>{edit.customerCode}</strong>
            {(edit.departamento || edit.puesto) && (
              <span className="muted"> · {[edit.departamento, edit.puesto].filter(Boolean).join(' / ')}</span>
            )}
          </p>
          <p className="muted">Gasto acumulado descontable de nómina: <strong>{money(edit.used)}</strong></p>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 10, fontWeight: 600 }}>
            Nombre
            <input value={edit.fullName} onChange={(e) => setEdit({ ...edit, fullName: e.target.value })} />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 10, fontWeight: 600 }}>
            Correo de acceso
            <input type="email" value={edit.email} onChange={(e) => setEdit({ ...edit, email: e.target.value })} />
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
            <input
              type="checkbox"
              checked={edit.active}
              onChange={(e) => setEdit({ ...edit, active: e.target.checked })}
            />
            Cuenta activa
          </label>
        </Modal>
      )}
    </>
  );
}
