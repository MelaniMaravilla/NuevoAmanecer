import { useEffect, useState } from 'react';
import { api } from '../api';
import StatusBadge from '../components/StatusBadge';
import Modal from '../components/Modal';
import Pagination, { useClientPagination } from '../components/Pagination';
import ExportMenu from '../components/ExportMenu';

function money(n) {
  return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(n || 0);
}

function formatWhen(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value).slice(0, 16);
  return d.toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' });
}

const MIN_PASSWORD_LENGTH = import.meta.env.PROD ? 12 : 4;
const DEFAULT_PASSWORD = import.meta.env.PROD ? '' : '1234';

const emptyCreate = {
  customerCode: '',
  fullName: '',
  email: '',
  password: DEFAULT_PASSWORD
};

export default function Employees() {
  const [q, setQ] = useState('');
  const [employees, setEmployees] = useState([]);
  const [mock, setMock] = useState(false);
  const [selectedCode, setSelectedCode] = useState('');
  const [detail, setDetail] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [createForm, setCreateForm] = useState(emptyCreate);
  const [passwordBusy, setPasswordBusy] = useState('');
  const [passwordTarget, setPasswordTarget] = useState(null);
  const [passwordValue, setPasswordValue] = useState(DEFAULT_PASSWORD);

  const { page, setPage, pageSize, total, totalPages, pageItems } = useClientPagination(employees, {
    pageSize: 20,
    resetKey: `${q}|${employees.length}`
  });

  async function search(e) {
    e?.preventDefault();
    setError('');
    try {
      const data = await api(`/api/employees/search?q=${encodeURIComponent(q.trim())}`);
      setEmployees(data.employees || []);
      setMock(Boolean(data.mock));
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    search().catch((err) => setError(err.message));
  }, []);

  async function openEmployee(code) {
    setSelectedCode(code);
    setBusy(true);
    setError('');
    try {
      const data = await api(`/api/employees/${encodeURIComponent(code)}/history`);
      setDetail(data);
    } catch (err) {
      setError(err.message);
      setDetail(null);
    } finally {
      setBusy(false);
    }
  }

  async function createAccount(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const customerCode = createForm.customerCode.trim();
      const existingData = await api(`/api/admin/portal/accounts?q=${encodeURIComponent(customerCode)}`);
      const existing = (existingData.accounts || []).find(
        (account) => String(account.customerCode).toLowerCase() === customerCode.toLowerCase()
      );
      const accountDetails = {
        fullName: createForm.fullName.trim(),
        email: createForm.email.trim()
      };
      if (existing) {
        await api(`/api/admin/portal/accounts/${existing.id}`, {
          method: 'PATCH',
          body: accountDetails
        });
      } else {
        await api('/api/admin/portal/accounts', {
          method: 'POST',
          body: { customerCode, ...accountDetails, password: createForm.password }
        });
      }
      setMsg('Cuenta creada/actualizada');
      setCreateForm(emptyCreate);
      setShowCreate(false);
      await search();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function openPasswordReset(emp) {
    setError('');
    setMsg('');
    setPasswordTarget(emp);
    setPasswordValue(DEFAULT_PASSWORD);
  }

  async function confirmPasswordReset() {
    const emp = passwordTarget;
    if (!emp) return;
    setError('');
    setMsg('');
    const password = String(passwordValue || DEFAULT_PASSWORD);
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres`);
      return;
    }
    let accountId = emp.portalAccountId;
    if (!accountId) {
      try {
        const data = await api(`/api/admin/portal/accounts?q=${encodeURIComponent(emp.codigo)}`);
        const match = (data.accounts || []).find(
          (a) => String(a.customerCode).toLowerCase() === String(emp.codigo).toLowerCase()
        );
        accountId = match?.id;
      } catch (err) {
        setError(err.message);
        return;
      }
    }
    if (!accountId) {
      setError(`Sin cuenta portal para ${emp.codigo}. Cree la cuenta con «Agregar empleado».`);
      setPasswordTarget(null);
      return;
    }
    setPasswordBusy(emp.codigo);
    try {
      await api(`/api/admin/portal/accounts/${accountId}/reset-password`, {
        method: 'POST',
        body: { password }
      });
      setMsg(`Contraseña nueva: ${password}`);
      setPasswordTarget(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setPasswordBusy('');
    }
  }

  const s = detail?.summary;

  return (
    <>
      <div className="topbar">
        <div>
          <h2>Empleados</h2>
          <p>
            Pulse un colaborador para ver su resumen
            {mock ? ' (catálogo de nómina simulado)' : ''}.
            Alta de cuenta portal y restablecer contraseña desde esta pestaña.
          </p>
        </div>
        <div className="actions">
          <ExportMenu
            title="Empleados"
            filename={`empleados-${new Date().toISOString().slice(0, 10)}`}
            rows={employees}
            columns={[
              { label: 'Número de empleado', value: 'codigo' },
              { label: 'Nombre', value: 'nombre' },
              { label: 'Departamento', value: (e) => e.departamento || '' },
              { label: 'Puesto', value: (e) => e.puesto || '' },
              { label: 'Gasto acumulado', value: 'acumulado', pdfValue: (e) => money(e.acumulado) },
              { label: 'Origen', value: 'fuente' },
              { label: 'Estado', value: 'estado' }
            ]}
          />
          <button className="btn secondary" type="button" onClick={() => { setQ(''); search(); }}>
            Ver todos
          </button>
          <button
            className="btn"
            type="button"
            onClick={() => {
              setCreateForm(emptyCreate);
              setShowCreate(true);
            }}
          >
            Agregar empleado
          </button>
        </div>
      </div>

      {error && <div className="alert" style={{ marginBottom: '1rem' }}>{error}</div>}
      {msg && <div className="alert info" style={{ marginBottom: '1rem' }}>{msg}</div>}

      <form className="filters" onSubmit={search}>
        <input
          placeholder="Buscar por nombre, código, depto o puesto"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          style={{ minWidth: 280 }}
        />
        <button className="btn" type="submit">Buscar</button>
      </form>

      <div className="panel">
        <div className="panel-header"><h3>Colaboradores ({employees.length})</h3></div>
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Código</th>
                <th>Nombre</th>
                <th>Depto</th>
                <th>Puesto</th>
                <th>Gasto acumulado</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {employees.length === 0 && <tr><td colSpan="6" className="empty">Sin resultados</td></tr>}
              {pageItems.map((e) => (
                <tr
                  key={e.codigo}
                  className={`clickable${selectedCode === e.codigo ? ' is-active' : ''}`}
                  onClick={() => openEmployee(e.codigo)}
                >
                  <td>{e.codigo}</td>
                  <td>{e.nombre}</td>
                  <td className="muted">{e.departamento || '—'}</td>
                  <td className="muted">{e.puesto || '—'}</td>
                  <td>{money(e.acumulado)}</td>
                  <td onClick={(ev) => ev.stopPropagation()}>
                    <button
                      className="btn compact secondary"
                      type="button"
                      disabled={passwordBusy === e.codigo}
                      onClick={() => openPasswordReset(e)}
                    >
                      Restablecer contraseña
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

      {detail && s && (
        <Modal
          size="lg"
          title={s.nombre}
          onClose={() => { setDetail(null); setSelectedCode(''); }}
          footer={
            <button
              className="btn secondary"
              type="button"
              onClick={() => { setDetail(null); setSelectedCode(''); }}
            >
              Cerrar
            </button>
          }
        >
          {busy && <p className="muted">Cargando resumen…</p>}
          {!busy && (
            <>
              <p style={{ marginTop: 0, marginBottom: '1rem' }}>
                <strong>{s.codigo}</strong>
                {s.departamento || s.puesto ? (
                  <span className="muted">
                    {' · '}
                    {[s.departamento, s.puesto].filter(Boolean).join(' / ')}
                  </span>
                ) : null}
              </p>

              <p className="muted" style={{ marginTop: 0 }}>
                Estado:{' '}
                {!s.tienePortal
                  ? 'Sin portal'
                  : !s.enNomina
                    ? 'Portal OK · sin Contpaqi (no hay descuento a nómina)'
                    : s.pendientes > 0
                      ? 'Pendiente nómina / portal OK'
                      : 'OK'}
              </p>
              <div className="metrics" style={{ marginBottom: '1rem' }}>
                <div className="metric">
                  <div className="label">Gasto acumulado descontable</div>
                  <div className="value">{money(s.usado)}</div>
                  <div className="hint">Total activo registrado para nómina</div>
                </div>
                <div className="metric">
                  <div className="label">Compras</div>
                  <div className="value">{s.movimientos}</div>
                  <div className="hint">
                    {s.pendientes} pendientes · {s.aplicados} aplicadas
                    {s.conProblema ? ` · ${s.conProblema} con problema` : ''}
                  </div>
                </div>
                <div className={`metric ${s.tienePortal ? (s.portalActivo ? 'success' : 'warning') : 'warning'}`}>
                  <div className="label">Portal</div>
                  <div className="value" style={{ fontSize: '1.15rem' }}>
                    {!s.tienePortal ? 'Sin cuenta' : s.portalActivo ? 'Activo' : 'Inactivo'}
                  </div>
                  <div className="hint">
                    {s.tienePortal ? 'Acceso con número de empleado o correo' : 'Se crea al sincronizar una venta'}
                  </div>
                </div>
                <div className="metric">
                  <div className="label">Última compra</div>
                  <div className="value" style={{ fontSize: '1.05rem' }}>
                    {s.ultimoImporte != null ? money(s.ultimoImporte) : '—'}
                  </div>
                  <div className="hint">
                    {s.ultimoFolio ? `Folio ${s.ultimoFolio}` : 'Sin folio'}
                    {' · '}
                    {formatWhen(s.ultimaCompra)}
                    {s.ultimoEstado ? (
                      <>
                        {' · '}
                        <StatusBadge status={s.ultimoEstado} />
                      </>
                    ) : null}
                  </div>
                </div>
              </div>

              <div className="detail-list-heading">
                <h4 style={{ marginTop: 0 }}>Últimos movimientos</h4>
                <ExportMenu
                  title={`Movimientos de ${s.nombre}`}
                  filename={`movimientos-${s.codigo}-${new Date().toISOString().slice(0, 10)}`}
                  rows={detail.movements || []}
                  columns={[
                    { label: 'Folio', value: 'loyverse_receipt_number' },
                    { label: 'Importe', value: 'amount', pdfValue: (m) => money(m.amount) },
                    { label: 'Estado', value: 'status' },
                    { label: 'Fecha', value: (m) => m.receipt_created_at || m.created_at }
                  ]}
                />
              </div>
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th>Folio</th>
                      <th>Importe</th>
                      <th>Estado</th>
                      <th>Fecha</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(detail.movements || []).length === 0 && (
                      <tr><td colSpan="4" className="empty">Sin movimientos aún</td></tr>
                    )}
                    {(detail.movements || []).slice(0, 8).map((m) => (
                      <tr key={m.id}>
                        <td>{m.loyverse_receipt_number}</td>
                        <td>{money(m.amount)}</td>
                        <td><StatusBadge status={m.status} /></td>
                        <td className="muted">{formatWhen(m.receipt_created_at || m.created_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Modal>
      )}

      {passwordTarget && (
        <Modal
          size="sm"
          title="Restablecer contraseña"
          onClose={() => setPasswordTarget(null)}
          footer={
            <>
              <button className="btn secondary" type="button" onClick={() => setPasswordTarget(null)}>
                Cancelar
              </button>
              <button
                className="btn"
                type="button"
                disabled={passwordBusy === passwordTarget.codigo}
                onClick={confirmPasswordReset}
              >
                {passwordBusy === passwordTarget.codigo ? 'Restableciendo…' : 'Restablecer'}
              </button>
            </>
          }
        >
          <p className="muted" style={{ marginTop: 0, marginBottom: '0.65rem' }}>
            {passwordTarget.nombre} · {passwordTarget.codigo}
          </p>
          <p style={{ margin: '0 0 0.5rem', fontSize: '0.9rem' }}>
            El colaborador puede iniciar con su número o correo registrado.
          </p>
          <label>
            Nueva contraseña
            <input
              type="password"
              minLength={MIN_PASSWORD_LENGTH}
              value={passwordValue}
              onChange={(e) => setPasswordValue(e.target.value.slice(0, 72))}
              autoFocus
            />
          </label>
          <p className="muted" style={{ marginBottom: 0, marginTop: '0.5rem' }}>
            {import.meta.env.PROD
              ? `Usa una contraseña única de al menos ${MIN_PASSWORD_LENGTH} caracteres.`
              : `Valor inicial para pruebas: ${DEFAULT_PASSWORD}`}
          </p>
        </Modal>
      )}

      {showCreate && (
        <Modal
          title="Agregar empleado / cuenta portal"
          onClose={() => setShowCreate(false)}
          footer={
            <>
              <button className="btn secondary" type="button" onClick={() => setShowCreate(false)}>
                Cancelar
              </button>
              <button className="btn" type="submit" form="employee-create-form" disabled={busy}>
                {busy ? 'Guardando…' : 'Guardar cuenta'}
              </button>
            </>
          }
        >
          <p className="muted" style={{ marginTop: 0 }}>
            Crea la cuenta del portal o actualiza los datos si el empleado ya tiene acceso. Para restablecer una contraseña existente, use la opción correspondiente en su fila.
            No escribe en Contpaqi.
          </p>
          <form id="employee-create-form" className="form-grid" onSubmit={createAccount}>
            <label>
              Código Contpaqi
              <input
                required
                value={createForm.customerCode}
                onChange={(e) => setCreateForm({ ...createForm, customerCode: e.target.value })}
              />
            </label>
            <label>
              Nombre
              <input
                required
                value={createForm.fullName}
                onChange={(e) => setCreateForm({ ...createForm, fullName: e.target.value })}
              />
            </label>
            <label>
              Correo de acceso
              <input
                type="email"
                value={createForm.email}
                onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })}
              />
            </label>
            <label>
              Contraseña inicial
              <input
                type="password"
                required
                minLength={MIN_PASSWORD_LENGTH}
                value={createForm.password}
                onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })}
              />
            </label>
          </form>
        </Modal>
      )}
    </>
  );
}
