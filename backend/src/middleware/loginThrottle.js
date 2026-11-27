const crypto = require('crypto');

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 8;
const MAX_KEYS = 10000;
const attempts = new Map();

function loginKey(value) {
  return crypto.createHash('sha256').update(String(value || '').trim().toLowerCase()).digest('hex');
}

function prune(now = Date.now()) {
  for (const [key, state] of attempts) {
    if (state.windowEndsAt <= now && state.blockedUntil <= now) attempts.delete(key);
  }
  while (attempts.size > MAX_KEYS) attempts.delete(attempts.keys().next().value);
}

function check(identifier) {
  const key = loginKey(identifier);
  const state = attempts.get(key);
  const now = Date.now();
  if (!state) return { key, blocked: false };
  if (state.blockedUntil > now) return { key, blocked: true };
  if (state.windowEndsAt <= now) attempts.delete(key);
  return { key, blocked: false };
}

function failed(key) {
  const now = Date.now();
  prune(now);
  const current = attempts.get(key);
  const state = current && current.windowEndsAt > now
    ? current
    : { count: 0, windowEndsAt: now + WINDOW_MS, blockedUntil: 0 };
  state.count += 1;
  if (state.count >= MAX_FAILURES) state.blockedUntil = now + WINDOW_MS;
  attempts.delete(key);
  attempts.set(key, state);
}

function succeeded(key) {
  attempts.delete(key);
}

function sendBlocked(res) {
  return res.status(429).json({ error: 'Demasiados intentos. Espera 15 minutos e inténtalo de nuevo.' });
}

module.exports = { check, failed, succeeded, sendBlocked };
