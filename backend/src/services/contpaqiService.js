const sql = require('mssql');
const config = require('../config');
const {
  getDecryptedSecrets,
  setSqlTestResult,
  getPayrollCuts
} = require('./settingsService');
const mock = require('./contpaqiMock');

function hasSqlConfig() {
  try {
    const { sqlPassword, config: row } = getDecryptedSecrets();
    return Boolean(row?.sql_server && row?.sql_user && row?.sql_database && sqlPassword);
  } catch {
    return false;
  }
}

function useMockEmployees() {
  return config.contpaqiMock && !hasSqlConfig();
}

/**
 * Lecturas basadas en estructura oficial CONTPAQi Nóminas (BDDNOMINAS):
 * - NOM10001 Empleados
 * - NOM10002 Periodos
 * - NOM10004 Conceptos (TipoConcepto: P/D/O)
 * - NOM10007 Movimientos PDO históricos
 * - NOM10008 Movimientos PDO periodo vigente/futuro
 *
 * Escritura: no existe API REST oficial pública para insertar deducciones.
 * Por defecto se prepara el payload compatible con NOM10008 sin INSERT.
 * ENABLE_CONTPAQI_DIRECT_WRITE=true habilita INSERT experimental (requiere validación).
 */

function buildServer(row) {
  if (!row.sql_server) return null;
  if (row.sql_instance) return `${row.sql_server}\\${row.sql_instance}`;
  return row.sql_server;
}

function buildSqlConfig(overrides = {}) {
  const { sqlPassword, config: row } = getDecryptedSecrets();
  const server = overrides.server || buildServer(row);
  const database = overrides.database || row.sql_database || 'master';
  const user = overrides.user || row.sql_user;
  const password = overrides.password || sqlPassword;
  if (!server || !user || !password) {
    const err = new Error('Configuración SQL Server incompleta');
    err.code = 'SQL_CONFIG_INCOMPLETE';
    throw err;
  }
  return {
    server,
    database,
    user,
    password,
    options: {
      encrypt: overrides.encrypt != null ? overrides.encrypt : row.sql_encrypt === 1,
      trustServerCertificate:
        overrides.trustServerCertificate != null
          ? overrides.trustServerCertificate
          : row.sql_trust_cert !== 0,
      enableArithAbort: true
    },
    connectionTimeout: 15000,
    requestTimeout: 30000
  };
}

async function withPool(fn, overrides = {}) {
  const sqlConfig = buildSqlConfig(overrides);
  const pool = new sql.ConnectionPool(sqlConfig);
  await pool.connect();
  try {
    return await fn(pool);
  } finally {
    await pool.close();
  }
}

async function testConnection(overrides = {}) {
  try {
    const result = await withPool(async (pool) => {
      const r = await pool.request().query('SELECT DB_NAME() AS db_name, @@SERVERNAME AS server_name');
      return r.recordset[0];
    }, overrides);
    setSqlTestResult(true, `Conectado a ${result.server_name} / ${result.db_name}`);
    return { ok: true, message: 'Conexión SQL Server válida', ...result };
  } catch (err) {
    setSqlTestResult(false, err.message);
    return { ok: false, message: err.message };
  }
}

/**
 * Lista bases de datos del servidor. Filtra candidatos típicos de Nóminas
 * cuando es posible; si no, devuelve todas las user databases.
 */
async function listDatabases() {
  return withPool(async (pool) => {
    const r = await pool.request().query(`
      SELECT name
      FROM sys.databases
      WHERE database_id > 4
        AND state_desc = 'ONLINE'
      ORDER BY name
    `);
    const names = r.recordset.map((x) => x.name);
    const preferred = names.filter((n) =>
      /nomina|ctnom|compac|ctNOM|ctNom/i.test(n)
    );
    return {
      databases: names,
      preferred,
      note: preferred.length
        ? 'Se detectaron bases con patrón de Nóminas; valide la empresa correcta.'
        : 'No se detectó patrón de nombre; seleccione la base de la empresa manualmente.'
    };
  }, { database: 'master' });
}

