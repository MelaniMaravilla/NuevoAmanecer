import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import StatusBadge from '../components/StatusBadge';
import Modal from '../components/Modal';
import Pagination, { useClientPagination } from '../components/Pagination';
import ExportMenu from '../components/ExportMenu';
import { useAuth } from '../auth';

function money(n) {
  return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(n || 0);
}

const CLAIM_STATUS_LABEL = {
  pending: 'pendiente',
  approved: 'aceptado',
  rejected: 'rechazado',
  resolved: 'resuelto',
  cancelled: 'cancelado'
};

function claimStatusKey(status) {
  if (status === 'approved') return 'aceptado';
  if (status === 'rejected') return 'rechazado';
  if (status === 'pending') return 'pendiente';
  return status;
}

function sameUserId(a, b) {
  return Number(a) === Number(b);
}

export default function PortalClaims() {
  const { user } = useAuth();
  const [claims, setClaims] = useState([]);
  const [pendingCancels, setPendingCancels] = useState([]);
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [decide, setDecide] = useState(null);
  const [cancelDecide, setCancelDecide] = useState(null);
  const [note, setNote] = useState('');

  async function load() {
    setError('');
    const qs = status ? `?status=${encodeURIComponent(status)}` : '';
    const [claimsData, cancData] = await Promise.all([
      api(`/api/admin/portal/claims${qs}`),
      api('/api/cancellations?status=pending_authorization')
    ]);
    setClaims(claimsData.claims || []);
    setPendingCancels(cancData.requests || []);
  }

  useEffect(() => { load().catch((e) => setError(e.message)); }, [status]);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return claims;
    return claims.filter((c) => {
      const hay = [
        c.id,
        c.employee_name,
        c.customer_code,
        c.loyverse_receipt_number,
        c.reason,
        CLAIM_STATUS_LABEL[c.status] || c.status,
        c.cancellation_status
      ].map((x) => String(x || '').toLowerCase()).join(' ');
      return hay.includes(term);
    });
  }, [claims, q]);

  async function submit(approve) {
    try {
      setError('');
      await api(`/api/admin/portal/claims/${decide.id}/decide`, {
        method: 'POST',
        body: { approve, note }
      });
      setDecide(null);
      setNote('');
      setMsg(
        approve
          ? 'Reclamo aceptado. Si había descuento activo, falta una segunda autorización (otro usuario) para cancelarlo.'
          : 'Reclamo rechazado'
      );
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function decideCancellationFromClaim(approve) {
    if (!decide?.cancellation_id) return;
    try {
      setError('');
      await api(`/api/cancellations/${decide.cancellation_id}/decide`, {
        method: 'POST',
        body: { approve, note }
      });
      setDecide(null);
      setNote('');
      setMsg(approve ? 'Cancelación autorizada' : 'Cancelación rechazada');
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function decideCancellationStandalone(approve) {
    if (!cancelDecide?.id) return;
    try {
      setError('');
      await api(`/api/cancellations/${cancelDecide.id}/decide`, {
        method: 'POST',
        body: { approve, note }
      });
      setCancelDecide(null);
      setNote('');
      setMsg(approve ? 'Cancelación autorizada' : 'Cancelación rechazada');
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  const canDecide = ['admin', 'autorizador'].includes(user.role);
  const canAct = decide && canDecide && decide.status === 'pending';
  const canAuthorizeCancellation =
    decide &&
    canDecide &&
    decide.cancellation_id &&
    decide.cancellation_status === 'pending_authorization' &&
    !sameUserId(decide.cancellation_requested_by_id, user.id);
  const isRequesterOfCancellation =
    decide &&
    decide.cancellation_status === 'pending_authorization' &&
    sameUserId(decide.cancellation_requested_by_id, user.id);

  const actionableCancels = pendingCancels.filter(
    (c) => canDecide && !sameUserId(c.requested_by, user.id)
  );
  const ownPendingCancels = pendingCancels.filter((c) => sameUserId(c.requested_by, user.id));

  const { page, setPage, pageSize, total, totalPages, pageItems } = useClientPagination(filtered, {
    pageSize: 20,
    resetKey: `${status}|${q}|${filtered.length}`
  });

  return (
    <>
      <div className="topbar">
        <div>
          <h2>Reclamos</h2>
        </div>
        <div className="actions">
          <button className="btn secondary" type="button" onClick={() => load().catch((e) => setError(e.message))}>
            Actualizar
          </button>
        </div>
      </div>

      <p className="page-tip">
        Aceptar el reclamo no cancela el descuento: abre una cancelación pendiente. La segunda autorización debe hacerla
        otro usuario (admin ↔ autorizador). Quien solicitó no puede auto-autorizar.
      </p>

      {error && <div className="alert" style={{ marginBottom: '1rem' }}>{error}</div>}
      {msg && <div className="alert info" style={{ marginBottom: '1rem' }}>{msg}</div>}

      {(actionableCancels.length > 0 || ownPendingCancels.length > 0) && (
        <div className="panel" style={{ marginBottom: '0.85rem' }}>
          <div className="panel-header">
            <h3>Cancelaciones por autorizar ({pendingCancels.length})</h3>
            <ExportMenu
              title="Cancelaciones por autorizar"
              filename={`cancelaciones-pendientes-${new Date().toISOString().slice(0, 10)}`}
              rows={pendingCancels}
              columns={[
                { label: 'ID', value: 'id' },
                { label: 'Folio', value: 'loyverse_receipt_number' },
                { label: 'Colaborador', value: 'employee_name' },
                { label: 'Número de empleado', value: 'employee_code' },
                { label: 'Importe', value: 'amount', pdfValue: (c) => money(c.amount) },
                { label: 'Solicitó', value: (c) => c.requested_by_username || c.requested_by },
                { label: 'Motivo', value: 'reason' }
              ]}
            />
          </div>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Folio</th>
                  <th>Colaborador</th>
                  <th>Importe</th>
                  <th>Solicitó</th>
                  <th>Motivo</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {pendingCancels.map((c) => {
                  const mine = sameUserId(c.requested_by, user.id);
                  return (
                    <tr key={c.id}>
                      <td>{c.id}</td>
                      <td>{c.loyverse_receipt_number || '—'}</td>
                      <td>
                        {c.employee_name || '—'}{' '}
                        <span className="muted">({c.employee_code || '—'})</span>
                      </td>
                      <td>{money(c.amount)}</td>
                      <td>{c.requested_by_username || c.requested_by}</td>
                      <td className="detail-cell">{c.reason}</td>
                      <td>
                        {mine ? (
                          <span className="muted">Espere al otro usuario</span>
                        ) : (
                          <button
                            className="btn compact"
                            type="button"
                            onClick={() => { setCancelDecide(c); setNote(''); setDecide(null); }}
                          >
                            Revisar
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {ownPendingCancels.length > 0 && actionableCancels.length === 0 && (
            <p className="muted" style={{ margin: '0.75rem 1rem 1rem' }}>
              Hay solicitudes abiertas por usted. Entre con la otra cuenta ({user.role === 'admin' ? 'autorizador' : 'admin'})
              para pulsar «Autorizar cancelación».
            </p>
          )}
        </div>
      )}

      <div className="toolbar-row" role="toolbar" aria-label="Filtros de reclamos">
        <input
          className="toolbar-grow"
          placeholder="Buscar empleado, folio o motivo"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Estado">
          <option value="">Todos los estados</option>
          <option value="pending">Pendiente</option>
          <option value="approved">Aceptado</option>
          <option value="rejected">Rechazado</option>
        </select>
        <ExportMenu
          title="Reclamos"
          filename={`reclamos-${new Date().toISOString().slice(0, 10)}`}
          rows={filtered}
          columns={[
            { label: 'ID', value: 'id' },
            { label: 'Empleado', value: 'employee_name' },
            { label: 'Número de empleado', value: 'customer_code' },
            { label: 'Folio', value: 'loyverse_receipt_number' },
            { label: 'Importe', value: (c) => c.amount ?? '', pdfValue: (c) => c.amount != null ? money(c.amount) : '' },
            { label: 'Motivo', value: 'reason' },
            { label: 'Estado', value: (c) => CLAIM_STATUS_LABEL[c.status] || c.status },
            { label: 'Cancelación', value: 'cancellation_status' },
            { label: 'Fecha', value: 'created_at' }
          ]}
        />
      </div>

      <div className="panel">
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>ID</th>
                <th>Empleado</th>
                <th>Folio</th>
                <th>Importe</th>
                <th>Motivo</th>
                <th>Estado</th>
                <th>Cancelación</th>
                <th>Fecha</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 && <tr><td colSpan="8" className="empty">Sin reclamos</td></tr>}
              {pageItems.map((c) => (
                <tr
                  key={c.id}
                  className={`clickable${decide?.id === c.id ? ' is-active' : ''}`}
                  onClick={() => { setDecide(c); setCancelDecide(null); setNote(''); }}
                >
                  <td>{c.id}</td>
                  <td>{c.employee_name} <span className="muted">({c.customer_code})</span></td>
                  <td>{c.loyverse_receipt_number || '—'}</td>
                  <td>{c.amount != null ? money(c.amount) : '—'}</td>
                  <td>{c.reason}</td>
                  <td><StatusBadge status={claimStatusKey(c.status)} /></td>
                  <td>
                    {c.cancellation_status ? (
                      <StatusBadge status={c.cancellation_status} />
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                  <td>{c.created_at}</td>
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

      {decide && (
        <Modal
          title={`Reclamo #${decide.id}`}
          onClose={() => setDecide(null)}
          footer={
            <>
              <button className="btn secondary" type="button" onClick={() => setDecide(null)}>Cerrar</button>
              {canAct && (
                <>
                  <button className="btn danger" type="button" onClick={() => submit(false)}>
                    No aceptar / Rechazar
                  </button>
                  <button className="btn" type="button" onClick={() => submit(true)}>
                    Aceptar
                  </button>
                </>
              )}
              {canAuthorizeCancellation && (
                <>
                  <button className="btn danger" type="button" onClick={() => decideCancellationFromClaim(false)}>
                    Rechazar cancelación
                  </button>
                  <button className="btn" type="button" onClick={() => decideCancellationFromClaim(true)}>
                    Autorizar cancelación
                  </button>
                </>
              )}
            </>
          }
        >
          <p><strong>{decide.employee_name}</strong> ({decide.customer_code})</p>
          <p>Folio: {decide.loyverse_receipt_number || '—'} · {decide.amount != null ? money(decide.amount) : '—'}</p>
          <p><strong>Estado:</strong> <StatusBadge status={claimStatusKey(decide.status)} /></p>
          <p>{decide.reason}</p>
          {decide.reviewed_by_username && (
            <p><strong>Revisó:</strong> {decide.reviewed_by_username}</p>
          )}
          {decide.resolution_note && <p className="muted">Nota: {decide.resolution_note}</p>}
          {decide.cancellation_id && (
            <p className="muted">
              Cancelación ligada #{decide.cancellation_id}:{' '}
              <StatusBadge status={decide.cancellation_status} />
              {decide.cancellation_requested_by && (
                <> · solicitó {decide.cancellation_requested_by}</>
              )}
              {decide.cancellation_authorized_by && (
                <> · autorizó {decide.cancellation_authorized_by}</>
              )}
            </p>
          )}
          {decide.cancellation_status === 'pending_authorization' && (
            <p className="alert info" style={{ marginTop: '0.75rem' }}>
              {isRequesterOfCancellation
                ? 'Falta 2.ª autorización: usted abrió la cancelación; entre con la otra cuenta (admin/autorizador) para autorizarla.'
                : 'Puede autorizar o rechazar aquí la cancelación del descuento.'}
            </p>
          )}
          {decide.status === 'approved' &&
            ['cancelled', 'reverted'].includes(decide.movement_status) && (
            <p className="alert info" style={{ marginTop: '0.75rem' }}>
              Devolución lista: el movimiento está {decide.movement_status}; ya no se incluye en el gasto acumulado.
            </p>
          )}
          {(canAct || canAuthorizeCancellation) && (
            <>
              {canAct && (
                <p className="muted">
                  Si acepta y hay un descuento activo, se pedirá cancelación (quien acepta no puede autoautorizarla).
                </p>
              )}
              <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontWeight: 600 }}>
                Nota
                <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
              </label>
            </>
          )}
        </Modal>
      )}

      {cancelDecide && (
        <Modal
          title={`Cancelación #${cancelDecide.id}`}
          onClose={() => setCancelDecide(null)}
          footer={
            <>
              <button className="btn secondary" type="button" onClick={() => setCancelDecide(null)}>Cerrar</button>
              <button className="btn danger" type="button" onClick={() => decideCancellationStandalone(false)}>
                Rechazar
              </button>
              <button className="btn" type="button" onClick={() => decideCancellationStandalone(true)}>
                Autorizar cancelación
              </button>
            </>
          }
        >
          <p>
            <strong>{cancelDecide.employee_name || '—'}</strong>{' '}
            <span className="muted">({cancelDecide.employee_code || '—'})</span>
          </p>
          <p>
            Folio: {cancelDecide.loyverse_receipt_number || '—'} · {money(cancelDecide.amount)}
          </p>
          <p><strong>Solicitó:</strong> {cancelDecide.requested_by_username}</p>
          <p>{cancelDecide.reason}</p>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontWeight: 600 }}>
            Nota
            <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
        </Modal>
      )}
    </>
  );
}
