const { queryAll, queryOne, run } = require('../db');

/**
 * Empleados simulados de CONTPAQi alineados a clientes reales de Loyverse.
 * Solo para pruebas hasta conectar SQL Server.
 */
const DEFAULT_MOCK_EMPLOYEES = [
  {
    id: 1001,
    codigo: 'NOM-001',
    nombre: 'RIOS SAUCEDA LUIS GABRIEL',
    departamento: 'Operaciones',
    puesto: 'Colaborador',
    estado: 'A'
  },
  {
    id: 1082,
    codigo: 'NOM-082',
    nombre: 'IBARRA MIRELES JUAN LUIS',
    departamento: 'Operaciones',
    puesto: 'Colaborador',
    estado: 'A'
  },
  {
    id: 1877,
    codigo: 'NOM-877',
    nombre: 'RAMIREZ SEGOVIA RAMON',
    departamento: 'Administración',
    puesto: 'Jefe de área',
    estado: 'A'
  }
];

function ensureMockTable() {
  run(`
    CREATE TABLE IF NOT EXISTS contpaqi_mock_employees (
      id INTEGER PRIMARY KEY,
      codigo TEXT NOT NULL UNIQUE,
      nombre TEXT NOT NULL,
      departamento TEXT,
      puesto TEXT,
      estado TEXT NOT NULL DEFAULT 'A'
    )
  `);
}

function seedMockEmployees(extra = []) {
  ensureMockTable();
  const list = [...DEFAULT_MOCK_EMPLOYEES, ...extra];
  let upserted = 0;
  for (const e of list) {
    const code = String(e.codigo || '').trim();
    if (!code) continue;
    run(
      `INSERT INTO contpaqi_mock_employees (id, codigo, nombre, departamento, puesto, estado)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(codigo) DO UPDATE SET
         nombre = excluded.nombre,
         departamento = excluded.departamento,
         puesto = excluded.puesto,
         estado = excluded.estado`,
      [
        Number(e.id) || null,
        code,
        String(e.nombre || code).trim(),
        e.departamento || null,
        e.puesto || null,
        e.estado || 'A'
      ]
    );
    upserted += 1;
  }
  return { upserted, total: queryAll('SELECT codigo FROM contpaqi_mock_employees').length };
}

function listMockEmployees() {
  ensureMockTable();
  return queryAll(
    `SELECT id, codigo, nombre, departamento, puesto, estado
     FROM contpaqi_mock_employees
     ORDER BY codigo COLLATE NOCASE`
  ).map((row) => ({
    id: row.id,
    codigo: row.codigo,
    nombre: row.nombre,
    departamento: row.departamento || '',
    puesto: row.puesto || '',
    estado: row.estado || 'A'
  }));
}

function findMockEmployeeByCode(codigoEmpleado) {
  ensureMockTable();
  const code = String(codigoEmpleado || '').trim();
  if (!code) return null;
  const row = queryOne(
    `SELECT id, codigo, nombre, departamento, puesto, estado
     FROM contpaqi_mock_employees
     WHERE codigo = ? COLLATE NOCASE`,
    [code]
  );
  if (!row) return null;
  return {
    id: row.id,
    codigo: row.codigo,
    nombre: row.nombre,
    nombreCorto: row.nombre,
    apellidoPaterno: '',
    apellidoMaterno: '',
    estado: row.estado || 'A',
    idTipoPeriodo: null,
    departamento: row.departamento || '',
    puesto: row.puesto || '',
    mock: true
  };
}

function searchMockEmployees(term) {
  ensureMockTable();
  const like = `%${String(term || '').trim()}%`;
  if (!String(term || '').trim()) return [];
  return queryAll(
    `SELECT id, codigo, nombre, estado
     FROM contpaqi_mock_employees
     WHERE codigo LIKE ? OR nombre LIKE ?
     ORDER BY codigo COLLATE NOCASE
     LIMIT 50`,
    [like, like]
  );
}

module.exports = {
  DEFAULT_MOCK_EMPLOYEES,
  ensureMockTable,
  seedMockEmployees,
  listMockEmployees,
  findMockEmployeeByCode,
  searchMockEmployees
};
