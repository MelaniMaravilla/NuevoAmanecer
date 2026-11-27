require('dotenv').config({ path: require('path').resolve(__dirname, '../../.env') });

const path = require('path');

const config = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProduction: process.env.NODE_ENV === 'production',
  minPasswordLength: process.env.NODE_ENV === 'production' ? 12 : 4,
  port: Number(process.env.PORT || 4000),
  jwtSecret: process.env.JWT_SECRET || 'cambiar-este-secreto-en-produccion',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '12h',
  encryptionKey: process.env.ENCRYPTION_KEY || '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  // Ruta absoluta: evita depender del cwd (npm start desde /backend)
  dbPath: process.env.APP_DB_PATH
    ? path.isAbsolute(process.env.APP_DB_PATH)
      ? process.env.APP_DB_PATH
      : path.resolve(__dirname, '../..', process.env.APP_DB_PATH.replace(/^\.\/?/, ''))
    : path.resolve(__dirname, '../data/app.sqlite'),
  corsOrigins: String(process.env.CORS_ORIGIN || 'http://localhost:5173,http://localhost:5174')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  webhookBaseUrl: process.env.WEBHOOK_BASE_URL || '',
  /**
   * CONTPAQi no publica un API REST oficial de escritura de movimientos PDO.
   * Por defecto NO se inserta en NOM10008. El movimiento queda preparado
   * (pending_validation) para captura/validación externa.
   * Solo active ENABLE_CONTPAQI_DIRECT_WRITE=true tras validación con su implementación.
   */
  enableContpaqiDirectWrite: String(process.env.ENABLE_CONTPAQI_DIRECT_WRITE || 'false').toLowerCase() === 'true',
  apiRestartEnabled: String(process.env.API_RESTART_ENABLED || 'false').toLowerCase() === 'true',
  /** Empleados CONTPAQi simulados cuando no hay SQL (pruebas Loyverse ↔ portal). */
  contpaqiMock: String(process.env.CONTPAQI_MOCK || 'true').toLowerCase() !== 'false',
  defaultAdmin: {
    username: process.env.DEFAULT_ADMIN_USER || 'admin',
    password: process.env.DEFAULT_ADMIN_PASSWORD || 'Admin123!',
    name: process.env.DEFAULT_ADMIN_NAME || 'Administrador'
  },
  /** Contraseña inicial al auto-crear cuenta portal desde venta Loyverse */
  defaultPortalPassword: process.env.DEFAULT_PORTAL_PASSWORD || '1234',
};

config.validateProduction = () => {
  if (!config.isProduction) return;
  const errors = [];
  if (config.jwtSecret.length < 32 || /cambiar|example|change.?me/i.test(config.jwtSecret)) {
    errors.push('JWT_SECRET debe ser una clave propia de al menos 32 caracteres');
  }
  if (!/^[a-f\d]{64}$/i.test(config.encryptionKey) || /^0+$/.test(config.encryptionKey)
      || config.encryptionKey === '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef') {
    errors.push('ENCRYPTION_KEY debe contener 64 caracteres hexadecimales aleatorios');
  }
  if (config.defaultAdmin.password.trim().length < 12 || /admin123|password|123456/i.test(config.defaultAdmin.password)) {
    errors.push('DEFAULT_ADMIN_PASSWORD debe ser única y tener al menos 12 caracteres');
  }
  const origins = config.corsOrigins;
  if (!origins.length || origins.some((origin) => {
    try { return new URL(origin).protocol !== 'https:'; } catch { return true; }
  })) {
    errors.push('CORS_ORIGIN debe contener únicamente los orígenes HTTPS de producción');
  }
  if (config.contpaqiMock) {
    errors.push('CONTPAQi_MOCK debe ser false en producción; conserva true solo en desarrollo/pruebas');
  }
  if (errors.length) {
    throw new Error(`Configuración de producción incompleta:\n- ${errors.join('\n- ')}`);
  }
};

module.exports = config;
