import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import StatusBadge from '../components/StatusBadge';
import Modal from '../components/Modal';
import { useAuth } from '../auth';
import ExportMenu from '../components/ExportMenu';

function money(n) {
  return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(n || 0);
}

function formatDate(v, withTime = true) {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  const opts = withTime
    ? { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }
    : { day: 'numeric', month: 'long', year: 'numeric' };
  return new Intl.DateTimeFormat('es-MX', opts).format(d);
}

function connLabel(node) {
  if (node?.ok) return { cls: 'ok', text: 'Conectado' };
  if (node?.configured) return { cls: 'warn', text: 'Configurado' };
  return { cls: 'muted', text: 'Sin configurar' };
}

export default function Dashboard() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [detail, setDetail] = useState(null);

  async function load() {
    try {
      setData(await api('/api/dashboard'));
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => { load(); }, []);

  async function runSync() {
    setSyncing(true);
    setError('');
    try {
      await api('/api/sync/run', { method: 'POST', body: {} });
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setSyncing(false);
    }
  }

  async function openDetail(id) {
    try {
      const res = await api(`/api/movements/${id}`);
      setDetail(res.movement);
    } catch (err) {
      setError(err.message);
    }
  }

  if (!data && !error) return <p className="muted">Cargando dashboard…</p>;

  const m = data?.metrics || {};
  const c = data?.connections || {};
  const sync = data?.lastSync;
  const payrollCuts = c.contpaqi?.payrollCuts || [];
  const periodoLabel = payrollCuts.length
    ? payrollCuts.map((cut) => `${cut.name}: ${cut.period ? `${cut.period.numero}/${cut.period.ejercicio}` : 'sin periodo asignado'}`).join(' · ')
    : 'Periodos de nómina no configurados';
  const loy = connLabel(c.loyverse);
  const cqi = connLabel(c.contpaqi);

  return (
    <>
      <div className="topbar">
        <div>
          <h2>Inicio</h2>
          <p>Resumen de ventas, descuentos a nómina y estado del sistema</p>
        </div>
        <div className="actions">
          {['admin', 'autorizador'].includes(user?.role) && (
            <button className="btn" type="button" onClick={runSync} disabled={syncing}>
              {syncing ? 'Actualizando…' : 'Actualizar ventas'}
            </button>
          )}
        </div>
      </div>

      {error && <div className="alert" style={{ marginBottom: '1rem' }}>{error}</div>}

      {(data?.inbox?.reclamosPendientes > 0 || data?.inbox?.cancelacionesPendientes > 0) && (
        <div className="alert info" style={{ marginBottom: '1rem' }}>
          {data.inbox.reclamosPendientes > 0 && (
            <>
              <Link to="/portal-reclamos">{data.inbox.reclamosPendientes} reclamo(s) pendiente(s)</Link>
              {data.inbox.cancelacionesPendientes > 0 ? ' · ' : ''}
            </>
          )}
          {data.inbox.cancelacionesPendientes > 0 && (
            <Link to="/portal-reclamos">
              {data.inbox.cancelacionesPendientes} cancelación(es) por autorizar (en detalle del reclamo)
            </Link>
          )}
        </div>
      )}

      <p className="metrics-period">
        Cifras acumuladas · {periodoLabel}
        {c.loyverse?.syncSeconds ? ` · Revisión automática cada ${c.loyverse.syncSeconds}s` : ''}
      </p>
      <div className="metrics">
        <div className="metric">
          <div className="label">Ventas detectadas</div>
          <div className="value">{m.ventasDetectadas}</div>
          <div className="hint">Movimientos registrados</div>
        </div>
        <div className="metric success">
          <div className="label">Deducciones aplicadas</div>
          <div className="value">{m.deduccionesAplicadas}</div>
          <div className="hint">Procesadas correctamente</div>
        </div>
        <div className="metric">
          <div className="label">Importe descontado</div>
          <div className="value">{money(m.importeTotal)}</div>
          <div className="hint">Total del periodo</div>
        </div>
        <div className={`metric ${m.errores ? 'danger' : 'warning'}`}>
          <div className="label">Pendientes / errores</div>
          <div className="value">{m.pendientes || 0} / {m.errores || 0}</div>
          <div className="hint">Requieren seguimiento</div>
        </div>
      </div>

      <div className="grid-2">
        <div className="panel">
          <div className="panel-header">
            <h3>Estado de conexiones</h3>
            {['admin', 'autorizador'].includes(user?.role) && (
              <Link className="link-quiet" to="/configuracion">Administrar</Link>
            )}
          </div>
          <div className="panel-body">
            <ul className="conn-list">
              <li className="conn-item">
                <div className="conn-item-main">
                  <span className={`status-dot ${c.loyverse?.ok ? 'ok' : c.loyverse?.configured ? 'warn' : 'off'}`} />
                  <div>
                    <strong>Punto de venta (Loyverse)</strong>
                    <p className="conn-msg">
                      {c.loyverse?.message || (c.loyverse?.configured ? 'Listo para conectar' : 'Falta configurar')}
                    </p>
                  </div>
                </div>
                <span className={`badge ${loy.cls === 'ok' ? 'ok' : loy.cls === 'warn' ? 'warn' : 'muted'} conn-state`}>
                  {loy.text}
                </span>
              </li>
              <li className="conn-item">
                <div className="conn-item-main">
                  <span className={`status-dot ${c.contpaqi?.ok ? 'ok' : c.contpaqi?.configured ? 'warn' : 'off'}`} />
                  <div>
                    <strong>Nómina (CONTPAQi)</strong>
                    <p className="conn-msg">
                      {c.contpaqi?.message || (c.contpaqi?.configured ? 'Listo para conectar' : 'Falta configurar')}
                    </p>
                  </div>
                </div>
                <span className={`badge ${cqi.cls === 'ok' ? 'ok' : cqi.cls === 'warn' ? 'warn' : 'muted'} conn-state`}>
                  {cqi.text}
                </span>
              </li>
            </ul>
            <p className="conn-meta">
              Concepto: {c.contpaqi?.concepto?.descripcion || '—'} · Periodo:{' '}
              {payrollCuts.length ? payrollCuts.map((cut) => `${cut.name} ${cut.period ? `${cut.period.numero}/${cut.period.ejercicio}` : '—'}`).join(' · ') : '—'}
            </p>
          </div>
        </div>

        <div className="panel">
          <div className="panel-header">
            <h3>Última actualización</h3>
            <ExportMenu
              title="Última actualización"
              filename={`ultima-actualizacion-${new Date().toISOString().slice(0, 10)}`}
              rows={sync ? [sync] : []}
              columns={[
                { label: 'ID', value: 'id' },
                { label: 'Inicio', value: 'started_at' },
                { label: 'Fin', value: 'finished_at' },
                { label: 'Origen', value: 'trigger_type' },
                { label: 'Resultado', value: 'result' },
                { label: 'Ventas consultadas', value: 'receipts_fetched' },
                { label: 'Descuentos', value: 'deductions_created' },
                { label: 'Errores', value: 'errors_count' }
              ]}
            />
          </div>
          <div className="panel-body">
            {sync ? (
              <>
                <div className="table-wrap">
                  <table className="data sync-last-row">
                    <thead>
                      <tr>
                        <th>ID</th>
                        <th>Hora</th>
                        <th>Resultado</th>
                        <th>Consultadas</th>
                        <th>Deducciones</th>
                        <th>Errores</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td>{sync.id}</td>
                        <td>{formatDate(sync.started_at)}</td>
                        <td><StatusBadge status={sync.result} /></td>
                        <td>{sync.receipts_fetched ?? 0}</td>
                        <td>{sync.deductions_created ?? 0}</td>
                        <td>{sync.errors_count ?? 0}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <p className="muted" style={{ margin: '0.55rem 0 0' }}>
                  {sync.trigger_type === 'manual' ? 'Manual'
                    : sync.trigger_type === 'scheduled' ? 'Automática'
                    : sync.trigger_type === 'simulate' ? 'Prueba'
                    : sync.trigger_type}
                  {(sync.errors_count > 0 || sync.result === 'failed')
                    ? ' · Hay incidencias en este ciclo.'
                    : ''}
                </p>
              </>
            ) : (
              <p className="muted">Aún no se ha actualizado ninguna venta.</p>
            )}
          </div>
        </div>
      </div>

      <div className="panel" style={{ marginTop: '0.85rem' }}>
        <div className="panel-header">
          <h3>Requieren atención</h3>
          <ExportMenu
            title="Movimientos que requieren atención"
            filename={`movimientos-con-atencion-${new Date().toISOString().slice(0, 10)}`}
            rows={data?.recentErrors || []}
            columns={[
              { label: 'Folio', value: 'loyverse_receipt_number' },
              { label: 'Número de empleado', value: 'employee_code' },
              { label: 'Importe', value: 'amount', pdfValue: (r) => money(r.amount) },
              { label: 'Estado', value: 'status' },
              { label: 'Detalle', value: (r) => r.last_error || r.status_detail || '' }
            ]}
          />
          <Link className="link-quiet" to="/movimientos">Ver todos</Link>
        </div>
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Folio</th>
                <th>Empleado</th>
                <th>Importe</th>
                <th>Estado</th>
                <th>Qué pasó</th>
              </tr>
            </thead>
            <tbody>
              {(data?.recentErrors || []).length === 0 && (
                <tr><td colSpan="5" className="empty">Sin errores recientes</td></tr>
              )}
              {(data?.recentErrors || []).map((r) => (
                <tr
                  key={r.id}
                  className={`clickable ${r.status === 'error' ? 'row-error' : 'row-attention'}${detail?.id === r.id ? ' is-active' : ''}`}
                  onClick={() => openDetail(r.id)}
                >
                  <td className="folio">{r.loyverse_receipt_number}</td>
                  <td>{r.employee_code || '—'}</td>
                  <td className="amount">{money(r.amount)}</td>
                  <td><StatusBadge status={r.status} /></td>
                  <td className="detail-cell">{r.last_error || r.status_detail || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {detail && (
        <Modal
          title={`Movimiento ${detail.loyverse_receipt_number || detail.id}`}
          onClose={() => setDetail(null)}
          footer={
            <button className="btn secondary" type="button" onClick={() => setDetail(null)}>
              Cerrar
            </button>
          }
        >
          <p><strong>Empleado:</strong> {detail.employee_code || '—'}</p>
          <p><strong>Importe:</strong> {money(detail.amount)}</p>
          <p><strong>Estado:</strong> <StatusBadge status={detail.status} /></p>
          <p><strong>Detalle:</strong> {detail.status_detail || detail.last_error || '—'}</p>
        </Modal>
      )}
    </>
  );
}
