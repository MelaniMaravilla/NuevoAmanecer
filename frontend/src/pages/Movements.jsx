import { useEffect, useState } from 'react';
import { api } from '../api';
import StatusBadge from '../components/StatusBadge';
import Modal from '../components/Modal';
import Pagination, { useClientPagination } from '../components/Pagination';
import ExportMenu from '../components/ExportMenu';
import { useAuth } from '../auth';

function money(n) {
  return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(n || 0);
}

function explainMovement(detail) {
  const raw = String(detail?.status_detail || detail?.last_error || '');
  const bits = [];
  if (/sin comprador|buyer/i.test(raw)) bits.push('No se identificó el cliente Loyverse (código / portal).');
  if (/sin empleado de nómina|NOMINA_CODE|no existe en CONTPAQi/i.test(raw)) {
    bits.push('El código no está en Contpaqi: visible en portal, sin deducción de nómina.');
  }
  if (/Solo portal|sin CONTPAQi|portal_only|Visible en portal/i.test(raw)) {
    bits.push('Contpaqi no está conectado o no aplicó: queda en portal / pendiente.');
  }
  if (/Tipo de pago nómina no configurado/i.test(raw)) {
    bits.push('No hay tipo de pago «Descuento Nómina» configurado; se usó el cobro total.');
  }
  if (/Periodo|CONCEPTO/i.test(raw)) bits.push('Revise periodo o concepto de nómina en Configuración.');
  if (!bits.length && raw) bits.push(raw);
  if (!bits.length) {
    if (detail?.status === 'pending_validation') bits.push('Pendiente de validación / escritura en nómina.');
    else if (detail?.status === 'applied') bits.push('Descuento aplicado o listo en el flujo de nómina.');
    else bits.push('Sin detalle adicional.');
  }
  return bits;
}

