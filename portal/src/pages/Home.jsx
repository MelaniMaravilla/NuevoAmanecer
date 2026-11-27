import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { PortalApi } from '../api';
import { useAuth } from '../auth';
import StatusBadge, { claimDisplayStatus, claimStatusHint } from '../components/StatusBadge';

function money(n) {
  return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(n || 0);
}

function formatDateShort(v) {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  return new Intl.DateTimeFormat('es-MX', {
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  }).format(d);
}

function formatDateTime(v) {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  return new Intl.DateTimeFormat('es-MX', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  }).format(d);
}

export default function Home() {
  const { refreshAccount } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState(null);
  const [claimMode, setClaimMode] = useState(false);
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState('');
  const [claimBusy, setClaimBusy] = useState(false);

  async function load() {
    setBusy(true);
    setError('');
    try {
      const d = await PortalApi.dashboard();
      setData(d);
      refreshAccount(d.account);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => { load(); }, []);

  async function submitClaim() {
    if (!selected) return;
    setClaimBusy(true);
    setError('');
    try {
      await PortalApi.createClaim({
        movementId: selected.id,
        reason,
        claimType: 'unrecognized'
      });
      setMsg('Reclamo enviado. El área de nómina lo revisará.');
      setSelected(null);
      setClaimMode(false);
      setReason('');
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setClaimBusy(false);
    }
  }

  function closeDetail() {
    if (claimBusy) return;
    setSelected(null);
    setClaimMode(false);
    setReason('');
  }

  if (error && !data) {
    return (
      <div>
        <div className="alert">{error}</div>
        <button className="btn" type="button" onClick={load}>Reintentar</button>
      </div>
    );
  }
  if (!data) return <p className="muted">Cargando…</p>;

  const b = data.account.balance;
  const canClaim = selected && !['cancelled', 'reverted'].includes(selected.status);

  return (
    <div className="home-layout">
      <p className="muted" style={{ marginTop: 0 }}>
        Si acabas de comprar en caja, puede tardar unos segundos en aparecer.
        {' '}
        <button className="link-quiet" type="button" onClick={load} disabled={busy} style={{ border: 0, background: 'none', cursor: 'pointer', padding: 0 }}>
          {busy ? 'Actualizando…' : 'Actualizar'}
        </button>
      </p>
      {error && <div className="alert">{error}</div>}
      {msg && <div className="alert ok">{msg}</div>}

      <div className="card balance-hero home-balance">
        <p className="balance-label">Gasto acumulado descontable de nómina</p>
        <p className="balance-used">{money(b.used)}</p>
      </div>

      <div className="card home-purchases">
        <div className="card-head">
          <h3>Últimas compras</h3>
          <Link className="link-quiet" to="/historial">Ver todo</Link>
        </div>
        {(data.movements || []).length === 0 ? (
          <div className="empty-block">Aún no hay compras registradas.</div>
        ) : (
          <div className="fin-list">
            {(data.movements || []).slice(0, 5).map((m) => (
              <button
                type="button"
                className="fin-row fin-row-btn"
                key={m.id}
                onClick={() => {
                  setSelected(m);
                  setClaimMode(false);
                  setReason('');
                }}
              >
                <div className="fin-folio">{m.loyverse_receipt_number || 'Sin folio'}</div>
                <div className="fin-amount">{money(m.amount)}</div>
                <div className="fin-meta">
                  <span>{formatDateShort(m.receipt_created_at || m.created_at)}</span>
                  <StatusBadge status={m.status} />
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {(data.claims || []).length > 0 && (
        <div className="card home-claims">
          <div className="card-head">
            <h3>Reclamos recientes</h3>
            <Link className="link-quiet" to="/historial?vista=reclamos">Ver todos</Link>
          </div>
          <div className="fin-list">
            {data.claims.slice(0, 3).map((c) => {
              const display = claimDisplayStatus(c);
              const hint = claimStatusHint(c);
              return (
                <div className="fin-row" key={c.id}>
                  <div className="fin-folio">#{c.id} · {c.loyverse_receipt_number || 'Sin folio'}</div>
                  <StatusBadge status={display} />
                  <div className="fin-meta">
                    <span>{c.reason}</span>
                    {hint ? <span>{hint}</span> : null}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {selected && (
        <div className="modal-back" onClick={closeDetail}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            {!claimMode ? (
              <>
                <h3>Detalle de compra</h3>
                <dl className="detail-dl">
                  <div>
                    <dt>Folio</dt>
                    <dd>{selected.loyverse_receipt_number || '—'}</dd>
                  </div>
                  <div>
                    <dt>Importe</dt>
                    <dd>{money(selected.amount)}</dd>
                  </div>
                  <div>
                    <dt>Fecha y hora</dt>
                    <dd>{formatDateTime(selected.receipt_created_at || selected.created_at)}</dd>
                  </div>
                  {selected.concepto_descripcion ? (
                    <div>
                      <dt>Concepto</dt>
                      <dd>{selected.concepto_descripcion}</dd>
                    </div>
                  ) : null}
                  {selected.periodo_numero ? (
                    <div>
                      <dt>Periodo</dt>
                      <dd>{selected.periodo_numero}/{selected.periodo_ejercicio}</dd>
                    </div>
                  ) : null}
                  <div>
                    <dt>Estado</dt>
                    <dd><StatusBadge status={selected.status} /></dd>
                  </div>
                </dl>
                <div className="modal-actions">
                  <button className="btn secondary" type="button" onClick={closeDetail}>
                    Cerrar
                  </button>
                  {canClaim && (
                    <button className="btn secondary" type="button" onClick={() => setClaimMode(true)}>
                      No reconozco esta compra
                    </button>
                  )}
                </div>
              </>
            ) : (
              <>
                <h3>Pedir revisión</h3>
                <p className="muted">
                  Folio {selected.loyverse_receipt_number} · {money(selected.amount)}
                </p>
                <label className="field">
                  Cuéntanos qué pasó
                  <textarea
                    rows={4}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Ej. No fui yo / el importe no coincide"
                  />
                </label>
                <div className="modal-actions">
                  <button className="btn secondary" type="button" disabled={claimBusy} onClick={() => setClaimMode(false)}>
                    Volver
                  </button>
                  <button className="btn" type="button" disabled={claimBusy || !reason.trim()} onClick={submitClaim}>
                    Enviar
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
