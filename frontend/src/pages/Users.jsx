import { useEffect, useState } from 'react';
import { api } from '../api';
import Modal from '../components/Modal';
import Pagination, { useClientPagination } from '../components/Pagination';
import ExportMenu from '../components/ExportMenu';

const emptyForm = { username: '', password: '', fullName: '', email: '', role: 'autorizador' };
const MIN_PASSWORD_LENGTH = import.meta.env.PROD ? 12 : 4;

export default function Users() {
  const [users, setUsers] = useState([]);
  const [selected, setSelected] = useState(null);
  const [editForm, setEditForm] = useState({ email: '', password: '' });
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    const data = await api('/api/users');
    setUsers(data.users || []);
  }

  useEffect(() => { load().catch((e) => setError(e.message)); }, []);

  function openUser(u) {
    setSelected(u);
    setEditForm({ email: u.email || '', password: '' });
  }

  async function createUser(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await api('/api/users', { method: 'POST', body: form });
      setMsg('Usuario creado');
      setForm(emptyForm);
      setShowCreate(false);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function saveUser() {
    if (!selected) return;
    setError('');
    setBusy(true);
    try {
      const body = { email: editForm.email };
      if (editForm.password.trim()) body.password = editForm.password.trim();
      const data = await api(`/api/users/${selected.id}`, {
        method: 'PATCH',
        body
      });
      setMsg('Usuario actualizado');
      setSelected(data.user || { ...selected, email: editForm.email });
      setEditForm((prev) => ({ ...prev, password: '' }));
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function toggleActive(u) {
    setBusy(true);
    try {
      await api(`/api/users/${u.id}`, {
        method: 'PATCH',
        body: { active: !u.active }
      });
      setSelected(null);
      setMsg(u.active ? 'Usuario desactivado' : 'Usuario activado');
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const roleLabel = { admin: 'Administrador', autorizador: 'Autorizador' };

  const { page, setPage, pageSize, total, totalPages, pageItems } = useClientPagination(users, {
    pageSize: 20,
    resetKey: users.length
  });

  return (
    <>
      <div className="topbar">
        <div>
          <h2>Usuarios</h2>
          <p>Pulse una fila para editar correo, contraseña o activar el acceso.</p>
        </div>
        <div className="actions">
          <button
            className="btn"
            type="button"
            onClick={() => {
              setForm(emptyForm);
              setShowCreate(true);
            }}
          >
            Agregar usuario
          </button>
        </div>
      </div>

      {error && <div className="alert" style={{ marginBottom: '1rem' }}>{error}</div>}
      {msg && <div className="alert info" style={{ marginBottom: '1rem' }}>{msg}</div>}

      <div className="panel">
        <div className="panel-header">
          <h3>Usuarios del panel ({users.length})</h3>
          <ExportMenu
            title="Usuarios del panel"
            filename={`usuarios-${new Date().toISOString().slice(0, 10)}`}
            rows={users}
            columns={[
              { label: 'Usuario', value: 'username' },
              { label: 'Nombre', value: 'full_name' },
              { label: 'Correo', value: (u) => u.email || '' },
              { label: 'Rol', value: (u) => roleLabel[u.role] || u.role },
              { label: 'Activo', value: (u) => u.active ? 'Sí' : 'No' }
            ]}
          />
        </div>
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Usuario</th>
                <th>Nombre</th>
                <th>Correo</th>
                <th>Rol</th>
                <th>Activo</th>
              </tr>
            </thead>
            <tbody>
              {users.length === 0 && <tr><td colSpan="5" className="empty">Sin usuarios</td></tr>}
              {pageItems.map((u) => (
                <tr
                  key={u.id}
                  className={`clickable${selected?.id === u.id ? ' is-active' : ''}`}
                  onClick={() => openUser(u)}
                >
                  <td>{u.username}</td>
                  <td>{u.full_name}</td>
                  <td className="muted">{u.email || '—'}</td>
                  <td>{roleLabel[u.role] || u.role}</td>
                  <td>{u.active ? 'Sí' : 'No'}</td>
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

      {showCreate && (
        <Modal
          title="Agregar usuario"
          onClose={() => setShowCreate(false)}
          footer={
            <>
              <button className="btn secondary" type="button" onClick={() => setShowCreate(false)}>
                Cancelar
              </button>
              <button className="btn" type="submit" form="create-user-form" disabled={busy}>
                {busy ? 'Creando…' : 'Crear'}
              </button>
            </>
          }
        >
          <form id="create-user-form" className="form-grid" onSubmit={createUser}>
            <label>
              Usuario
              <input
                required
                value={form.username}
                onChange={(e) => setForm({ ...form, username: e.target.value })}
              />
            </label>
            <label>
              Contraseña
              <input
                required
                type="password"
                minLength={MIN_PASSWORD_LENGTH}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
              />
            </label>
            <label className="full">
              Nombre
              <input
                required
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
              />
            </label>
            <label className="full">
              Correo
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="Opcional · para recuperar contraseña más adelante"
              />
            </label>
            <label>
              Rol
              <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
                <option value="admin">Administrador</option>
                <option value="autorizador">Autorizador</option>
              </select>
            </label>
          </form>
        </Modal>
      )}

      {selected && (
        <Modal
          title={selected.full_name || selected.username}
          onClose={() => setSelected(null)}
          footer={
            <>
              <button className="btn secondary" type="button" onClick={() => setSelected(null)}>
                Cerrar
              </button>
              <button className="btn secondary" type="button" disabled={busy} onClick={() => toggleActive(selected)}>
                {selected.active ? 'Desactivar' : 'Activar'}
              </button>
              <button className="btn" type="button" disabled={busy} onClick={saveUser}>
                {busy ? 'Guardando…' : 'Guardar'}
              </button>
            </>
          }
        >
          <p><strong>Usuario:</strong> {selected.username}</p>
          <p><strong>Rol:</strong> {roleLabel[selected.role] || selected.role}</p>
          <p><strong>Estado:</strong> {selected.active ? 'Activo' : 'Inactivo'}</p>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 10, fontWeight: 600 }}>
            Correo
            <input
              type="email"
              value={editForm.email}
              onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
              placeholder="correo@empresa.com"
            />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontWeight: 600 }}>
            Nueva contraseña
            <input
              type="password"
              minLength={MIN_PASSWORD_LENGTH}
              value={editForm.password}
              onChange={(e) => setEditForm({ ...editForm, password: e.target.value })}
              placeholder="Dejar vacío para no cambiar"
            />
          </label>
          <p className="muted" style={{ fontSize: '0.85rem', marginTop: 8 }}>
            El administrador puede restablecer la contraseña desde aquí.
          </p>
        </Modal>
      )}
    </>
  );
}
