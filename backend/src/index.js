const express = require('express');
const cors = require('cors');
const config = require('./config');
const { getDb, closeDb } = require('./db');
const { refreshScheduler } = require('./services/scheduler');
const scheduler = require('./services/scheduler');
const operations = require('./routes/operations');

const app = express();
config.validateProduction();
app.disable('x-powered-by');
app.use(
  cors({
    origin(origin, cb) {
      if (!origin || config.corsOrigins.includes(origin)) return cb(null, true);
      return cb(new Error(`CORS bloqueado para origen ${origin}`));
    },
    credentials: true
  })
);
app.use(express.json({ limit: '2mb' }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    service: 'loyverse-contpaqi-nominas',
    contpaqiDirectWrite: config.enableContpaqiDirectWrite,
    portal: true
  });
});

app.use('/api/auth', require('./routes/auth'));
app.use('/api/config', require('./routes/configRoutes'));
app.use('/api/dashboard', require('./routes/dashboard'));
app.use('/api/movements', require('./routes/movements'));
app.use('/api/employees', require('./routes/employees'));
app.use('/api/cancellations', require('./routes/cancellations'));
app.use('/api/sync', require('./routes/sync'));
app.use('/api/users', require('./routes/users'));
app.use('/api/webhooks', require('./routes/webhooks'));
app.use('/api/portal/auth', require('./routes/portalAuth'));
app.use('/api/portal', require('./routes/portal'));
app.use('/api/admin/portal', require('./routes/portalAdmin'));
app.use('/api/admin/operations', operations.router);

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Error interno' });
});

getDb();
refreshScheduler();

const server = app.listen(config.port, '127.0.0.1', () => {
  console.log(`API escuchando en http://127.0.0.1:${config.port}`);
  console.log(`Escritura directa CONTPAQi: ${config.enableContpaqiDirectWrite ? 'HABILITADA (experimental)' : 'deshabilitada (pending_validation)'}`);
});
operations.attachServer(server);

function shutdown() {
  scheduler.stopScheduler();
  server.close(() => {
    try { closeDb(); } finally { process.exit(0); }
  });
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);

module.exports = app;
