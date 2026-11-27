import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import SearchableSelect from '../components/SearchableSelect';

const empty = {
  loyverseToken: '',
  syncSeconds: 30,
  server: '',
  instance: '',
  user: '',
  password: '',
  database: '',
  encrypt: false,
  trustServerCertificate: true
};

const DEFAULT_CUTS = [
  { key: 'first', name: 'Primer corte', startDay: 9, endDay: 20, period: null },
  { key: 'second', name: 'Segundo corte', startDay: 21, endDay: 8, period: null }
];

const connectionLabels = {
  ok: 'Última prueba correcta',
  stale: 'Prueba antigua; conviene repetirla',
  error: 'La última prueba falló',
  not_configured: 'Conexión sin configurar',
  not_tested: 'Aún no se ha probado'
};

const incidentLabels = {
  revisar_configuracion_o_mapeo: 'Revisar configuración o mapeo',
  requiere_revision_y_autorizacion: 'Requiere revisión y autorización',
  conexion_o_sistema_externo: 'Revisar conexión externa',
  revisar_detalle: 'Revisar detalle del evento'
};

const syncLabels = {
  success: 'Completada',
  completed_with_errors: 'Completada con incidencias',
  failed: 'Falló',
  running: 'En curso',
  interrupted: 'Se interrumpió'
};

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('es-MX');
}

