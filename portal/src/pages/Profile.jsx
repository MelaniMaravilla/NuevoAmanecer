import { useEffect, useMemo, useState } from 'react';
import { PortalApi } from '../api';
import { useAuth } from '../auth';

const MIN_PASSWORD_LENGTH = import.meta.env.PROD ? 12 : 8;

const GENDER_OPTS = [
  { value: '', label: '—' },
  { value: 'mujer', label: 'Mujer' },
  { value: 'hombre', label: 'Hombre' },
  { value: 'otro', label: 'Otro' },
  { value: 'no_decir', label: 'Prefiero no decir' }
];

function genderLabel(value) {
  return GENDER_OPTS.find((o) => o.value === value)?.label || '—';
}

function formatBirthDisplay(iso) {
  if (!iso) return '—';
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('es-MX', {
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  }).format(d);
}

function ageFromBirth(iso) {
  if (!iso) return null;
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) age -= 1;
  return age >= 0 && age < 130 ? age : null;
}

export default function Profile() {
  const { account, refreshAccount } = useAuth();
  const [editing, setEditing] = useState(false);
  const [birthDate, setBirthDate] = useState('');
  const [gender, setGender] = useState('');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordMsg, setPasswordMsg] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);

  useEffect(() => {
    if (!account || editing) return;
    setBirthDate(account.birthDate || '');
    setGender(account.gender || '');
  }, [account, editing]);

  const age = useMemo(() => ageFromBirth(editing ? birthDate : account?.birthDate), [editing, birthDate, account?.birthDate]);

  function startEdit() {
    setError('');
    setMsg('');
    setBirthDate(account?.birthDate || '');
    setGender(account?.gender || '');
    setEditing(true);
  }

  function cancelEdit() {
    setError('');
    setBirthDate(account?.birthDate || '');
    setGender(account?.gender || '');
    setEditing(false);
  }

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setMsg('');
    try {
      const data = await PortalApi.updateProfile({
        birthDate: birthDate || null,
        gender: gender || ''
      });
      refreshAccount(data.account);
      setEditing(false);
      setMsg('Datos guardados');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function savePassword(e) {
    e.preventDefault();
    setPasswordError('');
    setPasswordMsg('');
    if (newPassword !== confirmPassword) {
      setPasswordError('Las contraseñas nuevas no coinciden');
      return;
    }
    setPasswordBusy(true);
    try {
      const data = await PortalApi.changePassword({ currentPassword, newPassword });
      refreshAccount(data.account);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordMsg('Contraseña actualizada');
    } catch (err) {
      setPasswordError(err.message);
    } finally {
      setPasswordBusy(false);
    }
  }

  return (
    <div className="profile-view">
      <form className="card profile-card" onSubmit={save}>
        <div className="card-head">
          <h2 style={{ margin: 0 }}>Mi ficha</h2>
          {!editing ? (
            <button className="btn secondary" type="button" onClick={startEdit}>
              Editar
            </button>
          ) : (
            <div className="profile-edit-actions">
              <button className="btn secondary" type="button" disabled={busy} onClick={cancelEdit}>
                Cancelar
              </button>
              <button className="btn" type="submit" disabled={busy}>
                {busy ? 'Guardando…' : 'Guardar'}
              </button>
            </div>
          )}
        </div>

        {error && <div className="alert">{error}</div>}
        {msg && !editing && <div className="alert ok">{msg}</div>}

        <dl className="profile-dl">
          <div>
            <dt>Nombre</dt>
            <dd>{account?.fullName || '—'}</dd>
          </div>
          <div>
            <dt>N.º de empleado</dt>
            <dd>{account?.customerCode || '—'}</dd>
          </div>
          <div>
            <dt>Correo de acceso</dt>
            <dd>{account?.email || 'Sin correo registrado'}</dd>
          </div>
          <div>
            <dt>Cumpleaños</dt>
            <dd>
              {editing ? (
                <input
                  type="date"
                  className="profile-input"
                  value={birthDate}
                  onChange={(e) => setBirthDate(e.target.value)}
                  max={new Date().toISOString().slice(0, 10)}
                />
              ) : (
                formatBirthDisplay(account?.birthDate)
              )}
            </dd>
          </div>
          <div>
            <dt>Edad</dt>
            <dd>{age != null ? `${age} años` : '—'}</dd>
          </div>
          <div>
            <dt>Género</dt>
            <dd>
              {editing ? (
                <select
                  className="profile-input"
                  value={gender}
                  onChange={(e) => setGender(e.target.value)}
                >
                  {GENDER_OPTS.map((o) => (
                    <option key={o.value || 'empty'} value={o.value}>{o.label}</option>
                  ))}
                </select>
              ) : (
                genderLabel(account?.gender)
              )}
            </dd>
          </div>
        </dl>
      </form>

      <form className="card profile-card" onSubmit={savePassword}>
        <div className="card-head"><h2 style={{ margin: 0 }}>Cambiar contraseña</h2></div>
        {passwordError && <div className="alert">{passwordError}</div>}
        {passwordMsg && <div className="alert ok">{passwordMsg}</div>}
        <label className="field">
          Contraseña actual
          <input type="password" autoComplete="current-password" required value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />
        </label>
        <label className="field">
          Nueva contraseña (mínimo {MIN_PASSWORD_LENGTH} caracteres)
          <input type="password" autoComplete="new-password" minLength={MIN_PASSWORD_LENGTH} required value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
        </label>
        <label className="field">
          Confirmar contraseña nueva
          <input type="password" autoComplete="new-password" minLength={MIN_PASSWORD_LENGTH} required value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} />
        </label>
        <button className="btn" type="submit" disabled={passwordBusy}>
          {passwordBusy ? 'Guardando…' : 'Actualizar contraseña'}
        </button>
        <p className="page-note">Si no recuerdas tu contraseña, solicita al administrador que la restablezca.</p>
      </form>

      <details className="card install-tip">
        <summary>¿Quieres instalar la app?</summary>
        <p className="muted" style={{ margin: '0.5rem 0 0', fontSize: '0.85rem' }}>
          En Chrome o Edge: menú → Instalar aplicación (o Agregar a la pantalla de inicio).
        </p>
      </details>
    </div>
  );
}
