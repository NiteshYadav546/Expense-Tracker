'use strict';

/**
 * Smart Expense Tracker — application server.
 *
 * Serves the expense-tracker frontend and exposes the authentication / 2FA API.
 * Production runs over HTTPS only: plain HTTP is answered with a permanent
 * redirect, HSTS and frame-blocking headers are enforced, and cookies are
 * Secure, so credentials and one-time codes are never sent in the clear.
 * In development the HTTP port additionally serves the app (with relaxed HSTS /
 * framing / cookie flags) so it can be viewed in embedded previews that reject
 * self-signed certificates. Opt out with SERVE_HTTP=0.
 */

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const https = require('node:https');
const express = require('express');
const cookieParser = require('cookie-parser');

const config = require('./config');
const { housekeeping } = require('./db');
const sec = require('./security');
const mail = require('./mailer');
const { router: authRouter } = require('./routes');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 'loopback');

/* ------------------------------------------------------------------ *
 * Security headers (HTTPS hardening)
 * ------------------------------------------------------------------ */
app.use((req, res, next) => {
  // HSTS is only meaningful over HTTPS; skip it for the local HTTP preview so
  // browsers never upgrade http://localhost and break the preview.
  if (config.isProduction) res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  // Framing is locked down in production; relaxed in development so the app can
  // be rendered inside the embedded preview iframe.
  if (config.isProduction) res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    `frame-ancestors ${config.isProduction ? "'none'" : '*'}`,
    "form-action 'self'",
    "img-src 'self' data:",
    "font-src 'self' https://fonts.gstatic.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "script-src 'self'",
    "connect-src 'self'"
  ].join('; '));
  next();
});

