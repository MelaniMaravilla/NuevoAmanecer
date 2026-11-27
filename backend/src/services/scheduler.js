const { getConnectionConfig } = require('./settingsService');
const { runSync } = require('./syncEngine');

let timer = null;
let currentSeconds = null;
let running = false;

function resolveSyncSeconds(cfg) {
  if (cfg?.loyverse_sync_seconds != null && Number(cfg.loyverse_sync_seconds) > 0) {
    return Math.max(15, Math.min(Number(cfg.loyverse_sync_seconds), 3600));
  }
  const minutes = Number(cfg?.loyverse_sync_minutes || 1);
  return Math.max(15, Math.min(minutes * 60, 3600));
}

function refreshScheduler() {
  const cfg = getConnectionConfig();
  const seconds = resolveSyncSeconds(cfg);
  if (timer && currentSeconds === seconds) return;

  if (timer) {
    clearInterval(timer);
    timer = null;
  }

  currentSeconds = seconds;
  timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      console.log(`[scheduler] sync automática cada ${seconds}s`);
      await runSync({ triggerType: 'scheduled' });
    } catch (err) {
      console.error('[scheduler] error:', err.message);
    } finally {
      running = false;
    }
  }, seconds * 1000);

  console.log(`[scheduler] programada cada ${seconds}s (casi al instante tras la venta)`);
}

function getSchedulerState() {
  return {
    enabled: Boolean(timer),
    intervalSeconds: currentSeconds,
    scheduledRunInProgress: running
  };
}

function stopScheduler() {
  if (timer) clearInterval(timer);
  timer = null;
  currentSeconds = null;
}

module.exports = { refreshScheduler, resolveSyncSeconds, getSchedulerState, stopScheduler };