async function listDeductionConcepts() {
  return withPool(async (pool) => {
    const r = await pool.request().query(`
      SELECT
        IdConcepto AS id,
        NumeroConcepto AS numero,
        TipoConcepto AS tipo,
        Descripcion AS descripcion
      FROM NOM10004
      WHERE TipoConcepto = 'D'
      ORDER BY NumeroConcepto
    `);
    return r.recordset;
  });
}

/**
 * Periodo abierto: Afectado = 0 (no cerrado/afectado) según estructura NOM10002.
 * Preferencia: fecha actual entre FechaInicio y FechaFin.
 */
async function listOpenPeriods() {
  return withPool(async (pool) => {
    const r = await pool.request().query(`
      SELECT
        IdPeriodo AS id,
        IdTipoPeriodo AS idTipoPeriodo,
        NumeroPeriodo AS numero,
        Ejercicio AS ejercicio,
        Mes AS mes,
        FechaInicio AS fechaInicio,
        FechaFin AS fechaFin,
        Calculado AS calculado,
        Afectado AS afectado
      FROM NOM10002
      WHERE ISNULL(Afectado, 0) = 0
      ORDER BY Ejercicio DESC, NumeroPeriodo DESC
    `);
    const today = new Date();
    return r.recordset.map((p) => {
      const start = p.fechaInicio ? new Date(p.fechaInicio) : null;
      const end = p.fechaFin ? new Date(p.fechaFin) : null;
      const inRange = start && end ? today >= start && today <= end : false;
      return { ...p, vigentePorFecha: inRange, abierto: true };
    });
  });
}

async function getPeriodById(periodoId) {
  return withPool(async (pool) => {
    const r = await pool
      .request()
      .input('id', sql.Int, periodoId)
      .query(`
        SELECT
          IdPeriodo AS id,
          IdTipoPeriodo AS idTipoPeriodo,
          NumeroPeriodo AS numero,
          Ejercicio AS ejercicio,
          Mes AS mes,
          FechaInicio AS fechaInicio,
          FechaFin AS fechaFin,
          Calculado AS calculado,
          Afectado AS afectado
        FROM NOM10002
        WHERE IdPeriodo = @id
      `);
    return r.recordset[0] || null;
  });
}

async function findEmployeeByCode(codigoEmpleado) {
  if (useMockEmployees()) {
    mock.seedMockEmployees();
    return mock.findMockEmployeeByCode(codigoEmpleado);
  }
  try {
    return await withPool(async (pool) => {
      const r = await pool
        .request()
        .input('codigo', sql.VarChar(30), String(codigoEmpleado).trim())
        .query(`
          SELECT
            IdEmpleado AS id,
            CodigoEmpleado AS codigo,
            NombreLargo AS nombre,
            Nombre AS nombreCorto,
            ApellidoPaterno AS apellidoPaterno,
            ApellidoMaterno AS apellidoMaterno,
            EstadoEmpleado AS estado,
            IdTipoPeriodo AS idTipoPeriodo
          FROM NOM10001
          WHERE LTRIM(RTRIM(CodigoEmpleado)) = @codigo
        `);
      return r.recordset[0] || null;
    });
  } catch (err) {
    if (config.contpaqiMock) {
      mock.seedMockEmployees();
      return mock.findMockEmployeeByCode(codigoEmpleado);
    }
    throw err;
  }
}

async function searchEmployees(term) {
  if (useMockEmployees()) {
    mock.seedMockEmployees();
    return mock.searchMockEmployees(term);
  }
  try {
    return await withPool(async (pool) => {
      const like = `%${term}%`;
      const r = await pool
        .request()
        .input('like', sql.VarChar(100), like)
        .query(`
          SELECT TOP 50
            IdEmpleado AS id,
            CodigoEmpleado AS codigo,
            NombreLargo AS nombre,
            EstadoEmpleado AS estado
          FROM NOM10001
          WHERE CodigoEmpleado LIKE @like
             OR NombreLargo LIKE @like
             OR Nombre LIKE @like
          ORDER BY CodigoEmpleado
        `);
      return r.recordset;
    });
  } catch (err) {
    if (config.contpaqiMock) {
      mock.seedMockEmployees();
      return mock.searchMockEmployees(term);
    }
    throw err;
  }
}