export default function Movements() {
  const { user } = useAuth();
  const [rows, setRows] = useState([]);
  const [filters, setFilters] = useState({ from: '', to: '', employee: '', periodo: '', status: '', q: '' });
  const [detail, setDetail] = useState(null);
  const [cancelFor, setCancelFor] = useState(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  async function load() {
    const qs = new URLSearchParams();
    Object.entries(filters).forEach(([k, v]) => v && qs.set(k, v));
    const data = await api(`/api/movements?${qs}`);
    setRows(data.movements || []);
  }

  useEffect(() => { load().catch((e) => setError(e.message)); }, []);

  async function openDetail(id) {
    const data = await api(`/api/movements/${id}`);
    setDetail(data.movement);
  }

  async function retry(id) {
    setError('');
    try {
      await api(`/api/movements/${id}/retry`, { method: 'POST', body: {} });
      setMsg('Se volvió a intentar procesar el movimiento');
      setDetail(null);
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function requestCancel() {
    try {
      await api('/api/cancellations', {
        method: 'POST',
        body: { movementId: cancelFor.id, reason }
      });
      setCancelFor(null);
      setReason('');
      setDetail(null);
      setMsg('Solicitud de cancelación registrada');
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  const canCancel = detail && ['admin', 'autorizador'].includes(user.role) &&
    ['applied', 'pending_validation', 'error', 'needs_cancellation_review'].includes(detail.status);
  const canRetry = detail && ['error', 'needs_intervention'].includes(detail.status);

  const filterKey = `${filters.from}|${filters.to}|${filters.employee}|${filters.periodo}|${filters.status}|${filters.q}|${rows.length}`;
  const { page, setPage, pageSize, total, totalPages, pageItems } = useClientPagination(rows, {
    pageSize: 20,
    resetKey: filterKey
  });

  return (
    <>
      <div className="topbar">
        <div>
          <h2>Movimientos</h2>
          <p>Compras del comedor que se descuentan al colaborador. Pulse una fila para ver el resumen.</p>
        </div>
        <div className="actions">
          <ExportMenu
            title="Movimientos"
            filename={`movimientos-${new Date().toISOString().slice(0, 10)}`}
            rows={rows}
            columns={[
              { label: 'Folio', value: 'loyverse_receipt_number' },
              { label: 'Fecha', value: (r) => r.receipt_created_at || r.created_at },
              { label: 'Número de empleado', value: 'employee_code' },
              { label: 'Nombre', value: 'employee_name' },
              { label: 'Importe', value: 'amount', pdfValue: (r) => money(r.amount) },
              { label: 'Concepto', value: 'concepto_descripcion' },
              { label: 'Periodo', value: (r) => r.periodo_numero ? `${r.periodo_numero}/${r.periodo_ejercicio}` : '' },
              { label: 'Estado', value: 'status' },
              { label: 'Detalle', value: (r) => r.status_detail || r.last_error || '' }
            ]}
          />
          <button className="btn secondary" type="button" onClick={() => load()}>Actualizar</button>
        </div>
      </div>

      {error && <div className="alert" style={{ marginBottom: '1rem' }}>{error}</div>}
      {msg && <div className="alert info" style={{ marginBottom: '1rem' }}>{msg}</div>}

      <div className="filters">
        <input type="date" value={filters.from} onChange={(e) => setFilters({ ...filters, from: e.target.value })} aria-label="Desde" />
        <input type="date" value={filters.to} onChange={(e) => setFilters({ ...filters, to: e.target.value })} aria-label="Hasta" />
        <input placeholder="Código o nombre" value={filters.employee} onChange={(e) => setFilters({ ...filters, employee: e.target.value })} />
        <input placeholder="Núm. periodo" value={filters.periodo} onChange={(e) => setFilters({ ...filters, periodo: e.target.value })} />
        <select value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })}>
          <option value="">Todos los estados</option>
          <option value="applied">Aplicada</option>
          <option value="pending_validation">Pendiente nómina</option>
          <option value="error">Error</option>
          <option value="cancelled">Cancelada</option>
          <option value="needs_intervention">Requiere revisión</option>
        </select>
        <input placeholder="Buscar folio" value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value })} />
        <button className="btn" type="button" onClick={() => load().catch((e) => setError(e.message))}>Filtrar</button>
      </div>

      <div className="panel">
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Folio</th>
                <th>Fecha</th>
                <th>Colaborador</th>
                <th>Importe</th>
                <th>Concepto</th>
                <th>Periodo</th>
                <th>Estado</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan="7" className="empty">
                    No hay resultados para esta búsqueda.
                    <span className="muted" style={{ display: 'block', marginTop: '0.35rem', fontWeight: 400 }}>
                      Revisa fechas, estado y colaborador; después pulsa Actualizar. Si el servicio está disponible,
                      el filtro o periodo seleccionado puede explicar que la lista aparezca vacía.
                    </span>
                  </td>
                </tr>
              )}
              {pageItems.map((r) => (
                <tr
                  key={r.id}
                  className={`clickable${detail?.id === r.id ? ' is-active' : ''}`}
                  onClick={() => openDetail(r.id)}
                >
                  <td>{r.loyverse_receipt_number}</td>
                  <td>{r.receipt_created_at || r.created_at}</td>
                  <td>{r.employee_name} <span className="muted">({r.employee_code})</span></td>
                  <td>{money(r.amount)}</td>
                  <td>{r.concepto_descripcion || '—'}</td>
                  <td>{r.periodo_numero ? `${r.periodo_numero}/${r.periodo_ejercicio}` : '—'}</td>
                  <td><StatusBadge status={r.status} /></td>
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

      {detail && (
        <Modal
          title={`Movimiento ${detail.loyverse_receipt_number}`}
          onClose={() => setDetail(null)}
          footer={
            <>
              <button className="btn secondary" type="button" onClick={() => setDetail(null)}>Cerrar</button>
              {canRetry && (
                <button className="btn" type="button" onClick={() => retry(detail.id)}>Reintentar</button>
              )}
              {canCancel && (
                <button className="btn danger" type="button" onClick={() => setCancelFor(detail)}>Solicitar cancelación</button>
              )}
            </>
          }
        >
          <p><strong>Colaborador:</strong> {detail.employee_name} ({detail.employee_code})</p>
          <p><strong>Importe:</strong> {money(detail.amount)}</p>
          <p><strong>Estado:</strong> <StatusBadge status={detail.status} /></p>
          <p><strong>Concepto:</strong> {detail.concepto_descripcion || '—'}</p>
          <p><strong>Qué pasó:</strong></p>
          <ul style={{ marginTop: 0, paddingLeft: '1.1rem' }}>
            {explainMovement(detail).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          {detail.status_detail && (
            <p className="muted" style={{ fontSize: '0.85rem' }}>{detail.status_detail}</p>
          )}
        </Modal>
      )}

      {cancelFor && (
        <Modal
          title="Solicitar cancelación"
          onClose={() => setCancelFor(null)}
          footer={
            <>
              <button className="btn secondary" type="button" onClick={() => setCancelFor(null)}>Cerrar</button>
              <button className="btn danger" type="button" onClick={requestCancel} disabled={!reason.trim()}>
                Enviar solicitud
              </button>
            </>
          }
        >
          <p>Folio {cancelFor.loyverse_receipt_number} · {money(cancelFor.amount)}</p>
          <p className="muted">Otro usuario con permiso de autorización deberá aprobarla.</p>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontWeight: 600 }}>
            Motivo
            <textarea rows={4} value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
        </Modal>
      )}
    </>
  );
}
