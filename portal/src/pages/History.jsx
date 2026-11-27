import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PortalApi } from '../api';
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

const MOVEMENT_STATUS_OPTS = [
  { value: '', label: 'Todos' },
  { value: 'applied', label: 'Aplicada' },
  { value: 'pending_validation', label: 'Pendiente' },
  { value: 'processing', label: 'Procesando' },
  { value: 'cancelled', label: 'Devuelto' },
  { value: 'reverted', label: 'Devuelto' },
  { value: 'error', label: 'Error' }
];

const CLAIM_STATUS_OPTS = [
  { value: '', label: 'Todos' },
  { value: 'pending', label: 'Pendiente' },
  { value: 'approved', label: 'Aceptado' },
  { value: 'refund_pending', label: 'Devolución pendiente' },
  { value: 'refunded', label: 'Devuelto' },
  { value: 'rejected', label: 'Rechazado' }
];

const CLAIM_DERIVED_FILTERS = new Set(['refund_pending', 'refunded']);

function matchesFolio(haystack, query) {
  if (!query) return true;
  return String(haystack || '').toLowerCase().includes(query);
}

export default function History() {
  const [searchParams, setSearchParams] = useSearchParams();
  const view = searchParams.get('vista') === 'reclamos' ? 'claims' : 'movements';

  const [rows, setRows] = useState([]);
  const [claims, setClaims] = useState([]);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [selected, setSelected] = useState(null);
  const [claimMode, setClaimMode] = useState(false);
  const [reason, setReason] = useState('');
  const [freeOpen, setFreeOpen] = useState(false);
  const [form, setForm] = useState({ receiptNumber: '', amount: '', reason: '' });
  const [busy, setBusy] = useState(false);
  const [folioQuery, setFolioQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [dateFilter, setDateFilter] = useState('');

  function setView(next) {
    setFolioQuery('');
    setStatusFilter('');
    setDateFilter('');
    if (next === 'claims') setSearchParams({ vista: 'reclamos' });
    else setSearchParams({});
  }

  function matchesDate(value, day) {
    if (!day) return true;
    if (!value) return false;
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return false;
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${dd}` === day;
  }

  async function loadMovements() {
    const data = await PortalApi.movements();
    setRows(data.movements || []);
  }

  async function loadClaims() {
    const data = await PortalApi.claims();
    setClaims(data.claims || []);
  }

  useEffect(() => {
    setError('');
    if (view === 'claims') {
      loadClaims().catch((e) => setError(e.message));
    } else {
      loadMovements().catch((e) => setError(e.message));
    }
  }, [view]);

  const folioNorm = folioQuery.trim().toLowerCase();

  const filteredRows = useMemo(() => {
    return rows.filter((m) => {
      if (statusFilter && m.status !== statusFilter) return false;
      if (!matchesDate(m.receipt_created_at || m.created_at, dateFilter)) return false;
      return matchesFolio(m.loyverse_receipt_number, folioNorm);
    });
  }, [rows, folioNorm, statusFilter, dateFilter]);

  const filteredClaims = useMemo(() => {
    return claims.filter((c) => {
      if (statusFilter) {
        const display = claimDisplayStatus(c);
        if (CLAIM_DERIVED_FILTERS.has(statusFilter)) {
          if (display !== statusFilter) return false;
        } else if (statusFilter === 'approved') {
          if (c.status !== 'approved' || CLAIM_DERIVED_FILTERS.has(display)) return false;
        } else if (c.status !== statusFilter) {
          return false;
        }
      }
      if (!matchesDate(c.created_at, dateFilter)) return false;
      const folioHit = matchesFolio(c.loyverse_receipt_number, folioNorm)
        || matchesFolio(String(c.id), folioNorm);
      return folioHit;
    });
  }, [claims, folioNorm, statusFilter, dateFilter]);

  async function submitClaim() {
    if (!selected) return;
    setBusy(true);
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
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function submitFreeClaim() {
    setBusy(true);
    setError('');
    try {
      await PortalApi.createClaim({
        receiptNumber: form.receiptNumber || undefined,
        amount: form.amount ? Number(form.amount) : undefined,
        reason: form.reason,
        claimType: 'refund'
      });
      setMsg('Reclamo registrado');
      setFreeOpen(false);
      setForm({ receiptNumber: '', amount: '', reason: '' });
      await loadClaims();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function closeDetail() {
    if (busy) return;
    setSelected(null);
    setClaimMode(false);
    setReason('');
  }

  function reload() {
    const fn = view === 'claims' ? loadClaims : loadMovements;
    fn().catch((e) => setError(e.message));
  }

  const canClaim = selected && !['cancelled', 'reverted'].includes(selected.status);
  const statusOpts = view === 'claims' ? CLAIM_STATUS_OPTS : MOVEMENT_STATUS_OPTS;
  const note = view === 'claims'
    ? 'Aceptado no es lo mismo que Devuelto: tras aceptar, otro usuario debe autorizar la cancelación del descuento.'
    : 'Tras comprar en caja puede tardar ~30 s en aparecer.';

  return (
    <>
      <p className="page-note">
        {note}
        {' '}
        <button
          className="link-quiet"
          type="button"
          onClick={reload}
          style={{ border: 0, background: 'none', cursor: 'pointer', padding: 0 }}
        >
          Actualizar
        </button>
      </p>

      {error && <div className="alert">{error}</div>}
      {msg && <div className="alert ok">{msg}</div>}

      <div className="card list-panel">
        <div className="list-toolbar">
          <div className="soft-tabs" role="tablist" aria-label="Tipo de historial">
            <button
              type="button"
              role="tab"
              aria-selected={view === 'movements'}
              className={view === 'movements' ? 'soft-tab active' : 'soft-tab'}
              onClick={() => setView('movements')}
            >
              Compras
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === 'claims'}
              className={view === 'claims' ? 'soft-tab active' : 'soft-tab'}
              onClick={() => setView('claims')}
            >
              Reclamos
            </button>
          </div>
          <div className="list-filters">
            <input
              type="search"
              inputMode="search"
              enterKeyHint="search"
              placeholder="Buscar folio"
              aria-label="Buscar folio"
              value={folioQuery}
              onChange={(e) => setFolioQuery(e.target.value)}
            />
            <input
              type="date"
              aria-label="Filtrar por fecha"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
            />
            <select
              aria-label="Filtrar por estado"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              {statusOpts.map((o) => (
                <option key={o.value || 'all'} value={o.value}>{o.label}</option>
              ))}
            </select>
          </div>
          {view === 'claims' && (
            <button
              className="link-quiet list-toolbar-action"
              type="button"
              onClick={() => setFreeOpen(true)}
              style={{ border: 0, background: 'none', cursor: 'pointer' }}
            >
              Solicitud libre
            </button>
          )}
        </div>

        {view === 'movements' ? (
          <>
            {filteredRows.length === 0 ? (
              <div className="empty-block">
                {rows.length === 0 ? 'Sin movimientos todavía' : 'Sin resultados con ese filtro'}
              </div>
            ) : (
              <div className="fin-list">
                {filteredRows.map((m) => (
                  <button
                    type="button"
                    className="fin-row fin-row-btn"
                    key={m.id}
                    onClick={() => {
                      setSelected(m);
                      setClaimMode(false);
                      setReason('');
                      setMsg('');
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
            <p className="list-hint">
              Toca una compra para ver el detalle. Si no la reconoces, desde ahí puedes pedir revisión.
            </p>
          </>
        ) : (
          filteredClaims.length === 0 ? (
            <div className="empty-block">
              {claims.length === 0 ? 'Sin reclamos todavía' : 'Sin resultados con ese filtro'}
            </div>
          ) : (
            <div className="fin-list">
              {filteredClaims.map((c) => {
                const display = claimDisplayStatus(c);
                const hint = claimStatusHint(c);
                return (
                  <div className="fin-row" key={c.id}>
                    <div className="fin-folio">#{c.id} · {c.loyverse_receipt_number || 'Sin folio'}</div>
                    <StatusBadge status={display} />
                    <div className="fin-meta">
                      <span>{formatDateShort(c.created_at)}</span>
                      {c.amount != null ? <span>{money(c.amount)}</span> : null}
                      <span>{c.reason}</span>
                      {hint ? <span>{hint}</span> : null}
                      {c.movement_status ? (
                        <span>Movimiento: <StatusBadge status={c.movement_status} /></span>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )
        )}
      </div>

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
                  <button className="btn secondary" type="button" disabled={busy} onClick={() => setClaimMode(false)}>
                    Volver
                  </button>
                  <button className="btn" type="button" disabled={busy || !reason.trim()} onClick={submitClaim}>
                    Enviar
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {freeOpen && (
        <div className="modal-back" onClick={() => !busy && setFreeOpen(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>Solicitud libre</h3>
            <p className="muted">Úsala si no encuentras el movimiento en tus compras.</p>
            <label className="field">
              Folio (opcional)
              <input
                value={form.receiptNumber}
                onChange={(e) => setForm({ ...form, receiptNumber: e.target.value })}
              />
            </label>
            <label className="field">
              Importe aproximado (opcional)
              <input
                type="number"
                step="0.01"
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
              />
            </label>
            <label className="field">
              Motivo
              <textarea
                rows={4}
                value={form.reason}
                onChange={(e) => setForm({ ...form, reason: e.target.value })}
              />
            </label>
            <div className="modal-actions">
              <button className="btn secondary" type="button" disabled={busy} onClick={() => setFreeOpen(false)}>
                Cerrar
              </button>
              <button className="btn" type="button" disabled={busy || !form.reason.trim()} onClick={submitFreeClaim}>
                Enviar
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