app.use(cookieParser());
app.use(express.json({ limit: '8mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));

/* ------------------------------------------------------------------ *
 * API
 * ------------------------------------------------------------------ */
app.use('/api/auth', authRouter);
app.get('/healthz', (req, res) => res.json({ ok: true, service: 'smart-expense-tracker' }));

/* Development-only mailbox API (never mounted in production). */
app.get('/api/dev/inbox', (req, res) => {
  if (config.isProduction) return res.status(404).json({ error: 'not_found' });
  const items = mail.getInbox().map(({ id, to, subject, at, code, kind }) => ({ id, to, subject, at, code, kind }));
  res.json({ ok: true, messages: items });
});

/* ------------------------------------------------------------------ *
 * Static frontend
 * ------------------------------------------------------------------ */
// Never expose server internals / secrets / raw mail spool through the static host.
app.use((req, res, next) => {
  if (/^\/(server|data|certs|dev-inbox\/raw)(\/|$)/.test(req.path)) {
    return res.status(404).type('txt').send('Not found');
  }
  next();
});

app.use(express.static(config.projectRoot, {
  index: false,
  dotfiles: 'deny',
  setHeaders(res, filePath) {
    if (/\.(html)$/.test(filePath)) res.setHeader('Cache-Control', 'no-store');
  }
}));

// Landing page: send signed-out visitors straight to the login screen.
app.get('/', (req, res) => {
  const session = sec.resolveSession(req.cookies[config.session.cookieName]);
  if (session.error) return res.redirect('/login.html');
  res.sendFile(path.join(config.projectRoot, 'index.html'));
});

/* ------------------------------------------------------------------ *
 * Development inbox viewer
 * ------------------------------------------------------------------ */
app.get('/dev-inbox', (req, res) => {
  if (config.isProduction) return res.status(404).type('txt').send('Not found');
  const messages = mail.getInbox();
  const rows = messages.map((m) => `
    <tr>
      <td>${mail.escapeHtml(new Date(m.at).toLocaleTimeString())}</td>
      <td>${mail.escapeHtml(m.to)}</td>
      <td>${mail.escapeHtml(m.subject)}</td>
      <td>${m.code ? `<code>${mail.escapeHtml(m.code)}</code>` : '<span class="muted">—</span>'}</td>
      <td>${mail.escapeHtml(m.kind || '')}</td>
      <td><a href="/dev-inbox/message/${encodeURIComponent(m.id)}" target="_blank" rel="noopener">open</a></td>
    </tr>`).join('');
  res.type('html').send(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Development inbox</title>
    <style>
      body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f4f6fb;color:#0f172a;margin:0;padding:28px 16px;}
      .wrap{max-width:940px;margin:0 auto;}
      h1{font-size:19px;margin:0 0 4px;} p.sub{color:#64748b;font-size:13px;margin:0 0 18px;}
      table{width:100%;border-collapse:collapse;background:#fff;border:1px solid #e6eaf1;border-radius:12px;overflow:hidden;font-size:13.5px;}
      th,td{text-align:left;padding:10px 12px;border-bottom:1px solid #eef2f7;}
      th{background:#f8fafc;font-size:12px;text-transform:uppercase;letter-spacing:.05em;color:#64748b;}
      code{background:#eef2ff;color:#4338ca;padding:2px 6px;border-radius:6px;font-weight:700;letter-spacing:.1em;}
      .muted{color:#94a3b8;}
      a{color:#4f46e5;text-decoration:none;font-weight:600;}
      .empty{padding:28px;text-align:center;color:#94a3b8;background:#fff;border:1px solid #e6eaf1;border-radius:12px;}
    </style></head><body><div class="wrap">
    <h1>Development inbox</h1>
    <p class="sub">Real messages transmitted over SMTP to the local sink during development. Disabled in production.</p>
    ${messages.length ? `<table><thead><tr><th>Time</th><th>To</th><th>Subject</th><th>Code</th><th>Kind</th><th></th></tr></thead><tbody>${rows}</tbody></table>`
      : '<div class="empty">No messages yet.</div>'}
    </div></body></html>`);
});

app.get('/dev-inbox/message/:id', (req, res) => {
  if (config.isProduction) return res.status(404).type('txt').send('Not found');
  const message = mail.getMessage(req.params.id);
  if (!message) return res.status(404).type('txt').send('Message not found');
  res.type('html').send(message.html);
});

/* ------------------------------------------------------------------ *
 * Housekeeping
 * ------------------------------------------------------------------ */
housekeeping();
const HOUR = 60 * 60 * 1000;
const housekeepingTimer = setInterval(housekeeping, HOUR);
housekeepingTimer.unref();

/* ------------------------------------------------------------------ *
 * HTTPS + HTTP servers
 * ------------------------------------------------------------------ */
function createAppServer(cb) {
  const keyPath = path.join(config.certDir, 'server.key');
  const crtPath = path.join(config.certDir, 'server.crt');
  if (!fs.existsSync(keyPath) || !fs.existsSync(crtPath)) {
    console.error('\n[TLS] Missing certificates.');
    console.error(`      Expected: ${crtPath}`);
    console.error(`                ${keyPath}`);
    console.error('      Generate them with:  npm run certs   (inside the server/ directory)\n');
    process.exit(1);
  }
  const options = { key: fs.readFileSync(keyPath), cert: fs.readFileSync(crtPath) };
  return cb(options);
}

mail.startDevInbox();

const httpsServer = createAppServer((options) => https.createServer(options, app));
httpsServer.listen({ port: config.port, host: config.bindHost, ipv6Only: false }, () => {
  console.log(`\n  Smart Expense Tracker is running`);
  console.log(`  →  ${config.urls.origin}   (HTTPS)`);
  if (!config.smtp.external) console.log(`  →  ${config.urls.origin}/dev-inbox   (development inbox)`);
  console.log('');
});

// In development the HTTP port serves the app so it can be viewed in embedded
// previews that reject self-signed certificates. In production, plain HTTP only
// redirects to HTTPS.
const redirectToHttps = (req, res) => {
  const host = String(req.headers.host || `localhost:${config.port}`).replace(/:\d+$/, '');
  res.writeHead(301, { Location: `https://${host}:${config.port}${req.url}` });
  res.end();
};
const httpServer = config.serveHttpDev ? http.createServer(app) : http.createServer(redirectToHttps);
httpServer.listen({ port: config.httpPort, host: config.bindHost, ipv6Only: false }, () => {
  console.log(config.serveHttpDev
    ? `  →  http://${config.host}:${config.httpPort}   (local HTTP preview)\n`
    : `  →  http://${config.host}:${config.httpPort} redirects to HTTPS\n`);
});

function shutdown() {
  console.log('\nShutting down…');
  httpsServer.close();
  httpServer.close();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

module.exports = app;