function formatUptime(seconds = 0) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return `${hours} h ${minutes} min`;
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return '—';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function Settings() {
  const [cfg, setCfg] = useState(null);
  const [form, setForm] = useState(empty);
  const [concepts, setConcepts] = useState([]);
  const [periods, setPeriods] = useState([]);
  const [payrollCuts, setPayrollCuts] = useState(DEFAULT_CUTS);
  const [databases, setDatabases] = useState([]);
  const [paymentTypes, setPaymentTypes] = useState([]);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [syncRange, setSyncRange] = useState({ dateFrom: '', dateTo: '' });
  const [sim, setSim] = useState({ customerCode: 'E001', customerName: 'Ana García López', amount: '50' });
  const [showTestTools, setShowTestTools] = useState(false);
  const [diagnostics, setDiagnostics] = useState(null);
  const [diagnosticsError, setDiagnosticsError] = useState('');
  const [showDiagnostics, setShowDiagnostics] = useState(false);

  async function load() {
    const data = await api('/api/config');
    setCfg(data);
    setPayrollCuts(data.contpaqi.payrollCuts || DEFAULT_CUTS);
    setForm({
      loyverseToken: '',
      syncSeconds: data.loyverse.syncSeconds || 30,
      server: data.contpaqi.server || '',
      instance: data.contpaqi.instance || '',
      user: data.contpaqi.user || '',
      password: '',
      database: data.contpaqi.database || '',
      encrypt: Boolean(data.contpaqi.encrypt),
      trustServerCertificate: data.contpaqi.trustServerCertificate !== false
    });
  }

  async function loadDiagnostics() {
    try {
      const data = await api('/api/admin/operations/status');
      setDiagnostics(data);
      setDiagnosticsError('');
    } catch (err) {
      setDiagnosticsError(err.message);
    }
  }

  useEffect(() => {
    load().catch((e) => setError(e.message));
    loadDiagnostics();
  }, []);

  function flash(ok, text) {
    if (ok) { setMsg(text); setError(''); }
    else { setError(text); setMsg(''); }
  }

  async function saveLoyverse() {
    setBusy('loyverse');
    try {
      const data = await api('/api/config/loyverse', {
        method: 'PUT',
        body: {
          token: form.loyverseToken || undefined,
          syncSeconds: Number(form.syncSeconds)
        }
      });
      setCfg(data);
      setForm((f) => ({ ...f, loyverseToken: '' }));
      flash(true, 'Configuración Loyverse guardada');
    } catch (err) {
      flash(false, err.message);
    } finally {
      setBusy('');
    }
  }

  async function testLoyverse() {
    setBusy('loyverse-test');
    try {
      const r = await api('/api/config/loyverse/test', { method: 'POST', body: {} });
      flash(r.ok, r.message);
      await load();
    } catch (err) {
      flash(false, err.message);
    } finally {
      setBusy('');
    }
  }

  async function saveContpaqi() {
    setBusy('sql');
    try {
      const data = await api('/api/config/contpaqi', {
        method: 'PUT',
        body: {
          server: form.server,
          instance: form.instance,
          user: form.user,
          password: form.password || undefined,
          database: form.database,
          encrypt: form.encrypt,
          trustServerCertificate: form.trustServerCertificate
        }
      });
      setCfg(data);
      setForm((f) => ({ ...f, password: '' }));
      flash(true, 'Configuración CONTPAQi guardada');
    } catch (err) {
      flash(false, err.message);
    } finally {
      setBusy('');
    }
  }

  async function testSql() {
    setBusy('sql-test');
    try {
      const r = await api('/api/config/contpaqi/test', { method: 'POST', body: {} });
      flash(r.ok, r.message);
      await load();
    } catch (err) {
      flash(false, err.message);
    } finally {
      setBusy('');
    }
  }

  async function loadDatabases() {
    setBusy('dbs');
    try {
      const data = await api('/api/config/contpaqi/databases');
      setDatabases(data.databases || []);
      flash(true, data.note || 'Bases obtenidas');
    } catch (err) {
      flash(false, err.message);
    } finally {
      setBusy('');
    }
  }

  async function loadConcepts() {
    setBusy('concepts');
    try {
      const data = await api('/api/config/contpaqi/concepts');
      setConcepts(data.concepts || []);
    } catch (err) {
      flash(false, err.message);
    } finally {
      setBusy('');
    }
  }

  async function loadPeriods() {
    setBusy('periods');
    try {
      const data = await api('/api/config/contpaqi/periods');
      setPeriods(data.periods || []);
    } catch (err) {
      flash(false, err.message);
    } finally {
      setBusy('');
    }
  }

  async function loadPaymentTypes() {
    setBusy('paytypes');
    try {
      const data = await api('/api/config/loyverse/payment-types');
      setPaymentTypes(data.paymentTypes || []);
      flash(true, `Tipos de pago Loyverse: ${(data.paymentTypes || []).length}`);
    } catch (err) {
      flash(false, err.message);
    } finally {
      setBusy('');
    }
  }

  async function selectPaymentType(p) {
    setBusy('paytype-save');
    try {
      const data = await api('/api/config/loyverse', {
        method: 'PUT',
        body: {
          paymentTypeId: p.id,
          paymentTypeName: p.name
        }
      });
      setCfg(data);
      flash(true, `Solo se descontará con el pago «${p.name}»`);
    } catch (err) {
      flash(false, err.message);
    } finally {
      setBusy('');
    }
  }

  async function clearPaymentType() {
    setBusy('paytype-clear');
    try {
      const data = await api('/api/config/loyverse', {
        method: 'PUT',
        body: { clearPaymentType: true }
      });
      setCfg(data);
      flash(true, 'Tipo de pago de nómina quitado');
    } catch (err) {
      flash(false, err.message);
    } finally {
      setBusy('');
    }
  }

  async function selectConcept(c) {
    const data = await api('/api/config/contpaqi', {
      method: 'PUT',
      body: {
        conceptoId: c.id,
        conceptoNumero: c.numero,
        conceptoDescripcion: c.descripcion
      }
    });
    setCfg(data);
    flash(true, `Concepto de nómina seleccionado: ${c.descripcion}`);
  }

  async function savePayrollCuts() {
    setBusy('payroll-cuts');
    try {
      const data = await api('/api/config/payroll-cuts', {
        method: 'PUT',
        body: { cuts: payrollCuts }
      });
      setCfg(data);
      setPayrollCuts(data.payrollCuts || data.contpaqi.payrollCuts || DEFAULT_CUTS);
      flash(true, 'Cortes de nómina guardados');
    } catch (err) {
      flash(false, err.message);
    } finally {
      setBusy('');
    }
  }

  const paymentOptions = useMemo(() => {
    const list = [...paymentTypes];
    const cur = cfg?.loyverse?.paymentType;
    if (cur?.id && !list.some((p) => String(p.id) === String(cur.id))) {
      list.unshift({ id: cur.id, name: cur.name, type: '' });
    }
    return list;
  }, [paymentTypes, cfg]);

  const conceptOptions = useMemo(() => {
    const list = [...concepts];
    const cur = cfg?.contpaqi?.concepto;
    if (cur?.id && !list.some((c) => Number(c.id) === Number(cur.id))) {
      list.unshift({ id: cur.id, numero: cur.numero, descripcion: cur.descripcion });
    }
    return list;
  }, [concepts, cfg]);

  const periodOptions = useMemo(() => {
    const byId = new Map(periods.map((period) => [String(period.id), period]));
    const candidates = [
      ...(cfg?.contpaqi?.payrollCuts || []).map((cut) => cut.period),
      ...payrollCuts.map((cut) => cut.period)
    ].filter((period) => period?.id);
    candidates.forEach((period) => {
      if (!byId.has(String(period.id))) byId.set(String(period.id), period);
    });
    return [...byId.values()];
  }, [periods, cfg, payrollCuts]);

  async function runManualSync(overrideRange) {
    const dates = overrideRange || syncRange;
    setBusy('sync');
    try {
      const body = {};
      if (dates.dateFrom) body.dateFrom = `${dates.dateFrom}T00:00:00.000Z`;
      if (dates.dateTo) body.dateTo = `${dates.dateTo}T23:59:59.999Z`;
      const result = await api('/api/sync/run', { method: 'POST', body });
      flash(
        true,
        `Actualización #${result.syncRunId || result.id || '—'} · ${result.result || 'ok'} · ` +
        `consultadas ${result.receiptsFetched ?? 0}, deducciones ${result.deductionsCreated ?? 0}` +
        (result.errors ? `, errores ${result.errors}` : '')
      );
    } catch (err) {
      flash(false, err.message);
    } finally {
      setBusy('');
    }
  }

  async function restartApi() {
    if (!diagnostics?.service?.restartEnabled) return;
    if (!window.confirm('La API dejará de responder durante unos segundos. La sincronización no debe estar en curso. ¿Solicitar reinicio?')) return;
    setBusy('restart');
    try {
      await api('/api/admin/operations/restart', { method: 'POST', body: {} });
      flash(true, 'Reinicio solicitado. La página se actualizará cuando la API vuelva a responder.');
      setTimeout(() => window.location.reload(), 7000);
    } catch (err) {
      flash(false, err.message);
      await loadDiagnostics();
    } finally {
      setBusy('');
    }
  }

  const diagnosticWarnings = diagnostics
    ? diagnostics.checks.filter((check) => check.state === 'attention').length +
      ['loyverse', 'contpaqi'].filter((key) => diagnostics.connections[key].state !== 'ok').length
    : 0;

  if (!cfg) {
    return (
      <section className="panel" style={{ padding: '1rem' }}>
        <p className={error ? 'alert' : 'muted'} style={{ marginTop: 0 }}>
          {error ? `No se pudo cargar Configuración: ${error}` : diagnosticsError || 'Conectando con la API…'}
        </p>
        {(error || diagnosticsError) && (
          <p className="muted">Si la API no responde de forma sostenida, reiníciala desde el servicio de Windows del servidor; el botón dentro del panel requiere que la API siga atendiendo solicitudes.</p>
        )}
        <button className="btn secondary" type="button" onClick={() => {
          setError('');
          load().catch((err) => setError(err.message));
          loadDiagnostics();
        }}>Reintentar</button>
      </section>
    );
  }

  return (
    <>
      <div className="topbar">
        <div>
          <h2>Configuración</h2>
          <p>Conecte el punto de venta y la nómina. Los secretos se guardan de forma segura.</p>
        </div>
      </div>

      {error && <div className="alert" style={{ marginBottom: '1rem' }}>{error}</div>}
      {msg && <div className="alert info" style={{ marginBottom: '1rem' }}>{msg}</div>}

      <section className="panel" style={{ marginBottom: '1rem' }} aria-label="Estado del servicio">
        <div className="panel-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem' }}>
          <div>
            <h3 style={{ margin: 0 }}>Estado del servicio</h3>
            <span className="muted" style={{ fontSize: '0.88rem' }}>
              {diagnosticsError || (diagnostics
                ? `API disponible · ${diagnosticWarnings ? `${diagnosticWarnings} punto(s) por revisar` : 'sin alertas de configuración'}`
                : 'Consultando estado…')}
            </span>
          </div>
          <div className="actions" style={{ margin: 0 }}>
            <button className="btn secondary" type="button" onClick={() => loadDiagnostics()} disabled={!!busy}>
              Actualizar estado
            </button>
            <button
              className="btn secondary"
              type="button"
              onClick={restartApi}
              disabled={!!busy || !diagnostics?.service?.restartEnabled || diagnostics?.sync?.inProgress}
              title={diagnostics?.service?.restartReason || ''}
            >
              {busy === 'restart' ? 'Reiniciando…' : 'Reiniciar API'}
            </button>
          </div>
        </div>
        {diagnostics && (
          <div className="panel-body" style={{ paddingTop: 0 }}>
            <p className="muted" style={{ margin: '0 0 0.65rem', fontSize: '0.85rem' }}>
              El panel responde. Las pruebas de Loyverse y CONTPAQi muestran su último resultado conocido; no sustituyen una prueba actual.
            </p>
            {showDiagnostics && (
              <div style={{ display: 'grid', gap: '0.8rem' }}>
                <div className="form-grid">
                  <div><strong>API</strong><div className="muted">Versión {diagnostics.service.version} · Node {diagnostics.service.node} · activa {formatUptime(diagnostics.service.uptimeSeconds)} · BD {formatBytes(diagnostics.service.databaseSizeBytes)}</div></div>
                  <div><strong>Sincronización</strong><div className="muted">{diagnostics.sync.inProgress ? 'En curso' : diagnostics.sync.scheduler.enabled ? `Programada cada ${diagnostics.sync.scheduler.intervalSeconds} s` : 'Programador detenido'}</div></div>
                  <div><strong>Loyverse</strong><div className="muted">{connectionLabels[diagnostics.connections.loyverse.state]} · {formatDate(diagnostics.connections.loyverse.lastTestAt)}</div><div className="muted">{diagnostics.connections.loyverse.message}</div></div>
                  <div><strong>CONTPAQi</strong><div className="muted">{connectionLabels[diagnostics.connections.contpaqi.state]} · {formatDate(diagnostics.connections.contpaqi.lastTestAt)}</div><div className="muted">{diagnostics.connections.contpaqi.message}</div></div>
                </div>
                <div>
                  <strong>Revisión de configuración</strong>
                  <ul className="muted" style={{ margin: '0.35rem 0', paddingLeft: '1.2rem' }}>
                    {diagnostics.checks.map((check) => (
                      <li key={check.key}>
                        {check.state === 'ready' ? 'Listo' : check.state === 'per_sale' ? 'Se revisa por venta' : 'Por revisar'} · {check.label}: {check.help}
                      </li>
                    ))}
                  </ul>
                </div>
                <div>
                  <strong>Última sincronización</strong>
                  <p className="muted" style={{ margin: '0.25rem 0' }}>
                    {diagnostics.sync.latest
                      ? `#${diagnostics.sync.latest.id} · ${syncLabels[diagnostics.sync.latest.result] || diagnostics.sync.latest.result} · ${formatDate(diagnostics.sync.latest.finished_at || diagnostics.sync.latest.started_at)} · ${diagnostics.sync.latest.receipts_fetched || 0} recibos · ${diagnostics.sync.latest.errors_count || 0} errores`
                      : 'Aún no hay sincronizaciones registradas.'}
                  </p>
                </div>
                <div>
                  <strong>Eventos recientes</strong>
                  {diagnostics.incidents.length ? (
                    <ul className="muted" style={{ margin: '0.35rem 0', paddingLeft: '1.2rem' }}>
                      {diagnostics.incidents.slice(0, 5).map((incident) => (
                        <li key={incident.id}>{incidentLabels[incident.category] || incidentLabels.revisar_detalle}: {incident.message} · {formatDate(incident.created_at)}</li>
                      ))}
                    </ul>
                  ) : <p className="muted" style={{ margin: '0.25rem 0' }}>Sin eventos recientes registrados.</p>}
                </div>
                <p className="muted" style={{ margin: 0, fontSize: '0.85rem' }}>
                  Si una lista aparece vacía pero el servicio está disponible, revisa el periodo, estado, empleado y filtros activos antes de concluir que faltan datos.
                  {diagnostics.service.restartConfigured ? '' : ' El reinicio desde aquí se habilitará al instalar la API como servicio con recuperación automática.'}
                </p>
              </div>
            )}
            <button className="btn secondary" type="button" style={{ marginTop: '0.5rem' }} onClick={() => setShowDiagnostics((value) => !value)}>
              {showDiagnostics ? 'Ocultar detalles' : 'Ver detalles'}
            </button>
          </div>
        )}
      </section>

      <div className="panel" style={{ marginBottom: '1rem' }}>
        <div className="panel-header"><h3>Punto de venta (Loyverse)</h3></div>
        <div className="panel-body form-grid">
          <label className="full">
            Clave de acceso Loyverse
            <input
              type="password"
              placeholder={cfg.loyverse.tokenConfigured ? cfg.loyverse.tokenMasked : 'Pegar clave de acceso'}
              value={form.loyverseToken}
              onChange={(e) => setForm({ ...form, loyverseToken: e.target.value })}
            />
          </label>
          <label>
            Revisar ventas cada (segundos)
            <input
              type="number"
              min={15}
              max={3600}
              step={5}
              value={form.syncSeconds}
              onChange={(e) => setForm({ ...form, syncSeconds: e.target.value })}
            />
          </label>
          <label>
            Última prueba
            <input readOnly value={cfg.loyverse.lastTestAt ? `${cfg.loyverse.lastTestOk ? 'OK' : 'Error'} · ${cfg.loyverse.lastTestAt}` : '—'} />
          </label>
          <p className="full muted" style={{ margin: 0 }}>
            Recomendado 30 s para que la compra aparezca casi al instante y el colaborador pueda reclamar sin esperar.
            Mínimo 15 s.
          </p>
          <div className="full actions">
            <button className="btn secondary" type="button" disabled={!!busy} onClick={loadPaymentTypes}>
              Cargar tipos de pago
            </button>
          </div>
          <SearchableSelect
            label="Tipo de pago para descuento a nómina"
            value={cfg.loyverse.paymentType?.id || ''}
            options={paymentOptions}
            getOptionValue={(p) => p.id}
            getOptionLabel={(p) => (p.type ? `${p.name} (${p.type})` : p.name)}
            searchPlaceholder="Buscar tipo de pago…"
            hint="Solo ese cobro genera rebaja a nómina; efectivo o tarjeta no."
            disabled={!!busy}
            onChange={(id) => {
              if (!id) {
                clearPaymentType();
                return;
              }
              const p = paymentOptions.find((x) => String(x.id) === String(id));
              if (p) selectPaymentType(p);
            }}
          />
          <div className="full actions">
            <button className="btn" type="button" disabled={!!busy} onClick={saveLoyverse}>Guardar</button>
            <button className="btn secondary" type="button" disabled={!!busy} onClick={testLoyverse}>Probar conexión</button>
          </div>
        </div>
      </div>

      <div className="panel" style={{ marginBottom: '1rem' }}>
        <div className="panel-header"><h3>Nómina (CONTPAQi)</h3></div>
        <div className="panel-body form-grid">
          <label>
            Servidor
            <input value={form.server} onChange={(e) => setForm({ ...form, server: e.target.value })} placeholder="localhost o IP" />
          </label>
          <label>
            Instancia
            <input value={form.instance} onChange={(e) => setForm({ ...form, instance: e.target.value })} placeholder="COMPAC / SQLEXPRESS" />
          </label>
          <label>
            Usuario
            <input value={form.user} onChange={(e) => setForm({ ...form, user: e.target.value })} />
          </label>
          <label>
            Contraseña
            <input
              type="password"
              placeholder={cfg.contpaqi.passwordConfigured ? cfg.contpaqi.passwordMasked : 'Contraseña'}
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
            />
          </label>
          <label>
            Base de datos empresa
            <input value={form.database} onChange={(e) => setForm({ ...form, database: e.target.value })} list="db-list" />
            <datalist id="db-list">
              {databases.map((d) => <option key={d} value={d} />)}
            </datalist>
          </label>
          <label>
            Última prueba
            <input readOnly value={cfg.contpaqi.lastTestAt ? `${cfg.contpaqi.lastTestOk ? 'OK' : 'Error'} · ${cfg.contpaqi.lastTestAt}` : '—'} />
          </label>
          <div className="full actions">
            <button className="btn" type="button" disabled={!!busy} onClick={saveContpaqi}>Guardar conexión</button>
            <button className="btn secondary" type="button" disabled={!!busy} onClick={testSql}>Probar conexión</button>
            <button className="btn secondary" type="button" disabled={!!busy} onClick={loadDatabases}>Consultar empresas/BD</button>
            <button className="btn secondary" type="button" disabled={!!busy} onClick={loadConcepts}>Cargar conceptos</button>
            <button className="btn secondary" type="button" disabled={!!busy} onClick={loadPeriods}>Cargar periodos</button>
          </div>
          <SearchableSelect
            label="Concepto de descuento en nómina (ej. Comedor)"
            value={cfg.contpaqi.concepto?.id != null ? String(cfg.contpaqi.concepto.id) : ''}
            options={conceptOptions}
            getOptionValue={(c) => c.id}
            getOptionLabel={(c) => `${c.numero} · ${c.descripcion}`}
            searchPlaceholder="Buscar concepto…"
            hint="Concepto con el que aparece el descuento en la nómina."
            disabled={!!busy}
            onChange={(id) => {
              if (!id) return;
              const c = conceptOptions.find((x) => String(x.id) === String(id));
              if (c) selectConcept(c);
            }}
          />
          <div className="full payroll-cuts">
            <div>
              <h3>Cortes y periodos de nómina</h3>
              <p className="muted" style={{ margin: '0.25rem 0 0' }}>
                Ajusta los días de cada corte y asigna el periodo abierto de CONTPAQi donde se descontarán sus compras.
              </p>
            </div>
            {payrollCuts.map((cut) => (
              <section className="payroll-cut" key={cut.key}>
                <h4>{cut.name}</h4>
                <div className="payroll-cut-days">
                  <label>
                    Día inicial
                    <input type="number" min="1" max="31" value={cut.startDay}
                      onChange={(e) => setPayrollCuts((current) => current.map((item) => item.key === cut.key ? { ...item, startDay: e.target.value } : item))} />
                  </label>
                  <label>
                    Día final
                    <input type="number" min="1" max="31" value={cut.endDay}
                      onChange={(e) => setPayrollCuts((current) => current.map((item) => item.key === cut.key ? { ...item, endDay: e.target.value } : item))} />
                  </label>
                </div>
                <SearchableSelect
                  label="Periodo CONTPAQi para este corte"
                  value={cut.period?.id != null ? String(cut.period.id) : ''}
                  options={periodOptions}
                  getOptionValue={(p) => p.id}
                  getOptionLabel={(p) => {
                    const dates = p.fechaInicio || p.fechaFin
                      ? ` · ${String(p.fechaInicio || '').slice(0, 10)} → ${String(p.fechaFin || '').slice(0, 10)}`
                      : '';
                    return `${p.numero}/${p.ejercicio}${dates}`;
                  }}
                  searchPlaceholder="Buscar periodo…"
                  hint="Selecciona el periodo abierto donde se aplicará este corte."
                  disabled={!!busy}
                  onChange={(id) => setPayrollCuts((current) => current.map((item) => item.key === cut.key
                    ? { ...item, period: periodOptions.find((period) => String(period.id) === String(id)) || null }
                    : item))}
                />
              </section>
            ))}
            <p className="muted">Valores iniciales: primer corte del 9 al 20; segundo corte del 21 al 8 del mes siguiente.</p>
            <button className="btn" type="button" disabled={!!busy} onClick={savePayrollCuts}>
              {busy === 'payroll-cuts' ? 'Guardando…' : 'Guardar cortes de nómina'}
            </button>
          </div>
          <p className="full muted">
            Los descuentos se preparan y quedan pendientes de validación en nómina hasta confirmar.
          </p>
        </div>
      </div>

      <div className="panel" style={{ marginTop: '1rem', marginBottom: '1rem' }}>
        <div className="panel-header"><h3>Actualizar ventas por fechas</h3></div>
        <div className="panel-body">
          <div className="filters" style={{ marginBottom: 0 }}>
            <input
              type="date"
              value={syncRange.dateFrom}
              onChange={(e) => setSyncRange({ ...syncRange, dateFrom: e.target.value })}
              aria-label="Fecha desde"
            />
            <input
              type="date"
              value={syncRange.dateTo}
              onChange={(e) => setSyncRange({ ...syncRange, dateTo: e.target.value })}
              aria-label="Fecha hasta"
            />
            <button className="btn" type="button" disabled={!!busy} onClick={() => runManualSync()}>
              {busy === 'sync' ? 'Actualizando…' : 'Actualizar rango'}
            </button>
            <button
              className="btn secondary"
              type="button"
              disabled={!!busy}
              onClick={() => {
                setSyncRange({ dateFrom: '', dateTo: '' });
                runManualSync({ dateFrom: '', dateTo: '' });
              }}
            >
              Últimas 24 h
            </button>
          </div>
          <p className="muted" style={{ marginTop: '0.75rem', marginBottom: 0 }}>
            Sin fechas se revisan las últimas 24 h. El inicio del admin también dispara sync con «Actualizar ventas».
          </p>
        </div>
      </div>

      <div className="panel" style={{ marginBottom: '1rem' }}>
        <div className="panel-header">
          <h3>Herramientas de prueba</h3>
          <button
            className="btn secondary"
            type="button"
            onClick={() => setShowTestTools((v) => !v)}
          >
            {showTestTools ? 'Ocultar' : 'Mostrar'}
          </button>
        </div>
        {showTestTools && (
          <div className="panel-body">
            <p className="muted" style={{ marginTop: 0 }}>
              Solo para pruebas internas. No hace falta en el día a día.
            </p>
            <div className="filters" style={{ marginBottom: 0 }}>
              <input
                placeholder="Código cliente (E001)"
                value={sim.customerCode}
                onChange={(e) => setSim({ ...sim, customerCode: e.target.value })}
              />
              <input
                placeholder="Nombre"
                value={sim.customerName}
                onChange={(e) => setSim({ ...sim, customerName: e.target.value })}
              />
              <input
                type="number"
                step="0.01"
                placeholder="Importe"
                value={sim.amount}
                onChange={(e) => setSim({ ...sim, amount: e.target.value })}
              />
              <button
                className="btn"
                type="button"
                disabled={!!busy}
                onClick={async () => {
                  setBusy('sim');
                  try {
                    const result = await api('/api/sync/simulate-sale', {
                      method: 'POST',
                      body: {
                        customerCode: sim.customerCode,
                        customerName: sim.customerName,
                        amount: Number(sim.amount)
                      }
                    });
                    flash(
                      true,
                      `Venta de prueba OK · #${result.syncRunId} · deducciones ${result.deductionsCreated}`
                    );
                  } catch (err) {
                    flash(false, err.message);
                  } finally {
                    setBusy('');
                  }
                }}
              >
                Registrar venta de prueba
              </button>
            </div>
          </div>
        )}
      </div>

    </>
  );
}
