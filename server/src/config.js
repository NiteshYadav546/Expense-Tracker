'use strict';

/**
 * Configuration for the Smart Expense Tracker authentication server.
 * Values come from environment variables (optionally a server/.env file),
 * falling back to safe development defaults.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const SERVER_ROOT = path.resolve(__dirname, '..');
const PROJECT_ROOT = path.resolve(SERVER_ROOT, '..');

/* ---- Minimal .env loader (no dependency) ---- */
function loadDotEnv() {
  const file = path.join(SERVER_ROOT, '.env');
  if (!fs.existsSync(file)) return;
  const text = fs.readFileSync(file, 'utf8');
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}
loadDotEnv();

const DATA_DIR = process.env.DATA_DIR || path.join(SERVER_ROOT, 'data');
const CERT_DIR = process.env.CERT_DIR || path.join(SERVER_ROOT, 'certs');
const DEV_INBOX_DIR = process.env.DEV_INBOX_DIR || path.join(SERVER_ROOT, 'dev-inbox');
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(DEV_INBOX_DIR, { recursive: true });

/* ---- Persisted application secret (signing / hashing pepper) ---- */
function loadSecret() {
  if (process.env.APP_SECRET) return process.env.APP_SECRET;
  const file = path.join(DATA_DIR, 'app.secret');
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  const secret = crypto.randomBytes(48).toString('hex');
  fs.writeFileSync(file, secret, { mode: 0o600 });
  return secret;
}

const externalSmtp = Boolean(process.env.SMTP_HOST);
const isProduction = process.env.NODE_ENV === 'production';
// Local development may serve the app over plain HTTP on the http port so it is
// viewable inside embedded preview browsers that reject self-signed certificates.
// Production is HTTPS-only. Opt out with SERVE_HTTP=0.
const serveHttpDev = !isProduction && process.env.SERVE_HTTP !== '0';

module.exports = {
  isProduction,
  serveHttpDev,
  // Session/CSRF cookies are Secure (HTTPS-only) in production. They are
  // relaxed only for the local HTTP preview, which never runs in production.
  secureCookies: isProduction,
  host: process.env.HOST || 'localhost',
  // Bind on a dual-stack address so the server is reachable whether clients
  // resolve "localhost" to IPv4 (127.0.0.1) or IPv6 (::1). Override with HOST.
  bindHost: process.env.HOST || '::',
  port: Number(process.env.PORT || 8443),
  httpPort: Number(process.env.HTTP_PORT || 8080),
  projectRoot: PROJECT_ROOT,
  serverRoot: SERVER_ROOT,
  dataDir: DATA_DIR,
  certDir: CERT_DIR,
  devInboxDir: DEV_INBOX_DIR,
  dbFile: process.env.DB_FILE || path.join(DATA_DIR, 'app.db'),
  appSecret: loadSecret(),
  appName: 'Smart Expense Tracker',

  urls: {
    // Public origin used in emailed links. Must be HTTPS in production.
    origin: process.env.APP_ORIGIN || `https://localhost:${Number(process.env.PORT || 8443)}`
  },

  otp: {
    length: 6,
    ttlMs: Number(process.env.OTP_TTL_MS || 5 * 60 * 1000),      // 5 minutes
    maxAttempts: Number(process.env.OTP_MAX_ATTEMPTS || 5),
    resendCooldownMs: Number(process.env.OTP_RESEND_COOLDOWN_MS || 60 * 1000)
  },

  emailToken: {
    verifyTtlMs: 24 * 60 * 60 * 1000,   // 24 hours
    resetTtlMs: 15 * 60 * 1000         // 15 minutes
  },

  session: {
    cookieName: 'set_session',
    csrfCookieName: 'set_csrf',
    idleMs: Number(process.env.SESSION_IDLE_MS || 30 * 60 * 1000),        // inactivity timeout
    absoluteMs: Number(process.env.SESSION_ABSOLUTE_MS || 7 * 24 * 60 * 60 * 1000)
  },

  login: {
    maxFailures: Number(process.env.LOGIN_MAX_FAILURES || 5),
    lockMs: Number(process.env.LOGIN_LOCK_MS || 15 * 60 * 1000)
  },

  smtp: externalSmtp
    ? {
        external: true,
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT || 587),
        secure: String(process.env.SMTP_SECURE || 'false') === 'true',
        user: process.env.SMTP_USER || undefined,
        pass: process.env.SMTP_PASS || undefined
      }
    : {
        external: false,
        host: '127.0.0.1',
        port: Number(process.env.DEV_SMTP_PORT || 1025),
        secure: false
      },

  from: process.env.MAIL_FROM || 'Smart Expense Tracker <no-reply@smart-expense.local>'
};