/**
 * Empleados con departamento (NOM10003) y puesto (NOM10006) para filtros masivos.
 * Sin SQL: catálogo simulado alineado a clientes Loyverse de prueba.
 */
async function listEmployeesOrg() {
  if (useMockEmployees()) {
    mock.seedMockEmployees();
    return mock.listMockEmployees();
  }
  try {
    return await withPool(async (pool) => {
      const r = await pool.request().query(`
        SELECT
          LTRIM(RTRIM(e.CodigoEmpleado)) AS codigo,
          e.NombreLargo AS nombre,
          LTRIM(RTRIM(ISNULL(d.Descripcion, ''))) AS departamento,
          LTRIM(RTRIM(ISNULL(p.Descripcion, ''))) AS puesto,
          e.EstadoEmpleado AS estado
        FROM NOM10001 e
        LEFT JOIN NOM10003 d ON d.IdDepartamento = e.IdDepartamento
        LEFT JOIN NOM10006 p ON p.IdPuesto = e.IdPuesto
        WHERE LTRIM(RTRIM(e.CodigoEmpleado)) <> ''
        ORDER BY e.CodigoEmpleado
      `);
      return r.recordset.map((row) => ({
        codigo: String(row.codigo || '').trim(),
        nombre: row.nombre || '',
        departamento: row.departamento || '',
        puesto: row.puesto || '',
        estado: row.estado
      }));
    });
  } catch (err) {
    if (config.contpaqiMock) {
      mock.seedMockEmployees();
      return mock.listMockEmployees();
    }
    throw err;
  }
}

function buildNom10008Payload({ periodoId, employeeId, conceptoId, amount }) {
  return {
    table: 'NOM10008',
    fields: {
      IdPeriodo: periodoId,
      IdEmpleado: employeeId,
      IdConcepto: conceptoId,
      IdMovtoPermanente: 0,
      ImporteTotal: Number(amount),
      Valor: 0,
      Importe1: 0,
      Importe2: 0,
      Importe3: 0,
      Importe4: 0,
      ImporteTotalReportado: false,
      Importe1Reportado: false,
      Importe2Reportado: false,
      Importe3Reportado: false,
      Importe4Reportado: false
    },
    note:
      'Payload alineado a estructura oficial NOM10008. Escritura directa deshabilitada por defecto.'
  };
}

/**
 * Intento experimental de escritura. Requiere ENABLE_CONTPAQI_DIRECT_WRITE=true
 * y validación previa con la implementación CONTPAQi del cliente.
 */
async function tryInsertDeduction(payload) {
  if (!config.enableContpaqiDirectWrite) {
    return {
      written: false,
      mode: 'prepared_only',
      message:
        'Escritura directa deshabilitada. Movimiento preparado para validación/captura en CONTPAQi.',
      payload
    };
  }

  return withPool(async (pool) => {
    const f = payload.fields;
    // Idempotencia: evita duplicar mismo empleado+concepto+periodo+importe exacto sin IdMovtoPermanente externo
    const existing = await pool
      .request()
      .input('periodo', sql.Int, f.IdPeriodo)
      .input('empleado', sql.Int, f.IdEmpleado)
      .input('concepto', sql.Int, f.IdConcepto)
      .input('importe', sql.Float, f.ImporteTotal)
      .query(`
        SELECT TOP 1 IdMovtoPDO AS id
        FROM NOM10008
        WHERE IdPeriodo = @periodo
          AND IdEmpleado = @empleado
          AND IdConcepto = @concepto
          AND ABS(ImporteTotal - @importe) < 0.0001
        ORDER BY IdMovtoPDO DESC
      `);

    if (existing.recordset[0]) {
      return {
        written: false,
        mode: 'already_exists',
        contpaqiMovtoId: existing.recordset[0].id,
        message: 'Ya existe un movimiento equivalente en NOM10008',
        payload
      };
    }

    const maxId = await pool.request().query('SELECT ISNULL(MAX(IdMovtoPDO), 0) + 1 AS nextId FROM NOM10008');
    const nextId = maxId.recordset[0].nextId;

    await pool
      .request()
      .input('id', sql.Int, nextId)
      .input('periodo', sql.Int, f.IdPeriodo)
      .input('empleado', sql.Int, f.IdEmpleado)
      .input('concepto', sql.Int, f.IdConcepto)
      .input('permanente', sql.Int, f.IdMovtoPermanente || 0)
      .input('importe', sql.Float, f.ImporteTotal)
      .input('valor', sql.Float, f.Valor || 0)
      .query(`
        INSERT INTO NOM10008 (
          IdMovtoPDO, IdPeriodo, IdEmpleado, IdConcepto, IdMovtoPermanente,
          ImporteTotal, Valor, Importe1, Importe2, Importe3, Importe4,
          ImporteTotalReportado, Importe1Reportado, Importe2Reportado,
          Importe3Reportado, Importe4Reportado, TimeStamp
        ) VALUES (
          @id, @periodo, @empleado, @concepto, @permanente,
          @importe, @valor, 0, 0, 0, 0,
          0, 0, 0, 0, 0, GETDATE()
        )
      `);

    return {
      written: true,
      mode: 'direct_write_experimental',
      contpaqiMovtoId: nextId,
      message: 'INSERT experimental en NOM10008 ejecutado. Valide en CONTPAQi Nóminas.',
      payload
    };
  });
}

async function tryDeleteDeduction(contpaqiMovtoId, periodoId) {
  if (!config.enableContpaqiDirectWrite) {
    return {
      written: false,
      mode: 'prepared_only',
      message:
        'Reversión automática deshabilitada. Marque intervención manual en CONTPAQi.'
    };
  }

  const period = await getPeriodById(periodoId);
  if (!period || period.afectado) {
    return {
      written: false,
      mode: 'period_closed',
      message: 'No se puede revertir: periodo cerrado o no encontrado'
    };
  }

  return withPool(async (pool) => {
    await pool
      .request()
      .input('id', sql.Int, contpaqiMovtoId)
      .query('DELETE FROM NOM10008 WHERE IdMovtoPDO = @id');
    return {
      written: true,
      mode: 'direct_delete_experimental',
      message: 'DELETE experimental en NOM10008 ejecutado. Valide en CONTPAQi.'
    };
  });
}

async function validateConfiguredPayrollCuts() {
  const cuts = getPayrollCuts();
  const results = await Promise.all(cuts.map(async (cut) => ({
    key: cut.key,
    name: cut.name,
    startDay: cut.startDay,
    endDay: cut.endDay,
    ...(await validatePeriodOpen(cut.period?.id))
  })));
  return {
    ok: results.length === 2 && results.every((cut) => cut.ok),
    cuts: results
  };
}

async function validatePeriodOpen(periodoId) {
  if (!periodoId) {
    return { ok: false, message: 'No hay periodo de nómina seleccionado para este corte' };
  }
  const period = await getPeriodById(periodoId);
  if (!period) {
    return { ok: false, message: 'Periodo configurado no existe en la empresa' };
  }
  if (period.afectado) {
    return { ok: false, message: 'El periodo configurado está cerrado (Afectado=1)', period };
  }
  return { ok: true, period };
}

module.exports = {
  testConnection,
  listDatabases,
  listDeductionConcepts,
  listOpenPeriods,
  getPeriodById,
  findEmployeeByCode,
  searchEmployees,
  listEmployeesOrg,
  buildNom10008Payload,
  tryInsertDeduction,
  tryDeleteDeduction,
  validateConfiguredPayrollCuts,
  validatePeriodOpen,
  buildServer,
  useMockEmployees,
  hasSqlConfig,
  seedMockEmployees: mock.seedMockEmployees
};
